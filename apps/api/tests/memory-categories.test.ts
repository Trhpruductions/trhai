import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";

// Memory categories (TASKS P3-1): a memory carries a category, the Memory screen can be narrowed
// to one, and memories saved before categories existed are kept and sorted without being rewritten.
//
// The store reads its file path at import time, so every path is set before anything is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-memory-categories-"));
const memoryFile = path.join(dataDir, "memory.json");
process.env.ASSIST_MEMORY_FILE = memoryFile;
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");
const {
  addMemoryCategory, eraseSessionMemory, getMemoryAudit, listFiledMemories, listMemoryCategories, listSessionMemories,
  recordMemoriesFromMessage, recordSingleMemory, reloadAssistMemoryFromDisk, removeMemoryCategory, resetAssistMemory,
  setMemoryCategory
} = await import("../src/services/assistMemoryStore.js");
const {
  builtInMemoryCategories, cleanMemoryCategory, maxMemoryCategoryLength, maxOwnMemoryCategories, orderMemoryCategories, placeMemory
} = await import("../src/services/memoryCategories.js");
const { writeProtectedJsonFile } = await import("../src/services/protectedJson.js");
const { buildExport } = await import("../src/services/privacy.js");

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

// --- the rules --------------------------------------------------------------------------------

test("a category's name is kept as one tidy line", () => {
  assert.equal(cleanMemoryCategory("  Free   City  RP "), "Free City RP");
  assert.equal(cleanMemoryCategory("Nexus\nForge\t"), "Nexus Forge");
  assert.equal(cleanMemoryCategory("   "), "");
  assert.equal(cleanMemoryCategory(42), "");
  assert.equal(cleanMemoryCategory("x".repeat(90)).length, maxMemoryCategoryLength);
});

test("the built-in categories come first, then the person's own in alphabetical order, each once", () => {
  assert.deepEqual(orderMemoryCategories(["Nexus Forge", "free city rp", "business", "Nexus forge"]),
    [...builtInMemoryCategories, "free city rp", "Nexus Forge"]);
});

test("a memory nobody filed is placed by a category of the person's own that it names", () => {
  const own = ["Free City RP", "Free City"];
  // The longest name it mentions wins, whatever the case.
  assert.equal(placeMemory({ title: "x", body: "the free city rp server restarts at 4am" }, own), "Free City RP");
  assert.equal(placeMemory({ title: "x", body: "Free City has two mayors" }, own), "Free City");
  // A whole name, not letters inside another word.
  assert.equal(placeMemory({ title: "x", body: "the charts start on Monday" }, ["Art"]), "");
});

test("without a named category, plain words place a memory in one of the built-in three, or nowhere", () => {
  assert.equal(placeMemory({ title: "x", body: "my api port is 8080" }, []), "Technical configuration");
  assert.equal(placeMemory({ title: "x", body: "my wife's name is Dana", rule: "explicit-remember" }, []), "Personal");
  assert.equal(placeMemory({ title: "x", body: "Dana", rule: "named-relation" }, []), "Personal");
  assert.equal(placeMemory({ title: "x", body: "invoices go out on the first of the month" }, []), "Business");
  assert.equal(placeMemory({ title: "x", body: "the meeting moved to Thursday" }, []), "");
  // About the server, though it says "my home".
  assert.equal(placeMemory({ title: "x", body: "my home server's port is 8080" }, []), "Technical configuration");
});

// --- the store --------------------------------------------------------------------------------

test("every person starts with the built-in categories and can make their own", () => {
  resetAssistMemory();
  assert.deepEqual(listMemoryCategories("cat-1"), [...builtInMemoryCategories]);

  assert.deepEqual(addMemoryCategory("cat-1", "  Free City   RP "), { status: "added", name: "Free City RP" });
  // The same name again, in another case or a built-in one, is not a second category.
  assert.deepEqual(addMemoryCategory("cat-1", "free city rp"), { status: "exists", name: "Free City RP" });
  assert.deepEqual(addMemoryCategory("cat-1", "personal"), { status: "exists", name: "Personal" });
  assert.deepEqual(addMemoryCategory("cat-1", "   "), { status: "invalid" });
  assert.deepEqual(listMemoryCategories("cat-1"), [...builtInMemoryCategories, "Free City RP"]);

  // One person's categories are not another's.
  assert.deepEqual(listMemoryCategories("cat-other"), [...builtInMemoryCategories]);
});

test("a person can make only so many categories", () => {
  resetAssistMemory();
  for (let index = 0; index < maxOwnMemoryCategories; index += 1) {
    assert.equal(addMemoryCategory("cat-full", `Project ${index}`).status, "added");
  }
  assert.deepEqual(addMemoryCategory("cat-full", "One more"), { status: "full" });
});

test("a memory is listed under the category chosen for it, and otherwise where its words place it", () => {
  resetAssistMemory();
  const [port] = recordMemoriesFromMessage("cat-2", "Remember that my api port is 8080.");
  const [meeting] = recordMemoriesFromMessage("cat-2", "Remember that the meeting moved to Thursday.");

  let filed = listFiledMemories("cat-2");
  assert.equal(filed.find((entry) => entry.id === port.id)?.category, "Technical configuration");
  assert.equal(filed.find((entry) => entry.id === port.id)?.filedByYou, false);
  assert.equal(filed.find((entry) => entry.id === meeting.id)?.category, "");

  // Chosen by the person: that is where it is, whatever its words say.
  assert.equal(setMemoryCategory("cat-2", port.id, "business")?.category, "Business");
  // A name that is not a category yet becomes one of theirs.
  assert.equal(setMemoryCategory("cat-2", meeting.id, "Nexus Forge")?.category, "Nexus Forge");
  filed = listFiledMemories("cat-2");
  assert.equal(filed.find((entry) => entry.id === port.id)?.category, "Business");
  assert.equal(filed.find((entry) => entry.id === port.id)?.filedByYou, true);
  assert.equal(filed.find((entry) => entry.id === meeting.id)?.category, "Nexus Forge");
  assert.deepEqual(listMemoryCategories("cat-2"), [...builtInMemoryCategories, "Nexus Forge"]);

  // Taken out of every category on purpose: it stays out, though its words would place it.
  assert.equal(setMemoryCategory("cat-2", port.id, null)?.category, "");
  const out = listFiledMemories("cat-2").find((entry) => entry.id === port.id);
  assert.equal(out?.category, "");
  assert.equal(out?.filedByYou, true);

  assert.equal(setMemoryCategory("cat-2", "no-such-memory", "Business"), null);
  // What was done is in the history, without machinery.
  assert.ok(getMemoryAudit("cat-2").some((entry) => entry.action === "filed" && /under Nexus Forge/.test(entry.detail)));
});

test("a project named today gathers the memories that already mention it", () => {
  resetAssistMemory();
  const [entry] = recordMemoriesFromMessage("cat-3", "Remember that the Free City RP whitelist opens on Friday.");
  assert.equal(listFiledMemories("cat-3")[0].category, "");

  addMemoryCategory("cat-3", "Free City RP");
  assert.equal(listFiledMemories("cat-3")[0].category, "Free City RP");
  // Nothing was written into the memory to do it.
  assert.equal(listSessionMemories("cat-3").find((memory) => memory.id === entry.id)?.category, undefined);
});

test("removing a category removes no memory; the ones filed under it are placed by their words again", () => {
  resetAssistMemory();
  const [port] = recordMemoriesFromMessage("cat-4", "Remember that my api port is 8080.");
  setMemoryCategory("cat-4", port.id, "Nexus Forge");

  assert.equal(removeMemoryCategory("cat-4", "nexus forge"), true);
  assert.deepEqual(listMemoryCategories("cat-4"), [...builtInMemoryCategories]);
  const [after] = listFiledMemories("cat-4");
  assert.equal(after.id, port.id);
  assert.equal(after.category, "Technical configuration");
  assert.equal(after.filedByYou, false);

  // The three that come with the app stay, and so does one that was never there.
  assert.equal(removeMemoryCategory("cat-4", "Personal"), false);
  assert.equal(removeMemoryCategory("cat-4", "Never made"), false);
});

test("a fact saved from the Memory screen can be filed as it is saved", () => {
  resetAssistMemory();
  const saved = recordSingleMemory("cat-5", "the whitelist opens on Friday", "Free City RP");
  assert.equal(saved.status, "saved");
  const [entry] = listFiledMemories("cat-5");
  assert.equal(entry.category, "Free City RP");
  assert.equal(entry.filedByYou, true);
  assert.ok(listMemoryCategories("cat-5").includes("Free City RP"));
});

test("categories and the choices made survive a restart", () => {
  resetAssistMemory();
  const [port] = recordMemoriesFromMessage("cat-6", "Remember that my api port is 8080.");
  addMemoryCategory("cat-6", "Ruin Gate Studios");
  setMemoryCategory("cat-6", port.id, "Ruin Gate Studios");

  reloadAssistMemoryFromDisk();

  assert.deepEqual(listMemoryCategories("cat-6"), [...builtInMemoryCategories, "Ruin Gate Studios"]);
  assert.equal(listFiledMemories("cat-6")[0].category, "Ruin Gate Studios");
});

test("a file from before categories loads whole, and its memories are sorted without being rewritten", () => {
  resetAssistMemory();
  // What 0.1.12 wrote: no category on a memory, no list of categories.
  writeProtectedJsonFile(memoryFile, {
    version: 1,
    sessions: [{
      key: "cat-old",
      memories: [
        { id: "m1", title: "Api port", body: "my api port is 8080", kind: "fact", confidence: 0.95, rule: "explicit-remember", createdAt: "2026-11-01T10:00:00.000Z", pinned: true },
        { id: "m2", title: "Meeting", body: "the meeting moved to Thursday", kind: "fact", confidence: 0.95, rule: "explicit-remember", createdAt: "2026-11-02T10:00:00.000Z", pinned: false }
      ]
    }],
    audit: []
  });
  reloadAssistMemoryFromDisk();

  const filed = listFiledMemories("cat-old");
  assert.equal(filed.length, 2);
  assert.deepEqual(filed.map((entry) => [entry.id, entry.category, entry.filedByYou]), [["m1", "Technical configuration", false], ["m2", "", false]]);
  assert.equal(filed[0].pinned, true);
  assert.deepEqual(listMemoryCategories("cat-old"), [...builtInMemoryCategories]);
});

test("a hand-edited file cannot put a list or a number where a category's name goes", () => {
  resetAssistMemory();
  writeProtectedJsonFile(memoryFile, {
    version: 1,
    sessions: [{
      key: "cat-bad",
      memories: [{ id: "m1", title: "Api port", body: "my api port is 8080", kind: "fact", confidence: 0.9, rule: "explicit-remember", createdAt: "2026-11-01T10:00:00.000Z", pinned: false, category: ["x"] }]
    }],
    audit: [],
    categories: [{ key: "cat-bad", names: ["  Nexus   Forge ", 7, "personal", "nexus forge", ""] }, { key: 3, names: ["x"] }, null]
  });
  reloadAssistMemoryFromDisk();

  assert.deepEqual(listMemoryCategories("cat-bad"), [...builtInMemoryCategories, "Nexus Forge"]);
  assert.equal(listFiledMemories("cat-bad")[0].category, "Technical configuration");
});

test("erasing a person's memory takes the names of their categories too", () => {
  resetAssistMemory();
  recordMemoriesFromMessage("cat-7", "Remember that my api port is 8080.");
  addMemoryCategory("cat-7", "Retreats Community");

  eraseSessionMemory("cat-7");
  assert.deepEqual(listMemoryCategories("cat-7"), [...builtInMemoryCategories]);
  reloadAssistMemoryFromDisk();
  assert.deepEqual(listMemoryCategories("cat-7"), [...builtInMemoryCategories]);
});

test("a person's copy of their data holds the categories they made and where they filed each memory", () => {
  resetAssistMemory();
  const [port] = recordMemoriesFromMessage("cat-8", "Remember that my api port is 8080.");
  addMemoryCategory("cat-8", "Nexus Forge");
  addMemoryCategory("cat-8", "Ruin Gate Studios");
  setMemoryCategory("cat-8", port.id, "Nexus Forge");
  addMemoryCategory("cat-9", "Someone else's");

  const copy = buildExport({ key: "cat-8", account: null }, { wholeCopy: false });
  // Their own names, as they wrote them, in the order they made them; not the built-in three, and not another person's.
  assert.deepEqual(copy.memoryCategories, ["Nexus Forge", "Ruin Gate Studios"]);
  assert.equal(copy.memories.find((entry) => entry.id === port.id)?.category, "Nexus Forge");
});

// --- the routes -------------------------------------------------------------------------------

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

const json = (body: unknown, method = "POST") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

type Listed = { category: string; filedByYou: boolean; id: string };
type Reply = { categories: string[]; memories: Listed[]; memory: Listed };
/** What a reply carries under `data`. */
const data = async (response: Response): Promise<Reply> => ((await response.json()) as { data: Reply }).data;

test("the memory routes list categories, make one, file a memory, and remove a category", async () => {
  resetAssistMemory();
  const server = await startTestServer();
  try {
    const made = await fetch(`${server.baseUrl}/v1/assist/memory/categories`, json({ sessionId: "cat-route", name: " Free City RP " }));
    assert.equal(made.status, 201);
    assert.deepEqual((await data(made)).categories, [...builtInMemoryCategories, "Free City RP"]);
    assert.equal((await fetch(`${server.baseUrl}/v1/assist/memory/categories`, json({ sessionId: "cat-route", name: "free city rp" }))).status, 200);
    assert.equal((await fetch(`${server.baseUrl}/v1/assist/memory/categories`, json({ sessionId: "cat-route", name: "  " }))).status, 400);
    assert.equal((await fetch(`${server.baseUrl}/v1/assist/memory/categories`, json({ name: "No session" }))).status, 400);

    // Saved from the Memory screen's form with a category chosen.
    const saved = await fetch(`${server.baseUrl}/v1/assist/memory`, json({ sessionId: "cat-route", text: "the whitelist opens on Friday", category: "Free City RP" }));
    assert.equal(saved.status, 201);
    const plain = await fetch(`${server.baseUrl}/v1/assist/memory`, json({ sessionId: "cat-route", text: "my api port is 8080" }));
    assert.equal(plain.status, 201);
    const portId = (await data(plain)).memory.id;

    let listed = await data(await fetch(`${server.baseUrl}/v1/assist/memory?sessionId=cat-route`));
    assert.deepEqual(listed.categories, [...builtInMemoryCategories, "Free City RP"]);
    assert.deepEqual(listed.memories.map((entry) => [entry.category, entry.filedByYou]).sort(),
      [["Free City RP", true], ["Technical configuration", false]]);

    // File the other one by hand, then take it out again.
    const filed = await fetch(`${server.baseUrl}/v1/assist/memory/${portId}`, json({ sessionId: "cat-route", category: "Business" }, "PATCH"));
    assert.equal(filed.status, 200);
    assert.equal((await data(filed)).memory.category, "Business");
    const out = await fetch(`${server.baseUrl}/v1/assist/memory/${portId}`, json({ sessionId: "cat-route", category: null }, "PATCH"));
    assert.equal((await data(out)).memory.category, "");

    // Another person's key cannot file it.
    assert.equal((await fetch(`${server.baseUrl}/v1/assist/memory/${portId}`, json({ sessionId: "someone-else", category: "Business" }, "PATCH"))).status, 404);

    const removed = await fetch(`${server.baseUrl}/v1/assist/memory/categories/${encodeURIComponent("Free City RP")}?sessionId=cat-route`, { method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.deepEqual((await data(removed)).categories, [...builtInMemoryCategories]);
    assert.equal((await fetch(`${server.baseUrl}/v1/assist/memory/categories/Personal?sessionId=cat-route`, { method: "DELETE" })).status, 404);

    // Both memories are still there.
    listed = await data(await fetch(`${server.baseUrl}/v1/assist/memory?sessionId=cat-route`));
    assert.equal(listed.memories.length, 2);
  } finally {
    await server.close();
  }
});
