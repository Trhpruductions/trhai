import test from "node:test";
import assert from "node:assert/strict";
import {
  auditDetail, auditVerb, categoryChoiceFrom, categoryChoiceValue, countByCategory, countByKind, everyCategory, filterMemories, howFiled,
  howLearned, inCategory, kindLabel, type MemoryRow
} from "../src/lib/memoryLabels.js";

// The Memory workspace's wording and filtering.

const memory = (id: string, kind: MemoryRow["kind"], title: string, body = title, pinned = false): MemoryRow =>
  ({ id, kind, title, body, rule: "explicit-remember", createdAt: "2026-10-01T10:00:00.000Z", pinned });

const list = [
  memory("1", "fact", "Server restarts at 4am", "The DayZ server restarts at 4am every night", true),
  memory("2", "preference", "Prefers dark mode"),
  memory("3", "constraint", "Never delete Discord text"),
  memory("4", "fact", "API port", "The API runs on port 4000")
];

test("search matches every word, in the title or the body, in any order", () => {
  assert.deepEqual(filterMemories(list, "4am server", "all").map((entry) => entry.id), ["1"]);
  assert.deepEqual(filterMemories(list, "PORT", "all").map((entry) => entry.id), ["4"]);
  assert.deepEqual(filterMemories(list, "", "all").map((entry) => entry.id), ["1", "2", "3", "4"]);
  assert.deepEqual(filterMemories(list, "nothing like this", "all"), []);
});

test("a kind narrows the list, and the counts add up", () => {
  assert.deepEqual(filterMemories(list, "", "fact").map((entry) => entry.id), ["1", "4"]);
  assert.deepEqual(filterMemories(list, "port", "preference"), []);
  assert.deepEqual(countByKind(list), { all: 4, fact: 2, preference: 1, decision: 0, constraint: 1 });
});

test("how a memory was learned reads as a sentence, for every rule and an unknown one", () => {
  for (const rule of ["explicit-remember", "explicit-note", "preference", "dislike", "favourite", "team-convention",
    "hard-constraint", "requirement", "profile", "introduction", "named-relation", "something-new"]) {
    const said = howLearned(rule);
    // A sentence - and never a machine name like "explicit-remember" leaking
    // through (a one-word rule such as "favourite" is an ordinary word).
    assert.ok(/^[A-Z]/.test(said) && said.includes(" "), `${rule} -> ${said}`);
    if (rule.includes("-")) assert.ok(!said.includes(rule), `${rule} leaked into "${said}"`);
  }
  assert.equal(kindLabel("constraint"), "Constraint");
  assert.equal(kindLabel("unknown"), "Memory");
});

test("the history reads as verbs, without the store's tracing detail", () => {
  assert.equal(auditVerb("relabeled"), "Renamed");
  assert.equal(auditVerb("cleared"), "Forgot everything");
  assert.equal(auditDetail({ id: "a", memoryId: "1", action: "recorded", detail: "Recorded via explicit-remember: Server restarts at 4am", createdAt: "" }),
    "Server restarts at 4am");
});

// --- categories (TASKS P3-1) -------------------------------------------------------------------

const filed: MemoryRow[] = [
  { ...list[0], category: "Free City RP", filedByYou: true },
  { ...list[1], category: "Personal", filedByYou: false },
  { ...list[2], category: "", filedByYou: true },
  // From an API older than categories: no category at all.
  list[3]
];

test("a category narrows the list, alone and together with a kind and a search", () => {
  assert.deepEqual(filterMemories(filed, "", "all", { name: "free city rp" }).map((entry) => entry.id), ["1"]);
  assert.deepEqual(filterMemories(filed, "", "all", { none: true }).map((entry) => entry.id), ["3", "4"]);
  assert.deepEqual(filterMemories(filed, "", "all", everyCategory).map((entry) => entry.id), ["1", "2", "3", "4"]);
  assert.deepEqual(filterMemories(filed, "", "fact", { none: true }).map((entry) => entry.id), ["4"]);
  assert.deepEqual(filterMemories(filed, "port", "all", { name: "Personal" }), []);
  // Left out, the category is every category: what the screen did before there were any.
  assert.deepEqual(filterMemories(filed, "", "fact").map((entry) => entry.id), ["1", "4"]);
  assert.equal(inCategory(filed[3], { none: true }), true);
});

test("a search finds a memory by the name of its category", () => {
  assert.deepEqual(filterMemories(filed, "free city", "all").map((entry) => entry.id), ["1"]);
});

test("the counts by category add up, in the order given, and nothing is uncounted", () => {
  const counted = countByCategory(filed, ["Personal", "Business", "Free City RP"]);
  assert.deepEqual(counted.named, [{ name: "Personal", count: 1 }, { name: "Business", count: 0 }, { name: "Free City RP", count: 1 }]);
  assert.equal(counted.none, 2);
  assert.equal(counted.named.reduce((sum, entry) => sum + entry.count, 0) + counted.none, filed.length);

  // A category the list of categories does not have yet is still counted, under its own name.
  const late = countByCategory(filed, ["Personal"]);
  assert.deepEqual(late.named, [{ name: "Personal", count: 1 }, { name: "Free City RP", count: 1 }]);
});

test("the filter's value goes to a select and comes back the same, whatever the category is called", () => {
  for (const choice of [everyCategory, { none: true as const }, { name: "Free City RP" }, { name: "*" }, { name: "=odd" }, { name: "+" }]) {
    assert.deepEqual(categoryChoiceFrom(categoryChoiceValue(choice)), choice);
  }
});

test("why a memory is where it is reads as words, and filing is in the history", () => {
  assert.equal(howFiled(filed[0]), "You filed it here");
  assert.equal(howFiled(filed[2]), "You took it out of every category");
  assert.match(howFiled(filed[1]), /^Placed by what it says/);
  assert.match(howFiled(filed[3]), /^Not in a category/);
  assert.equal(auditVerb("filed"), "Filed");
});
