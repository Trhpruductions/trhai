import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Memories past the cap are archived, never deleted (the owner, 2026-12-08: "remember everything").
//
// Tested with a cap of 20 rather than 2,000: the behaviour is the same, and 2,000 saves of the
// encrypted memory file per test took four minutes of the suite. Set before the store is imported,
// which reads it once.
process.env.ASSIST_MEMORY_CAP = "20";
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-memory-archive-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");

const {
  forgetAllMemories,
  forgetMemory,
  listSessionMemories,
  maxMemoriesPerSession,
  recordMemoriesFromMessage,
  resetAssistMemory,
  retrieveSessionMemories,
  setMemoryPinned
} = await import("../src/services/assistMemoryStore.js");

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

test("the cap here is the small one this file asked for", () => {
  assert.equal(maxMemoriesPerSession, 20);
});

test("an archived memory comes back when it is pinned, renamed or said again; forgetting it removes it", () => {
  resetAssistMemory("c6");
  for (let index = 0; index < maxMemoriesPerSession + 3; index += 1) {
    recordMemoriesFromMessage("c6", `Remember that filler entry ${index} exists.`);
  }
  const archived = () => listSessionMemories("c6").filter((entry) => entry.archived);
  assert.equal(archived().length, 3);
  const [first, second, third] = archived().reverse();

  assert.ok(setMemoryPinned("c6", first.id, true), "pinning reaches into the archive");
  assert.equal(retrieveSessionMemories("c6", 1)[0].id, first.id, "back, pinned, and first");

  recordMemoriesFromMessage("c6", "Remember that filler entry 1 exists.");
  assert.ok(retrieveSessionMemories("c6", maxMemoriesPerSession + 10).some((entry) => entry.id === second.id), "said again, it is the same memory, back in use");
  assert.equal(listSessionMemories("c6").filter((entry) => /filler entry 1 exists/.test(entry.body)).length, 1, "kept once, not twice");

  const stillArchived = archived().find((entry) => entry.id === third.id) ?? archived()[0];
  assert.ok(forgetMemory("c6", stillArchived.id), "forgetting reaches into the archive");
  assert.equal(listSessionMemories("c6").some((entry) => entry.id === stillArchived.id), false);
});

test("forgetting everything, and erasing the person, take the archive too; it is kept on disk across a restart", async () => {
  const { eraseSessionMemory, reloadAssistMemoryFromDisk, archivedMemoryCount } = await import("../src/services/assistMemoryStore.js");
  resetAssistMemory("c7");
  for (let index = 0; index < maxMemoriesPerSession + 2; index += 1) recordMemoriesFromMessage("c7", `Remember that filler entry ${index} exists.`);
  reloadAssistMemoryFromDisk();
  assert.equal(archivedMemoryCount("c7"), 2, "the archive outlives a restart");
  assert.equal(forgetAllMemories("c7"), maxMemoriesPerSession + 2);
  assert.equal(listSessionMemories("c7").length, 0);

  resetAssistMemory("c8");
  for (let index = 0; index < maxMemoriesPerSession + 2; index += 1) recordMemoriesFromMessage("c8", `Remember that filler entry ${index} exists.`);
  assert.equal(eraseSessionMemory("c8").memories, maxMemoriesPerSession + 2);
  reloadAssistMemoryFromDisk();
  assert.equal(listSessionMemories("c8").length, 0, "gone from disk too");
});
