import { wantsToSendAMessage } from "./actionIntent.js";
import { analyzeRequest } from "./requestAnalysis.js";
import { notDoneReply } from "./requiredAction.js";

// A request that asks for several things in order is done as steps.
//
// "Remember that the client is Northwind, then add 'send the invoice' to my list, then what's on my
// list?" used to go to the model as one turn: it did the first thing it noticed and talked about
// the rest. The owner's directive of 2026-11-27 asks for the opposite: understand the whole
// request, do each part, check each part, and report what was done and what was not.
//
// The split is deliberate and conservative. A step is taken only at a plain sequencing word
// ("then", "after that", "next", a semicolon, a numbered list) or at an "and" between two things
// that each read as a command or a question on their own. Words that carry the content of a
// message, a reminder or a note are not split on a bare "then": "remind me to buy milk then call
// mum" is one reminder. Each step then runs as its own turn through the ordinary path, with the
// steps before it in the conversation, so nothing new has to be learnt by the tools or the model.

export const maxPlanSteps = 6;

const strongSeparator = /\s*(?:;|\bafter that\b|\band then\b|\bafterwards\b|\bthen finally\b|\bfinally\b|\blastly\b)\s*,?\s*/i;
const softSeparator = /\s*(?:,\s*then\b|\.\s*then\b|\bthen\b|,\s*next\b|\bnext,\s*)\s*/i;
/** And further in: "list the actors in it", "tell me what it is for". */
const leansOnIt = /\b(?:in|on|of|from|inside|with|about|to|for)\s+(?:it|them)\b|\bwhat\s+(?:it|they)\s+(?:is|are|does|do|says?|means?)\b/i;
/** A later step that leans on the one before it: "save it", "run that", "put the text in a file". */
const refersBack = /^\S+\s+(?:it|that|this|them|those|its|the (?:text|result|results|page|file|output|answer|same))\b/i;
const numbered = /(?:^|\s)(\d{1,2})[.)]\s+(?=\S)/g;
const leadingJoiner = /^(?:and|then|also|next|after that|afterwards|finally|lastly|please)\b[\s,:-]*/i;
/** Requests whose words after "then" are their own content, not another step. */
const carriesContent = /^(?:remember|remind|note|text|email|send|message|tell\s+\w+\s+that|write\s+(?:a|an|the)\s+(?:message|email|text|note)|say)\b/i;

function tidy(piece: string): string {
  return piece.replace(leadingJoiner, "").replace(/^[\s,.;:-]+|[\s,;:-]+$/g, "").trim();
}

/** A piece that is something to do or to ask on its own, not a fragment. */
function standsAlone(piece: string): boolean {
  if (piece.length < 4 || !/[a-z]/i.test(piece)) return false;
  const shape = analyzeRequest(piece).shape;
  return shape === "command" || shape === "question";
}

const asksWhat = /\b(?:ask|tell|show|explain|say|check|know|decide)\s+(?:me\s+|us\s+)?(?:what|who|whom|which|how|where|when|why|whether)\b/i;
const questionWord = /^(?:what|who|whom|which|how|where|when|why|whether)\b/i;

/** What a piece opens with, up to its first full stop, question mark or exclamation mark. */
function firstSentence(piece: string): string {
  return piece.split(/(?<=[.!?])\s+/)[0] ?? piece;
}

function lastSentence(piece: string): string {
  return piece.split(/(?<=[.!?])\s+/).pop() ?? piece;
}

/**
 * "list my files and read notes.txt": an "and" between two things that each stand alone, from their
 * first words. Otherwise the piece is left whole.
 *
 * "Explain the difference between artificial intelligence, machine learning, and large language
 * models. Give me a clear explanation with examples." was cut at its list's last "and" into two
 * steps - "Explain the difference between artificial intelligence, machine learning" and "large
 * language models. Give me ..." - because the second half's later sentence made it read as a
 * question. Each step then went to the model on its own, and the owner got "Done 0 of 2 steps" for
 * one plain question. An "and" after a comma in the same sentence ends a list of things, not a
 * request; and the half after an "and" has to open as a request itself, not borrow one from a
 * sentence further on.
 */
function splitAtAnd(piece: string): string[] {
  const joins = [...piece.matchAll(/\s*,?\s+and\s+(?=[a-z])/gi)];
  if (joins.length !== 1) return [piece];
  const at = joins[0].index ?? 0;
  const before = piece.slice(0, at);
  const after = piece.slice(at + joins[0][0].length);
  if (lastSentence(before).includes(",")) return [piece];
  // "Ask me who it is for and what for": two halves of one thing to ask about, not two things to do.
  if (asksWhat.test(lastSentence(before)) && questionWord.test(after)) return [piece];
  const halves = [tidy(before), tidy(after)];
  if (!halves.every((half) => half && standsAlone(half) && standsAlone(firstSentence(half)))) return [piece];
  return halves;
}

// "Run the tests and tell me how many passed" is one thing: the second half asks for what the
// first one found, and there is nothing for it to report on its own. Split in two on 0.1.21, the
// tests ran and then "tell me how many passed" was answered out of saved memory. "Tell me what
// time it is" names its own subject, so it stays a step.
const reportsOnTheStepBefore = /^(?:please\s+)?(?:(?:tell|show|let)\s+(?:me|us)(?:\s+know)?|report(?:\s+back)?)\s+(?:(?:how\s+many|which(?:\s+ones)?|what|whether|if|how)\b.{0,60}?\b(?:pass(?:es|ed)?|fail(?:s|ed)?|happen(?:s|ed)?|work(?:s|ed)?|broke|breaks|went|goes|found|returned|returns|printed|prints|succeed(?:s|ed)?)\b|(?:the\s+)?(?:results?|output|errors?)\b)/i;

/** Puts a piece that only reports on the one before it back with it. */
function keepReportsWithTheirStep(pieces: string[]): string[] {
  const kept: string[] = [];
  for (const piece of pieces) {
    if (kept.length > 0 && reportsOnTheStepBefore.test(piece)) kept[kept.length - 1] = `${kept[kept.length - 1]} and ${piece}`;
    else kept.push(piece);
  }
  return kept;
}

/**
 * The steps a request asks for, in order; empty when it is one thing (the ordinary path takes it).
 * Never more than maxPlanSteps: a longer list is one request to be talked through, not a plan.
 */
export function planSteps(request: string): string[] {
  const text = (request ?? "").trim();
  if (!text || text.length > 2000) return [];
  // Quoted words, code and a message's words are content; a split would cut them.
  if (/```|["“”]/.test(text) || wantsToSendAMessage(text)) return [];

  // A request that opens with a note, a reminder or a message carries its own content, and the
  // composer already does a trailing request after a "remember" in the same turn: left whole.
  if (carriesContent.test(text)) return [];

  let pieces: string[];
  let plainly = false;
  const numbers = [...text.matchAll(numbered)].map((match) => Number(match[1]));
  if (numbers.length >= 2 && numbers[0] === 1 && numbers.every((n, i) => n === i + 1)) {
    pieces = text.split(numbered).filter((_piece, index) => index % 2 === 0).map(tidy).filter(Boolean);
    plainly = true;
  } else if (strongSeparator.test(text)) {
    pieces = text.split(strongSeparator).map(tidy).filter(Boolean);
    plainly = true;
  } else {
    pieces = text.split(softSeparator).map(tidy).filter(Boolean);
    // "list my files and read notes.txt": an "and" between two things that each stand alone.
    pieces = pieces.flatMap(splitAtAnd);
  }

  pieces = keepReportsWithTheirStep(pieces);
  if (pieces.length < 2 || pieces.length > maxPlanSteps) return [];
  if (!pieces.every(standsAlone)) return [];
  if (!plainly) {
    // Read off a "then" or an "and" alone, a split has to be sure: every step is something to do
    // (a question may only come last, as a check), and no step leans on the one before it with
    // "it", "that" or "the text" - "fetch the page and save it" is one thing, which the fetch path
    // does whole, not a fetch and then a save of nothing.
    if (!pieces.slice(0, -1).every((piece) => analyzeRequest(piece).shape === "command")) return [];
    if (pieces.slice(1).some((piece) => refersBack.test(piece) || leansOnIt.test(piece))) return [];
  }
  return pieces;
}

export type StepOutcome = {
  step: string;
  done: boolean;
  /** The first line of what the step answered, shortened. */
  said: string;
  /** The whole answer, when the line above had to cut it: the report gives it under the list. */
  full?: string;
};
/** As much of one step's answer as the report repeats in full. */
const longestInFull = 4000;

/** Whether a step's reply means the step happened. The strategies are the orchestrator's. */
export function stepSucceeded(result: { strategy?: string; assistantMessage: string; pendingConfirmation?: unknown }): boolean {
  if (result.pendingConfirmation) return false;
  if (result.strategy === "failed" || result.strategy === "stopped" || result.strategy === "error" || result.strategy === "cannot") return false;
  const text = result.assistantMessage.trim();
  if (text === notDoneReply || /^That did not get done\b/.test(text)) return false;
  if (/^I (?:couldn't|could not|can't|cannot) (?:answer|complete|run|do) that\b/i.test(text)) return false;
  return true;
}

export function firstLine(text: string, limit = 160): string {
  // A step that answered with a file or code: its fence lines go, or the report shows them as stray backticks
  // around the first words ("read notes.txt - done. notes.txt: ` Buy milk. `").
  const line = text.replace(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm, " ").replace(/\s+/g, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/** The report under a plan: each step, done or not, and how to carry on. */
export function planReport(outcomes: StepOutcome[], remaining: string[], waitingForYes: boolean): string {
  const done = outcomes.filter((outcome) => outcome.done).length;
  const total = outcomes.length + remaining.length;
  const lines = [`${done === total ? "Done" : `Done ${done} of ${total}`}${done === total ? `, all ${total} steps.` : " steps."}`];
  outcomes.forEach((outcome, index) => {
    lines.push(`${index + 1}. ${outcome.step} — ${outcome.done ? "done" : "not done"}${outcome.said ? `. ${outcome.said}` : "."}`);
  });
  remaining.forEach((step, index) => lines.push(`${outcomes.length + index + 1}. ${step} — not started.`));
  if (remaining.length > 0) {
    lines.push(waitingForYes
      ? `Step ${outcomes.length} is waiting for your yes; after that, say "continue" to carry on from step ${outcomes.length + 1}.`
      : `Stopped at step ${outcomes.length}. Say "continue" to carry on from step ${outcomes.length + 1}, or ask again another way.`);
  }
  outcomes.forEach((outcome, index) => {
    if (!outcome.full) return;
    const whole = outcome.full.length > longestInFull ? `${outcome.full.slice(0, longestInFull)}…` : outcome.full;
    lines.push("", `Step ${index + 1} in full:`, whole);
  });
  return lines.join("\n");
}
