import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { fakeEngine } from "./helpers/fakeEngine.js";

// The assistant's memory tools narrowed to one category (memoryByCategory.ts): what the Memory
// screen shows under a category is what search_memory and list_memories read when given it. Every
// store the route touches is pointed at a temporary directory before server.js loads.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-memory-category-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");
const { memoriesInCategory, resolveMemoryCategory } = await import("../src/services/memoryByCategory.js");
const { runTool } = await import("../src/services/agentTools.js");
type ToolContext = import("../src/services/agentTools.js").ToolContext;

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

const at = "2026-12-09T00:00:00.000Z";
const categories = ["Personal", "Business", "Technical configuration", "Free City RP", "Ruin Gate Studios"];
const filed = [
  { id: "a", title: "Shop", body: "The shop script must use ox_inventory.", pinned: true, createdAt: at, category: "Free City RP" },
  { id: "b", title: "Jobs", body: "Mechanics get paid every 15 minutes.", pinned: false, createdAt: at, category: "Free City RP" },
  { id: "c", title: "Dog", body: "My dog is called Rex.", pinned: false, createdAt: at, category: "Personal" },
  { id: "d", title: "Site", body: "The studio site runs on port 4000.", pinned: false, createdAt: at, category: "Ruin Gate Studios" }
];

test("a category is found by its name in any case, or by its letters and digits, and a near miss is not guessed", () => {
  assert.equal(resolveMemoryCategory("free city rp", categories), "Free City RP");
  assert.equal(resolveMemoryCategory("  Free-City RP ", categories), "Free City RP");
  assert.equal(resolveMemoryCategory("freecityrp", categories), "Free City RP");
  assert.equal(resolveMemoryCategory("technical configuration", categories), "Technical configuration");
  assert.equal(resolveMemoryCategory("Free City", categories), null, "a part of a name is not the name");
  assert.equal(resolveMemoryCategory("Ruin Gate", categories), null);
  assert.equal(resolveMemoryCategory("!!!", categories), null);
  assert.equal(resolveMemoryCategory("", categories), null);
});

test("the memories under a category are those filed there, in the order given, and an unknown name lists the categories", () => {
  const found = memoriesInCategory("free city rp", filed, categories);
  assert.equal(found.kind, "found");
  if (found.kind !== "found") return;
  assert.equal(found.category, "Free City RP");
  assert.deepEqual(found.memories.map((memory) => memory.id), ["a", "b"]);
  assert.ok(!("category" in found.memories[0]!), "only what a memory tool reads is passed on");

  const empty = memoriesInCategory("Business", filed, categories);
  assert.equal(empty.kind, "found");
  if (empty.kind === "found") assert.deepEqual(empty.memories, []);

  assert.deepEqual(memoriesInCategory("Nexus Forge", filed, categories), { kind: "unknown", categories });
});

function contextWith(lookup: ToolContext["memoriesInCategory"]): ToolContext {
  return {
    memories: filed.map(({ category: _category, ...memory }) => memory),
    knowledge: [],
    memoriesInCategory: lookup
  };
}
const withCategories = contextWith((name) => memoriesInCategory(name, filed, categories));

test("list_memories with a category lists only what is filed there, and says how many", async () => {
  const result = await runTool({ name: "list_memories", arguments: { category: "Free City RP" } }, withCategories);
  assert.equal(result.ok, true);
  assert.match(result.content, /^Filed under Free City RP \(2\):/);
  assert.match(result.content, /ox_inventory/);
  assert.match(result.content, /Mechanics/);
  assert.doesNotMatch(result.content, /Rex|port 4000/);

  const nothing = await runTool({ name: "list_memories", arguments: { category: "business" } }, withCategories);
  assert.deepEqual(nothing, { ok: false, content: "Nothing is filed under Business yet." });
});

test("list_memories without a category still lists everything, as before", async () => {
  for (const args of [{}, { category: "" }, { category: "   " }, { category: 7 }]) {
    const result = await runTool({ name: "list_memories", arguments: args }, withCategories);
    assert.equal(result.ok, true);
    assert.match(result.content, /Rex/);
    assert.match(result.content, /ox_inventory/);
  }
});

test("a category that is not one of the person's is refused with the names there are", async () => {
  for (const name of ["list_memories", "search_memory"]) {
    const result = await runTool({ name, arguments: { query: "shop", category: "Nexus Forge" } }, withCategories);
    assert.equal(result.ok, false, name);
    assert.equal(result.content, `There is no memory category called "Nexus Forge". The categories are: ${categories.join(", ")}.`);
  }
});

test("search_memory with a category finds a memory filed there that does not say the category's name", async () => {
  const result = await runTool({ name: "search_memory", arguments: { query: "how often are mechanics paid", category: "free city rp" } }, withCategories);
  assert.equal(result.ok, true);
  assert.match(result.content, /every 15 minutes/);
  assert.doesNotMatch(result.content, /Rex|port 4000/);

  // Something true elsewhere is not found under the category.
  const elsewhere = await runTool({ name: "search_memory", arguments: { query: "dog", category: "Free City RP" } }, withCategories);
  assert.deepEqual(elsewhere, { ok: false, content: `Nothing in the user's saved memory under Free City RP matches "dog".` });

  // And without a category, the search is over everything, as before.
  const everywhere = await runTool({ name: "search_memory", arguments: { query: "dog" } }, withCategories);
  assert.equal(everywhere.ok, true);
  assert.match(everywhere.content, /Rex/);
});

test("where categories cannot be read, a tool asked for one says so rather than reading everything", async () => {
  const result = await runTool({ name: "list_memories", arguments: { category: "Personal" } }, contextWith(undefined));
  assert.deepEqual(result, { ok: false, content: `Memory categories cannot be read here, so nothing was looked up under "Personal".` });
});

test("list_memories shows at most 100 from a category and says how many more there are", async () => {
  const many = Array.from({ length: 130 }, (_, index) => ({ id: `m${index}`, title: "Note", body: `Free City note ${index}.`, pinned: false, createdAt: at, category: "Free City RP" }));
  const context = contextWith((name) => memoriesInCategory(name, many, categories));
  const result = await runTool({ name: "list_memories", arguments: { category: "Free City RP" } }, context);
  assert.equal(result.ok, true);
  const lines = result.content.split("\n");
  assert.equal(lines[0], "Filed under Free City RP (130):");
  assert.equal(lines.filter((line) => line.startsWith("- ")).length, 100);
  assert.match(lines.at(-1)!, /and 30 more under Free City RP/);
});

// End to end: the categories and memories are made through the routes the Memory screen uses, and a
// model scripted to call list_memories with a category is sent only what is filed there.
test("through the app: list_memories with a category reads what the Memory screen files under it", async () => {
  const model = await fakeEngine({
    reply: [
      { message: { tool_calls: [{ function: { name: "list_memories", arguments: { category: "free city rp" } } }] } },
      { message: { content: "Under Free City RP you told me the shop script must use ox_inventory." } }
    ]
  });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = model.baseUrl;
  const app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = async (route: string, body: Record<string, unknown>) => {
    const response = await fetch(`${base}${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as { data?: Record<string, unknown> } };
  };
  try {
    const sessionId = "memory-category-route";
    assert.equal((await post("/v1/assist/memory/categories", { sessionId, name: "Free City RP" })).status, 201);
    assert.equal((await post("/v1/assist/memory", { sessionId, text: "The shop script must use ox_inventory", category: "Free City RP" })).status, 201);
    assert.equal((await post("/v1/assist/memory", { sessionId, text: "My dog is called Rex" })).status, 201);

    const reply = await post("/v1/assist", { sessionId, mode: "general", message: "List what you have saved in my memory under my free city rp category." });
    assert.equal(reply.status, 200);

    const toolTurns = model.chats.flatMap((chat) => chat.messages ?? []).filter((message) => message.role === "tool");
    const listed = toolTurns.map((message) => String(message.content)).find((content) => content.includes("Filed under"));
    assert.ok(listed, `list_memories ran with the category: ${JSON.stringify(toolTurns)}`);
    // The model is sent it under the untrusted-content line every tool result carries.
    assert.match(listed, /^Filed under Free City RP \(1\):$/m);
    assert.match(listed, /ox_inventory/);
    assert.doesNotMatch(listed, /Rex/);
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL;
    else process.env.TRHAI_ENGINE_URL = previous;
    await new Promise<void>((resolve) => app.close(() => resolve()));
    model.server.close();
  }
});
