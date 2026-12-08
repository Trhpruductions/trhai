import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";

// The store reads ASSIST_MEMORY_FILE at import time, so it must be set before
// createApp or assistMemoryStore is loaded — a static import would already
// have pulled the module in with the real, un-isolated path baked in.
//
// Caught live: this file and assist-memory.test.ts both wrote through the
// default path, apps/api/data/assist-memory.json — the same file the running
// dev server reads and writes. A `remember` a user had saved earlier in the
// same machine's session was silently overwritten by a test run's fixture
// data the next time the suite ran.
// All five are set defensively — createApp() loads every store server.js
// wires up, regardless of which routes this file happens to exercise today.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-memory-controls-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");
const {
  forgetAllMemories,
  forgetMemory,
  getMemoryAudit,
  listSessionMemories,
  maxMemoriesPerSession,
  recordMemoriesFromMessage,
  relabelMemory,
  resetAssistMemory,
  retrieveSessionMemories,
  setMemoryPinned
} = await import("../src/services/assistMemoryStore.js");

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

test("forgetting a memory removes it from retrieval immediately", () => {
  resetAssistMemory("c1");
  const [entry] = recordMemoriesFromMessage("c1", "Remember that the API key rotates weekly.");

  assert.equal(retrieveSessionMemories("c1").length, 1);
  assert.equal(forgetMemory("c1", entry.id), true);
  assert.equal(retrieveSessionMemories("c1").length, 0);
});

test("forgetting an unknown memory reports failure", () => {
  resetAssistMemory("c2");
  assert.equal(forgetMemory("c2", "does-not-exist"), false);
});

test("pinned memories rank ahead of newer unpinned ones", () => {
  resetAssistMemory("c3");
  const [oldest] = recordMemoriesFromMessage("c3", "Remember that alpha matters most.");
  recordMemoriesFromMessage("c3", "Remember that beta is newer.");
  recordMemoriesFromMessage("c3", "Remember that gamma is newest.");

  // Without pinning, recency wins.
  assert.match(retrieveSessionMemories("c3")[0].body, /gamma/i);

  setMemoryPinned("c3", oldest.id, true);
  assert.match(retrieveSessionMemories("c3")[0].body, /alpha/i);
});

test("pinned memories survive the per-session cap", () => {
  resetAssistMemory("c4");
  const [pinned] = recordMemoriesFromMessage("c4", "Remember that this one must never be evicted.");
  setMemoryPinned("c4", pinned.id, true);

  for (let index = 0; index < maxMemoriesPerSession + 20; index += 1) {
    recordMemoriesFromMessage("c4", `Remember that filler entry ${index} exists.`);
  }

  const live = retrieveSessionMemories("c4", maxMemoriesPerSession + 100);
  assert.ok(live.some((entry) => entry.id === pinned.id), "pinned entry was moved out");
  assert.equal(live.length, maxMemoriesPerSession, "the live store stays at its cap");

  // Nothing went: the rest are archived, listed (and so searched) after the live ones.
  const all = listSessionMemories("c4");
  assert.equal(all.length, maxMemoriesPerSession + 21);
  assert.equal(all.filter((entry) => entry.archived).length, 21);
  assert.ok(all.some((entry) => /filler entry 0 exists/.test(entry.body)), "the oldest is still there");
  assert.equal(all.at(-1)?.archived, true, "archived ones come last");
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

test("unpinning restores normal recency ordering", () => {
  resetAssistMemory("c5");
  const [first] = recordMemoriesFromMessage("c5", "Remember that alpha is old.");
  recordMemoriesFromMessage("c5", "Remember that omega is new.");

  setMemoryPinned("c5", first.id, true);
  assert.match(retrieveSessionMemories("c5")[0].body, /alpha/i);

  setMemoryPinned("c5", first.id, false);
  assert.match(retrieveSessionMemories("c5")[0].body, /omega/i);
});

test("relabeling changes the title but preserves the extracted body", () => {
  resetAssistMemory("c6");
  const [entry] = recordMemoriesFromMessage("c6", "Remember that we deploy behind a feature flag.");

  const updated = relabelMemory("c6", entry.id, "  Deployment policy  ");

  assert.equal(updated?.title, "Deployment policy");
  assert.match(updated?.body ?? "", /feature flag/i);
  assert.ok(updated?.editedAt);
});

test("relabeling rejects a blank title", () => {
  resetAssistMemory("c7");
  const [entry] = recordMemoriesFromMessage("c7", "Remember that blanks are invalid.");

  assert.equal(relabelMemory("c7", entry.id, "   "), null);
});

test("clearing removes every memory for the session only", () => {
  resetAssistMemory();
  recordMemoriesFromMessage("keep", "Remember that this survives.");
  recordMemoriesFromMessage("wipe", "Remember that this goes away.");

  assert.equal(forgetAllMemories("wipe"), 1);
  assert.equal(listSessionMemories("wipe").length, 0);
  assert.equal(listSessionMemories("keep").length, 1);
});

test("control actions are written to the audit trail", () => {
  resetAssistMemory("c8");
  const [entry] = recordMemoriesFromMessage("c8", "Remember that auditing matters.");
  setMemoryPinned("c8", entry.id, true);
  relabelMemory("c8", entry.id, "Auditing");
  forgetMemory("c8", entry.id);

  const actions = getMemoryAudit("c8").map((item) => item.action);

  // Newest first.
  assert.deepEqual(actions, ["forgotten", "relabeled", "pinned", "recorded"]);
});

test("audit is scoped per session", () => {
  resetAssistMemory();
  recordMemoriesFromMessage("audit-a", "Remember that a happened.");
  recordMemoriesFromMessage("audit-b", "Remember that b happened.");

  const scoped = getMemoryAudit("audit-a");
  assert.equal(scoped.length, 1);
  assert.match(scoped[0].detail, /a happened/i);
});

async function startTestServer() {
  const app = createApp();
  const server = app.listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
}

test("memory control routes list, pin, relabel and forget", async () => {
  resetAssistMemory("route-session");
  const server = await startTestServer();

  try {
    await fetch(`${server.baseUrl}/v1/assist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "general",
        sessionId: "route-session",
        message: "Remember that we release on Thursdays."
      })
    });

    const listed = await fetch(`${server.baseUrl}/v1/assist/memory?sessionId=route-session`);
    const listPayload = await listed.json() as { data?: { memories?: Array<{ id: string; title: string }> } };
    const memory = listPayload.data?.memories?.[0];
    assert.ok(memory, "expected a stored memory");

    const patched = await fetch(`${server.baseUrl}/v1/assist/memory/${memory.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "route-session", pinned: true, title: "Release cadence" })
    });
    const patchPayload = await patched.json() as { data?: { memory?: { pinned: boolean; title: string } } };
    assert.equal(patched.status, 200);
    assert.equal(patchPayload.data?.memory?.pinned, true);
    assert.equal(patchPayload.data?.memory?.title, "Release cadence");

    const deleted = await fetch(
      `${server.baseUrl}/v1/assist/memory/${memory.id}?sessionId=route-session`,
      { method: "DELETE" }
    );
    assert.equal(deleted.status, 200);

    const after = await fetch(`${server.baseUrl}/v1/assist/memory?sessionId=route-session`);
    const afterPayload = await after.json() as { data?: { memories?: unknown[] } };
    assert.equal(afterPayload.data?.memories?.length, 0);
  } finally {
    await server.close();
  }
});

test("memory routes require a session id", async () => {
  const server = await startTestServer();

  try {
    const listed = await fetch(`${server.baseUrl}/v1/assist/memory`);
    assert.equal(listed.status, 400);

    const patched = await fetch(`${server.baseUrl}/v1/assist/memory/abc`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: true })
    });
    assert.equal(patched.status, 400);

    const deleted = await fetch(`${server.baseUrl}/v1/assist/memory/abc`, { method: "DELETE" });
    assert.equal(deleted.status, 400);
  } finally {
    await server.close();
  }
});

test("one session cannot forget another session's memory", async () => {
  resetAssistMemory();
  const server = await startTestServer();

  try {
    const [entry] = recordMemoriesFromMessage("owner", "Remember that this belongs to owner.");

    const attacked = await fetch(
      `${server.baseUrl}/v1/assist/memory/${entry.id}?sessionId=attacker`,
      { method: "DELETE" }
    );

    assert.equal(attacked.status, 404);
    assert.equal(listSessionMemories("owner").length, 1);
  } finally {
    await server.close();
  }
});
