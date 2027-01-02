import { recordActivity } from "./activityRecord.js";

// A destructive action the assistant offered to take, waiting on a yes.
//
// The permission gate refuses a level 3 tool and tells the model to ask. That
// is only half a permission system: without somewhere to record what was
// being asked about, the user's "yes" arrives with nothing to attach it to,
// and the assistant either does nothing or guesses.
//
// Deliberately in memory rather than on disk, which is the opposite of the
// task store. An authorisation is about the exchange it happens in — "yes"
// three days and one restart later does not mean yes to the deletion that was
// pending when the app was last closed. Losing these on restart is the
// correct behaviour, not a limitation.

export type PendingConfirmation = {
  /** The tool the model tried to run. */
  tool: string;
  /** The arguments it tried to run it with, replayed verbatim on approval. */
  arguments: Record<string, unknown>;
  /** The request that led here, so an approval can resume the whole ask. */
  request: string;
  askedAt: number;
};

/**
 * How long an offer stands.
 *
 * Long enough to read a sentence and answer it; short enough that a "yes"
 * meant for something else cannot land on a deletion proposed much earlier.
 */
export const confirmationWindowMs = 10 * 60 * 1000;

const pendingBySession = new Map<string, PendingConfirmation>();

export function recordPendingConfirmation(
  sessionId: string,
  pending: Omit<PendingConfirmation, "askedAt">,
  now: number = Date.now()
): void {
  pendingBySession.set(sessionId, { ...pending, askedAt: now });
  // Every action held for a yes passes here, whether a resolver or the model proposed it,
  // so this is where the activity record learns of it - in the confirmation's own words.
  recordActivity(sessionId, { tool: pending.tool, outcome: "held", action: describePendingAction({ ...pending, askedAt: now }).verb }, new Date(now));
}

/**
 * The offer a "yes" would be answering, or null.
 *
 * Null is a real answer the caller must respect: an affirmative with nothing
 * pending has to be treated as ordinary conversation, never as blanket
 * permission.
 */
export function getPendingConfirmation(
  sessionId: string,
  now: number = Date.now()
): PendingConfirmation | null {
  const pending = pendingBySession.get(sessionId);
  if (!pending) return null;

  if (now - pending.askedAt > confirmationWindowMs) {
    // Expired offers are dropped rather than left to be answered later.
    pendingBySession.delete(sessionId);
    return null;
  }

  return pending;
}

/** Taken once. An approval must not be replayable against a second action. */
export function consumePendingConfirmation(
  sessionId: string,
  now: number = Date.now()
): PendingConfirmation | null {
  const pending = getPendingConfirmation(sessionId, now);
  if (pending) pendingBySession.delete(sessionId);
  return pending;
}

export function clearPendingConfirmation(sessionId: string): void {
  pendingBySession.delete(sessionId);
}

/**
 * Whether a message is the user agreeing to what was just offered.
 *
 * The whole message has to be agreement. This grants permission to delete or
 * send something exactly as it was described, so "yes, but use a different
 * email" is not it: that asks for something else, and reading the "yes" at the
 * front used to approve the original. Asking again costs far less.
 */
const agreement = "yes|yep|yeah|yup|ok|okay|sure|confirm|confirmed|go ahead|do it|please do|delete it|forget it";
/** What people add to a yes without changing what they are agreeing to. */
const sameThing = `${agreement}|please|thanks|thank you|then|now|push it|run it|send it|remove it`;
const affirmativePattern = new RegExp(`^(?:${agreement})(?:[\\s,.!]+(?:${sameThing}))*[\\s.!]*$`, "i");

export function isAffirmative(message: unknown): boolean {
  return typeof message === "string" && affirmativePattern.test(message.trim());
}

/**
 * "send it", approving a message that is waiting to be sent - and nothing
 * else: it must never approve a deletion. Only as the whole reply, too:
 * "send an email to dad instead" starts with "send", and reading that as a yes
 * would send the very text it was meant to replace.
 */
const sendItPattern = /^(?:yes,?\s+)?send(?:\s+it|\s+(?:the\s+)?(?:text|email|message))?(?:\s+now)?[.!]*$/i;

export function approvesTheSend(message: unknown): boolean {
  return typeof message === "string" && sendItPattern.test(message.trim());
}

/**
 * Whether a message is the user turning down what was just offered.
 *
 * As narrow as the affirmative, and for the mirror-image reason: reading a
 * refusal into an unrelated sentence would drop an offer the user still
 * meant to answer.
 */
const declinePattern =
  /^(no|nope|nah|cancel|keep it|keep them|leave it|leave them|never ?mind|don't|do not|stop|not now)\b/i;

export function isDecline(message: unknown): boolean {
  return typeof message === "string" && declinePattern.test(message.trim());
}

/**
 * The action, in the words a person would use to describe it.
 *
 * A dialog that says "Run forget" is asking someone to approve a function
 * call. A dialog that says "Forget: the billing database is Postgres 16" is
 * asking them about the thing that will actually be destroyed, which is the
 * only version of the question they can answer meaningfully.
 *
 * Falls back to the tool name rather than inventing a description for a tool
 * it does not know — a confirmation prompt is the last place to guess.
 */
export function describePendingAction(pending: PendingConfirmation): {
  verb: string;
  target: string;
} {
  const argument = (name: string): string => {
    const value = pending.arguments?.[name];
    return typeof value === "string" && value.trim() ? value.trim() : "";
  };

  switch (pending.tool) {
    case "forget":
      return pending.arguments?.all === true
        ? { verb: "Forget every saved memory", target: "all of them" }
        : { verb: "Forget this saved memory", target: argument("fact") };
    case "delete_document":
      return { verb: "Delete this document", target: argument("title") };
    case "run_app":
      return { verb: "Run this project's code", target: argument("project") };
    // Which older memory goes, and what stays in its place.
    case "replace_memory": {
      const older = Array.isArray(pending.arguments?.older)
        ? (pending.arguments.older as Array<{ body?: unknown }>).map((memory) => typeof memory?.body === "string" ? `"${memory.body}"` : "").filter(Boolean)
        : [];
      return { verb: "Replace an older memory", target: `${older.join(" and ")} with "${argument("fresh")}"` };
    }
    case "delete_schedule":
      return pending.arguments?.all === true
        ? { verb: "Cancel every schedule", target: "all of them" }
        : { verb: "Cancel this schedule", target: argument("name") };
    // The whole message as the target: what is approved is exactly what is sent.
    case "send_text":
      return { verb: `Send this text to ${argument("to")}`, target: argument("message") };
    case "send_email": {
      const subject = argument("subject");
      return {
        verb: `Send this email to ${argument("to")}`,
        target: subject ? `Subject: ${subject}\n\n${argument("body")}` : argument("body")
      };
    }
    // Commits leaving the PC: the project and the remote it names, so a yes is to this push and nothing else.
    case "git_push":
      return { verb: "Push this project's commits to its remote", target: `${argument("repository") || "the project in hand"}${argument("remote") ? ` (${argument("remote")})` : ""}${argument("address") ? ` to ${argument("address")}` : ""}` };
    // What will be built and where, so a yes is to that task and nothing else.
    case "dev_task":
      return { verb: "Start this development task", target: `${argument("goal")} in ${argument("project")}` };
    // The change itself, in words, so a yes is to that one change.
    case "unreal_change":
      return { verb: "Change what is open in Unreal Editor", target: argument("said") };
    // The folder and the exact command, so a yes is to that command and nothing else.
    case "run_tests":
      return { verb: "Run this project's tests", target: `${argument("command")} in ${argument("project")}${argument("script") ? `, which runs ${argument("script")}` : ""}` };
    // The database and the exact SQL: a yes is to these statements on this file and nothing else.
    // On a server no copy is kept first, and that is said before the yes, not after.
    case "change_database":
      return pending.arguments?.server === true
        ? { verb: "Change this database on a server (no copy is kept first)", target: `${argument("database")}\n\n${argument("sql")}` }
        : { verb: "Change this database", target: `${argument("database")}\n\n${argument("sql")}` };
    case "delete_app":
      if (pending.arguments?.clearStopped === true) {
        const count = pending.arguments?.count;
        return { verb: "Delete all stopped apps", target: typeof count === "number" ? `${count} of them` : "the stopped ones" };
      }
      return { verb: "Delete this app and its files", target: argument("name") };
    default:
      return { verb: `Run ${pending.tool}`, target: "" };
  }
}

/** Test seam. */
export function resetPendingConfirmations(): void {
  pendingBySession.clear();
}
