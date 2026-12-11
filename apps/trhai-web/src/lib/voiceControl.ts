/**
 * The small decisions behind talking to AETHQORIN, kept pure so they can be tested without a microphone.
 *
 * Three of them live here:
 *
 *  - which spoken words are a command to the voice itself ("stop", "pause", "I'm back") rather than a request;
 *  - when someone talking over the reply means "let me speak" (barge-in);
 *  - whether a push-to-talk press was held long enough to be speech or was only a tap.
 *
 * None of this is speech recognition. Whisper turns audio into words on this PC; this only reads the words.
 */

export type VoiceCommand = "stop" | "pause" | "resume";

/** Said before a command without changing it: "hey, stop", "AETHQORIN, pause please". */
const leadIns = new Set(["hey", "hi", "ok", "okay", "please", "aethqorin", "jarvis", "computer", "assistant"]);
const leadOuts = new Set(["please", "now", "thanks", "thank", "you", "for", "a", "moment", "second", "bit"]);

const phrases: Record<VoiceCommand, string[]> = {
  stop: ["stop", "stop talking", "stop speaking", "be quiet", "quiet", "hush", "shush", "enough", "cancel", "never mind", "nevermind", "that's enough", "thats enough"],
  pause: ["pause", "pause listening", "stop listening", "hold on", "hang on", "wait", "one moment", "give me a minute", "mute yourself"],
  // "continue" is not here: it already resumes a plan that stopped part way.
  resume: ["resume", "resume listening", "start listening", "keep listening", "i'm back", "im back", "wake up", "listen"]
};

const commandByPhrase = new Map<string, VoiceCommand>();
for (const command of Object.keys(phrases) as VoiceCommand[]) {
  for (const phrase of phrases[command]) commandByPhrase.set(phrase, command);
}

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The command a whole utterance is, or null.
 *
 * Only a whole short utterance counts. "Stop the timer" and "wait for the build to finish" are requests and must
 * reach the assistant; only "stop", "wait" and their politer forms are about the voice.
 */
export function voiceCommand(text: string): VoiceCommand | null {
  const words = normalise(text).split(" ").filter(Boolean);
  while (words.length > 1 && leadIns.has(words[0])) words.shift();
  if (words.length === 0 || words.length > 7) return null;
  // The whole phrase first, then with trailing politeness taken off a word at a time: "one moment" is a phrase of its
  // own, while "hold on for a moment" is "hold on" once "moment", "a" and "for" are gone.
  for (;;) {
    const found = commandByPhrase.get(words.join(" "));
    if (found) return found;
    if (words.length <= 1 || !leadOuts.has(words[words.length - 1])) return null;
    words.pop();
  }
}

export type BargeInOptions = {
  /** How loud the microphone must be, 0..1, to count as someone speaking over the reply. */
  level: number;
  /** How long it must stay that loud, so a cough or a clap does not cut the reply off. */
  holdMs: number;
};

/**
 * Loud enough that the reply's own sound leaking back into the microphone does not reach it, and held long enough
 * that a word is clearly under way. Echo cancellation in the browser does the rest; this stays an option, off until
 * the person turns it on, because a speaker close to the microphone can still defeat it.
 */
export const defaultBargeIn: BargeInOptions = { level: 0.5, holdMs: 380 };

export type BargeInState = { loudSince: number | null };

export const initialBargeIn: BargeInState = { loudSince: null };

/** One microphone reading in; whether to stop the voice and start listening out. */
export function stepBargeIn(
  state: BargeInState,
  micLevel: number,
  speaking: boolean,
  now: number,
  options: BargeInOptions = defaultBargeIn
): { state: BargeInState; interrupt: boolean } {
  if (!speaking || micLevel < options.level) return { state: { loudSince: null }, interrupt: false };
  const since = state.loudSince ?? now;
  if (now - since >= options.holdMs) return { state: { loudSince: null }, interrupt: true };
  return { state: { loudSince: since }, interrupt: false };
}

/** Pressed for less than this is a tap, not speech. */
export const minimumHoldMs = 350;

/** What to do when the push-to-talk key or button is let go. */
export function holdOutcome(heldMs: number): "send" | "cancel" {
  return heldMs >= minimumHoldMs ? "send" : "cancel";
}
