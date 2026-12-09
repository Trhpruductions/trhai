// The assistant's own memory tools, narrowed to one category (TASKS P3-1, the part left open).
//
// The Memory screen could be narrowed to a category from the start, but search_memory and
// list_memories saw every memory at once: "what do you remember about Free City RP" was a search
// for those words across everything, and a memory filed under it that did not say the name was
// missed. With a category, the tools read exactly what the person sees under it on the screen.

import { knownMemoryCategory, sameMemoryCategory } from "./memoryCategories.js";
import type { ScorableMemory } from "./memoryRelevance.js";

export type CategoryMemories =
  | { kind: "found"; category: string; memories: ScorableMemory[] }
  | { kind: "unknown"; categories: string[] };

/** Letters and digits only, lower case: "free-city rp" and "Free City RP" are one name. */
function squashed(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * The category a name means, as it is written in `categories`: the same name in any case, else the
 * same letters and digits. Null when it is none of them - a near miss is not guessed at, because
 * the wrong category would answer with the wrong memories as if they were all there is.
 */
export function resolveMemoryCategory(name: string, categories: readonly string[]): string | null {
  const exact = knownMemoryCategory(name.trim(), categories);
  if (exact) return exact;
  const wanted = squashed(name);
  if (!wanted) return null;
  return categories.find((category) => squashed(category) === wanted) ?? null;
}

/**
 * The memories filed under a category, in the order they are given (the store lists pinned first,
 * then newest, then the archive), or the categories there are when the name is not one of them.
 */
export function memoriesInCategory(
  name: string,
  filed: ReadonlyArray<ScorableMemory & { category: string }>,
  categories: readonly string[]
): CategoryMemories {
  const category = resolveMemoryCategory(name, categories);
  if (!category) return { kind: "unknown", categories: [...categories] };
  return {
    kind: "found",
    category,
    memories: filed
      .filter((memory) => sameMemoryCategory(memory.category, category))
      .map(({ id, title, body, pinned, createdAt }) => ({ id, title, body, pinned, createdAt }))
  };
}
