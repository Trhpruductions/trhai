// A piece of writing as long as was asked for.
//
// Seen on the card on 2026-12-08: asked for "a 3000-word essay on the history of the printing
// press", Qwen2.5 Coder 7B wrote a good essay of 891 words and ended it. Nothing cut it short - a
// reply may run to the model's whole window (replyLimit) - the model simply concludes there. Small
// models do: told "in full and at the length asked for" (agentLoop.ts, declines.ts), they still
// write one reply's worth and wrap up.
//
// So a long piece is written in parts. When the request names a length in words (lengthAsked), the
// model is told up front that it will write in parts of about partWords and to stop where a part
// ends, without concluding (firstPartNote). Each time it stops short of the length, it is asked for
// the next part, carrying on from exactly where it stopped (nextPartNote); the part that reaches the
// length ends the piece. The parts stream one after another, so the person reads it as it grows,
// and the answer is all of them together.
//
// Bounded: at most maxParts parts, and a part that adds next to nothing (tooLittle words) ends it -
// a model that has nothing more to say is not asked forever. Only for writing: not once a tool has
// run, and not for a length under shortestAsked (one reply of that is easy for any model).

/** A request for fewer words than this is written in one reply, as before. */
export const shortestAsked = 400;
/** Up to this, one reply should do; above it, the piece is planned in parts from the start. */
export const onePartUpTo = 1_200;
/** About how much of the piece each part is. */
export const partWords = 700;
/** Never more parts than this, whatever was asked: 7,000 words or so. */
export const maxParts = 10;
/** A part that adds fewer words than this ends the piece: the model has finished. */
export const tooLittle = 60;
/** Within this share of the length asked, the piece is long enough. */
export const closeEnough = 0.85;

const numberWords: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, fifty: 50
};

/**
 * The length a request asks for, in words, or null: "a 3000-word essay", "3,000 words", "at least
 * 2000 words long", "a 2.5k word story", "two thousand words". Only a count of words: "3000
 * characters" or "a 10-page report" is not one, and neither is a number that is not a length
 * ("write about the 1440s", "300 words about my 2 cats" is 300).
 */
export function lengthAsked(request: string): number | null {
  const text = (request ?? "").toLowerCase().replace(/[‐-―]/g, "-");
  let best: number | null = null;
  const take = (value: number) => {
    if (Number.isFinite(value) && value > 0 && (best === null || value > best)) best = Math.round(value);
  };
  // 3000-word, 3,000 words, 3 000 words, 2.5k words, 2k-word
  for (const match of text.matchAll(/(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s*(k)?\s*-?\s*words?\b/g)) {
    if (aLimitBefore(text, match.index ?? 0)) continue;
    const digits = Number(match[1].replace(/[,\s]/g, ""));
    take(match[2] ? digits * 1000 : digits);
  }
  // two thousand words, five hundred words
  for (const match of text.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty)\s+(thousand|hundred)\s*-?\s*words?\b/g)) {
    if (aLimitBefore(text, match.index ?? 0)) continue;
    take(numberWords[match[1]] * (match[2] === "thousand" ? 1000 : 100));
  }
  return best;
}

/** "under 3000 words", "no more than 500 words": a limit, not a length to reach. */
function aLimitBefore(text: string, at: number): boolean {
  return /\b(?:under|below|at most|no more than|not more than|fewer than|less than|maximum(?: of)?|max\.?|up to|within|no longer than|not exceeding)\s*(?:of\s+)?(?:about\s+)?$/.test(text.slice(Math.max(0, at - 30), at));
}

/** Words in a text, as a person would count them. */
export function wordCount(text: string): number {
  return (text ?? "").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Whether a request is for a piece long enough to be written in parts from the start. */
export function writtenInParts(asked: number | null): asked is number {
  return asked !== null && asked > onePartUpTo;
}

/** Whether to ask for another part: the piece is still well short, the last part added something, and parts are left. */
export function wantsAnotherPart(asked: number | null, written: number, lastPart: number, partsSoFar: number): boolean {
  if (asked === null || asked < shortestAsked) return false;
  if (partsSoFar >= maxParts) return false;
  if (partsSoFar > 1 && lastPart < tooLittle) return false;
  return written < asked * closeEnough;
}

/** Whether the next part should be the one that ends the piece: one more part of about partWords reaches the length. */
export function isLastPart(asked: number, written: number): boolean {
  return asked * closeEnough - written <= partWords * 1.3;
}

/**
 * What comes after a part: another part, a short ending (the piece reached its length in a part
 * that was told not to conclude, so it stops mid-flow), or nothing - it is done.
 */
export function afterPart(asked: number | null, written: number, lastPart: number, partsSoFar: number, toldToEnd: boolean): "next" | "ending" | "done" {
  if (wantsAnotherPart(asked, written, lastPart, partsSoFar)) return "next";
  const stoppedMidway = asked !== null && writtenInParts(asked) && !toldToEnd && written >= asked * closeEnough;
  return stoppedMidway && partsSoFar < maxParts ? "ending" : "done";
}

/** The message that asks for the ending of a piece that reached its length mid-flow. */
export const endingNote =
  "The piece is long enough now. Write its ending: about 200 words that carry on from exactly where you stopped and bring it to a proper close. "
  + "Do not repeat or summarise what is written, and add no note about the parts.";

/** Added to the request when the piece will be written in parts. */
export function firstPartNote(asked: number): string {
  return `(This piece is about ${asked.toLocaleString("en-US")} words long, more than fits in one reply, so it is written in parts. `
    + `Write the first part now, about ${partWords} words, starting with the piece itself. Stop where the part ends, mid-piece: `
    + "no conclusion, no summary and no note about the parts. You will be asked for the next part.)";
}

/** The message that asks for the next part. */
export function nextPartNote(asked: number, written: number): string {
  const left = Math.max(asked - written, partWords);
  const last = isLastPart(asked, written);
  return `Continue the piece from exactly where you stopped. So far it is about ${written.toLocaleString("en-US")} of the `
    + `${asked.toLocaleString("en-US")} words asked for. Do not repeat or summarise anything already written, and do not `
    + "add a preface or any note about the parts: write the next words of the piece itself. "
    + (last
      ? `This is the last part: about ${left.toLocaleString("en-US")} words, ending the piece properly.`
      : `Write the next part, about ${partWords} words, and stop where it ends, without concluding.`);
}

/**
 * The parts as one piece. A part that opens by repeating the end of the one before (models do,
 * a sentence or so) has that much taken off; parts are joined on a paragraph break.
 */
export function joinParts(parts: string[]): string {
  let piece = "";
  for (const raw of parts) {
    let part = raw.trim();
    if (!part) continue;
    if (piece) {
      // The last sentence written, said again at the start of the next part.
      const lastSentence = /([^.!?\n]{20,}[.!?])\s*$/.exec(piece)?.[1]?.trim();
      if (lastSentence && part.startsWith(lastSentence)) part = part.slice(lastSentence.length).trim();
      // "Continuing from where I stopped:" and the like.
      part = part.replace(/^(?:\(?(?:continu(?:ing|ed)|part \d+)[^\n]{0,60}?[:.)]\s*\n?)/i, "").trim();
      if (!part) continue;
      piece += `\n\n${part}`;
    } else {
      piece = part;
    }
  }
  return piece;
}
