// What a memory is about: a category, so the Memory screen can be narrowed to one part of a life
// (TASKS P3-1). A memory already has a kind - fact, preference, decision, constraint - which says
// what sort of thing it is. A category says what it belongs to: "Personal", "Business", or a
// project the person named themselves ("Free City RP", "Nexus Forge").
//
// Three categories come with the app. Every other one is the person's own: nothing about anyone's
// projects is built in. A memory's category is the one the person chose for it; a memory nobody
// has filed is placed by its own words, each time it is listed, so memories saved before
// categories existed are sorted without being rewritten - and a project named today gathers the
// memories that already mention it.
//
// Pure: no store, no clock. assistMemoryStore.ts holds what each person chose and made.

/** The categories every copy starts with, in the order they are listed. */
export const builtInMemoryCategories = ["Personal", "Business", "Technical configuration"] as const;

export const maxMemoryCategoryLength = 40;
/** How many categories of their own one person can make. */
export const maxOwnMemoryCategories = 40;

/** A category's name as it is kept: one line, single spaces, no more than 40 characters. Empty when nothing is left. */
export function cleanMemoryCategory(name: unknown): string {
  if (typeof name !== "string") return "";
  // Control characters and line breaks have no place in a name shown on a button.
  const oneLine = [...name].map((character) => (character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? " " : character)).join("");
  return oneLine.replace(/\s+/g, " ").trim().slice(0, maxMemoryCategoryLength).trim();
}

/** Two names for one category: compared without case. */
export function sameMemoryCategory(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

/** The name as it is already written in `known`, or null when it is not one of them. */
export function knownMemoryCategory(name: string, known: readonly string[]): string | null {
  return known.find((entry) => sameMemoryCategory(entry, name)) ?? null;
}

/** The built-in categories, then the person's own in alphabetical order, each once. */
export function orderMemoryCategories(own: readonly string[]): string[] {
  const result: string[] = [...builtInMemoryCategories];
  const mine = own.filter((name) => name && !knownMemoryCategory(name, builtInMemoryCategories));
  for (const name of [...mine].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))) {
    if (!knownMemoryCategory(name, result)) result.push(name);
  }
  return result;
}

/** Whether `text` holds `name` as whole words ("Free City RP", not the "art" in "start"). */
function mentions(text: string, name: string): boolean {
  const haystack = text.toLowerCase();
  const needle = name.toLowerCase();
  if (!needle) return false;
  const wordCharacter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}]/u.test(character);
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (!wordCharacter(haystack[at - 1]) && !wordCharacter(haystack[at + needle.length])) return true;
  }
  return false;
}

/** Whether `text` names `name` as whole words; projectRecall.ts finds a project in a request with it. */
export const mentionsName = mentions;

// The rules that captured a memory already say when it is about the person themselves.
const personalRules = new Set(["profile", "introduction", "named-relation", "favourite"]);

const personalWords = /\b(?:my (?:name|birthday|wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|children|mom|mum|mother|dad|father|brother|sister|family|dog|cat|doctor|dentist|address|home|house|phone number)|i (?:live|was born|am allergic)|i'm allergic|allerg(?:y|ic|ies))\b/i;
const technicalWords = /\b(?:port|ip address|hostname|localhost|url|endpoint|api|server|database|sqlite|mariadb|mysql|config(?:uration)?|env(?:ironment)? variable|ssh|dns|repo(?:sitory)?|docker|firewall|router|npm|powershell)\b/i;
const businessWords = /\b(?:clients?|customers?|invoices?|revenue|suppliers?|vendors?|contracts?|sales|pricing|refunds?|payroll|llc|my (?:business|company|shop|store))\b/i;

/**
 * Where a memory nobody has filed belongs, from its own words: a category of the person's own
 * that it names (the longest such name), or else one of the built-in three when the words are
 * plainly about that; an empty string when neither. High-precision on purpose - an unfiled memory
 * is easy to file by hand, and a wrongly filed one is hidden from the place it is looked for.
 */
export function placeMemory(memory: { title: string; body: string; rule?: string }, own: readonly string[]): string {
  const text = `${memory.title} ${memory.body}`;
  const named = own
    .filter((name) => !knownMemoryCategory(name, builtInMemoryCategories) && mentions(text, name))
    .sort((a, b) => b.length - a.length)[0];
  if (named) return named;
  if (memory.rule && personalRules.has(memory.rule)) return "Personal";
  // Technical before personal: "my home server's port is 8080" is about the server.
  if (technicalWords.test(text)) return "Technical configuration";
  if (personalWords.test(text)) return "Personal";
  if (businessWords.test(text)) return "Business";
  return "";
}
