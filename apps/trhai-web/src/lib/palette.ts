// How the command palette matches and what it says about the lists it is still reading.

/** How well a text matches: its start beats a word's start beats anywhere beats all the words in any order; 0 is no match. */
export function score(text: string, query: string): number {
  const haystack = text.toLowerCase();
  if (!query) return 1;
  if (haystack.startsWith(query)) return 4;
  if (haystack.includes(` ${query}`)) return 3;
  if (haystack.includes(query)) return 2;
  const words = query.split(/\s+/).filter(Boolean);
  return words.length > 1 && words.every((word) => haystack.includes(word)) ? 1 : 0;
}

/** A match on the title counts for more than one on the line under it; the two together still count for something. */
export function rankMatch(title: string, detail: string, query: string): number {
  return Math.max(score(title, query) * 2, score(detail, query), score(`${title} ${detail}`, query) > 0 ? 1 : 0);
}

/** Said under the results, so an empty answer is not mistaken for "there is none". */
export function searchNote(reading: boolean, searching: boolean, unread: number): string {
  if (reading) return "Reading what is saved…";
  if (searching) return "Searching files and conversations…";
  if (unread > 0) return `${unread} ${unread === 1 ? "list" : "lists"} could not be read, so results may be missing.`;
  return "";
}
