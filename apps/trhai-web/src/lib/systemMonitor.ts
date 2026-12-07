// The System and Network workspaces' wording: the window a loaded model was
// given, when it will be let go, and what the service's listen address means
// for who can reach it. Pure, so it is testable without a screen.

export type LoadedModel = {
  name: string;
  sizeBytes: number;
  /** The context window the engine gave it on this card, in tokens. */
  windowTokens: number | null;
};
export type Listening = {
  port: number;
  /** Every address the service bound: this PC's two, unless other devices are let in. */
  addresses: Array<{ address: string; family: string }>;
  fromNetwork: boolean;
  /** Whether a request from another device has to carry the access key. */
  keyRequired: boolean;
} | null;
/** Whether other devices are let in, and - on this PC only - the key they need. */
export type NetworkAccess = { otherDevices: boolean; header: string; key: string | null };

/**
 * The window a loaded model was given, in words: "9,216-token window". The
 * engine fits it to the graphics card, so it differs from one model to the
 * next. Null when the engine has not said.
 */
export function windowWords(model: LoadedModel): string | null {
  return model.windowTokens && model.windowTokens > 0 ? `${model.windowTokens.toLocaleString("en-US")}-token window` : null;
}

/** When a loaded model is let go if nothing uses it: "let go after 5 idle minutes". */
export function idleWords(idleUnloadSeconds: number | null | undefined): string {
  if (!idleUnloadSeconds || idleUnloadSeconds <= 0) return "kept loaded";
  if (idleUnloadSeconds < 90) return `let go after ${Math.round(idleUnloadSeconds)} idle seconds`;
  const minutes = Math.round(idleUnloadSeconds / 60);
  return `let go after ${minutes} idle minute${minutes === 1 ? "" : "s"}`;
}

/** "127.0.0.1 and ::1", "every address" - what the service is bound to, in words. */
function boundTo(addresses: Array<{ address: string }>): string {
  if (addresses.some(({ address }) => address === "::" || address === "0.0.0.0")) return "every address";
  const names = addresses.map(({ address }) => address);
  if (names.length <= 1) return names[0] ?? "no address";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Who can reach the service, from what it is bound to. */
export function reachWords(listening: Listening): { text: string; fromNetwork: boolean | null } {
  if (!listening) return { text: "Not known - the service has not said what it is listening on.", fromNetwork: null };
  const where = `Listening on ${boundTo(listening.addresses)}, port ${listening.port}`;
  if (!listening.fromNetwork) return { text: `${where}: only this PC can reach it.`, fromNetwork: false };
  // What it is bound to is known; whether Windows Firewall lets the port
  // through is not, so the reach is stated with that condition.
  const reach = `${where}: other devices on your network can reach it, unless a firewall blocks the port`;
  return listening.keyRequired
    ? { text: `${reach}, and only with the access key.`, fromNetwork: true }
    : { text: `${reach}.`, fromNetwork: true };
}

/**
 * The addresses worth showing: this PC's own, with loopback and link-local
 * left out unless asked for - fe80: in IPv6, and 169.254.x.x in IPv4, which
 * Windows gives an adapter that never got an address of its own.
 */
export function visibleAddresses<T extends { address: string; family: string; internal: boolean }>(list: T[], all: boolean): T[] {
  if (all) return list;
  return list.filter((entry) => !entry.internal && !entry.address.toLowerCase().startsWith("fe80:") && !entry.address.startsWith("169.254."));
}

/** How one model has done on this PC, as the API keeps it (apps/api modelUsage.ts, KNOWN_ISSUES #8). */
export type ModelRecord = {
  name: string;
  calls: number;
  answeredShare: number | null;
  cutOff: number;
  noReply: number;
  failed: number;
  stopped: number;
  declined: number;
  toolCalls: number;
  toolCallsOkShare: number | null;
  medianFirstWordMs: number | null;
  medianCharsPerSecond: number | null;
  /** Times it was loaded onto the card for a request, loads that failed, and how long a load typically takes. */
  loads?: number;
  loadsFailed?: number;
  medianLoadMs?: number | null;
  lastUsedAt: string | null;
  lastOutcome: "ok" | "cut-off" | "no-reply" | "failed" | "stopped" | null;
};

const share = (value: number) => `${Math.round(value * 100)}%`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "1.2 s", "850 ms". */
export function shortDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/**
 * A model's record in words: a headline (how often it answered) with a tone, and the facts beneath -
 * only what was measured, and nothing for what was not.
 */
export function modelRecordWords(record: ModelRecord): { headline: string; tone: "ok" | "warn" | "danger" | ""; facts: string[] } {
  // Loaded - by a warm-up, say - and not asked anything yet: there is nothing to say of its answers.
  const headline = record.calls === 0
    ? "Not asked yet"
    : record.answeredShare === null
      ? `Asked ${plural(record.calls, "time")}, stopped each time`
      : `Answered ${share(record.answeredShare)} of ${plural(record.calls - record.stopped, "request")}`;
  const tone = record.answeredShare === null ? "" : record.answeredShare >= 0.9 ? "ok" : record.answeredShare >= 0.6 ? "warn" : "danger";
  const misses = [
    record.noReply ? `${record.noReply} with no reply in time` : null,
    record.cutOff ? `${plural(record.cutOff, "reply", "replies")} cut off at the limit` : null,
    record.failed ? `${record.failed} refused by the engine` : null,
    record.loadsFailed ? `${plural(record.loadsFailed, "load")} failed` : null
  ].filter((entry): entry is string => entry !== null);
  const facts = [
    record.medianFirstWordMs !== null ? `First word in ${shortDuration(record.medianFirstWordMs)} (typical)` : null,
    // About six characters to an English word, with its space.
    record.medianCharsPerSecond !== null ? `Writes about ${plural(Math.max(1, Math.round(record.medianCharsPerSecond / 6)), "word")} a second` : null,
    record.loads
      ? `Loaded ${plural(record.loads, "time")}${typeof record.medianLoadMs === "number" ? `, typically in ${shortDuration(record.medianLoadMs)}` : ""}`
      : null,
    record.toolCalls ? `${plural(record.toolCalls, "tool call")}, ${share(record.toolCallsOkShare ?? 0)} with a result` : null,
    record.declined ? `Declined ${plural(record.declined, "task")}` : null,
    misses.length ? misses.join(", ") : null
  ].filter((entry): entry is string => entry !== null);
  return { headline, tone, facts };
}
