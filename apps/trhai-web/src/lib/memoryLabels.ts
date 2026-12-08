// How the Memory workspace describes what AETHQORIN remembers: the kind of each
// memory, how it came to be remembered (from the rule that captured it), and
// what each entry in the history means. Pure, so the wording is testable.

export type MemoryKind = "fact" | "preference" | "decision" | "constraint";

export type MemoryRow = {
  id: string;
  title: string;
  body: string;
  kind: MemoryKind;
  rule: string;
  createdAt: string;
  pinned: boolean;
  editedAt?: string;
  /** The category it is under; an empty string when it is under none. Absent from an API older than categories. */
  category?: string;
  /** Whether the person filed it there; otherwise its own words placed it. */
  filedByYou?: boolean;
  /** In the archive: past the newest the replies read, kept and searched, never deleted. Pinning, renaming or filing it brings it back. */
  archived?: boolean;
};

/** A choice of category in the filter: every memory, the ones under no category, or one category by name. */
export type CategoryChoice = { all: true } | { none: true } | { name: string };
export const everyCategory: CategoryChoice = { all: true };
export const noCategoryLabel = "No category";

export type MemoryAuditRow = {
  id: string;
  memoryId: string | null;
  action: "recorded" | "pinned" | "unpinned" | "relabeled" | "filed" | "forgotten" | "cleared";
  detail: string;
  createdAt: string;
};

export const memoryKinds: Array<{ id: MemoryKind; label: string; plural: string }> = [
  { id: "fact", label: "Fact", plural: "Facts" },
  { id: "preference", label: "Preference", plural: "Preferences" },
  { id: "decision", label: "Decision", plural: "Decisions" },
  { id: "constraint", label: "Constraint", plural: "Constraints" }
];

export function kindLabel(kind: string): string {
  return memoryKinds.find((entry) => entry.id === kind)?.label ?? "Memory";
}

/** How a memory came to be stored, in words, from the rule that captured it. */
export function howLearned(rule: string): string {
  switch (rule) {
    case "explicit-remember": return "You asked to remember this";
    case "explicit-note": return "You asked to note this";
    case "preference": return "You said you prefer this";
    case "dislike": return "You said you dislike this";
    case "favourite": return "You named a favourite";
    case "team-convention": return "A convention you described";
    case "hard-constraint": return "A must or must-not you set";
    case "requirement": return "A requirement you gave";
    case "profile":
    case "introduction": return "Something you said about yourself";
    case "named-relation": return "Someone you mentioned";
    default: return "Picked up from something you said";
  }
}

/** One line of the memory history, as a verb. */
export function auditVerb(action: MemoryAuditRow["action"]): string {
  switch (action) {
    case "recorded": return "Remembered";
    case "pinned": return "Pinned";
    case "unpinned": return "Unpinned";
    case "relabeled": return "Renamed";
    case "filed": return "Filed";
    case "forgotten": return "Forgot";
    case "cleared": return "Forgot everything";
  }
}

/**
 * The history line without its machinery: the store writes "Recorded via
 * explicit-remember: <title>", and the rule name is for tracing, not reading.
 */
export function auditDetail(entry: MemoryAuditRow): string {
  return entry.detail.replace(/^Recorded via [\w-]+:\s*/, "").trim();
}

const sameName = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** Whether a memory is under the chosen category. */
export function inCategory(memory: MemoryRow, choice: CategoryChoice): boolean {
  if ("all" in choice) return true;
  const under = memory.category ?? "";
  return "none" in choice ? under === "" : sameName(under, choice.name);
}

/**
 * Memories matching a search (title, body or the category's name), a kind and a category; order
 * kept (pinned first, newest next).
 */
export function filterMemories(list: MemoryRow[], query: string, kind: MemoryKind | "all", category: CategoryChoice = everyCategory): MemoryRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((memory) => {
    if (kind !== "all" && memory.kind !== kind) return false;
    if (!inCategory(memory, category)) return false;
    const text = `${memory.title} ${memory.body} ${memory.category ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * How many memories are under each category, in the order the categories are given, and how many
 * are under none. A memory under a category that is not in the list (one the API named and the
 * list has not caught up with) is counted under its own name at the end, so nothing is uncounted.
 */
export function countByCategory(list: MemoryRow[], categories: string[]): { named: Array<{ name: string; count: number }>; none: number } {
  const named = categories.map((name) => ({ name, count: 0 }));
  let none = 0;
  for (const memory of list) {
    const under = memory.category ?? "";
    if (!under) { none += 1; continue; }
    const row = named.find((entry) => sameName(entry.name, under));
    if (row) row.count += 1;
    else named.push({ name: under, count: 1 });
  }
  return { named, none };
}

/** The filter's value for a `<select>`, and back: "*" every memory, "" under none, otherwise "=" and the name. */
export function categoryChoiceValue(choice: CategoryChoice): string {
  return "all" in choice ? "*" : "none" in choice ? "" : `=${choice.name}`;
}
export function categoryChoiceFrom(value: string): CategoryChoice {
  return value === "*" ? everyCategory : value === "" ? { none: true } : { name: value.slice(1) };
}

/** Why a memory is where it is, in words. */
export function howFiled(memory: MemoryRow): string {
  if (memory.filedByYou) return memory.category ? "You filed it here" : "You took it out of every category";
  return memory.category ? "Placed by what it says; choose another to move it" : "Not in a category; choose one to file it";
}

/** How many memories of each kind there are, for the filter's counts. */
export function countByKind(list: MemoryRow[]): Record<MemoryKind | "all", number> {
  const counts = { all: list.length, fact: 0, preference: 0, decision: 0, constraint: 0 };
  for (const memory of list) if (memory.kind in counts) counts[memory.kind] += 1;
  return counts;
}
