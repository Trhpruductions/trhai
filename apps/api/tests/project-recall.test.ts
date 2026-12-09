import test from "node:test";
import assert from "node:assert/strict";
import {
  maxRecalledLength,
  maxRecalledMemories,
  noteRecall,
  projectInPlay,
  recallForProject,
  recallNote,
  takeRecall,
  type RecallableMemory
} from "../src/services/projectRecall.js";
import { runAgent } from "../src/services/agentLoop.js";
import type { LocalModelConfig } from "../src/services/localModel.js";
import type { ToolContext } from "../src/services/agentTools.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

// What is known about the project in hand goes to the model with the question (projectRecall.ts).
// Before this, "add a shop to Free City RP" reached the model with nothing it had been told about
// Free City RP unless it thought to call search_memory first.

const own = ["Free City RP", "Nexus Forge", "Free City"];

let clock = Date.parse("2026-12-01T00:00:00Z");
function memory(body: string, extra: Partial<RecallableMemory> = {}): RecallableMemory {
  clock += 60_000;
  return { id: `m-${clock}`, title: body.slice(0, 30), body, pinned: false, createdAt: new Date(clock).toISOString(), ...extra };
}

test("the project is a category of the person's own that the request names, the longest one", () => {
  assert.equal(projectInPlay("add a shop to Free City RP", own, null), "Free City RP");
  assert.equal(projectInPlay("what's new in nexus forge?", own, null), "Nexus Forge");
  // "Free City" alone is its own category too.
  assert.equal(projectInPlay("the free city map", own, null), "Free City");
});

test("the built-in categories are never a project", () => {
  assert.equal(projectInPlay("my personal business", ["Personal", "Business", "Technical configuration"], null), null);
  assert.equal(projectInPlay("anything", [], "Personal"), null);
});

test("without a project named, the workspace project the conversation is in", () => {
  // Under the category of the same name, spelt as the person spelt it.
  assert.equal(projectInPlay("fix the router", own, "free-city-rp"), "Free City RP");
  // By its folder name when no category matches.
  assert.equal(projectInPlay("fix the router", own, "calculator"), "calculator");
  // Nothing at all.
  assert.equal(projectInPlay("fix the router", own, null), null);
  // A project named in the request wins over the one being worked in.
  assert.equal(projectInPlay("copy this to Nexus Forge", own, "calculator"), "Nexus Forge");
});

test("whole words only: a category is not found inside another word", () => {
  assert.equal(projectInPlay("the forge is hot", ["Forge"], null), "Forge");
  assert.equal(projectInPlay("the forgery case", ["Forge"], null), null);
});

test("the memories recalled are the ones filed under the project and the ones that name it", () => {
  const filed = memory("Uses QBCore and ox_inventory", { category: "Free City RP" });
  const named = memory("Free City RP's database is MariaDB on port 3306");
  const placedByWords = memory("The Free City RP server restarts at 5 AM", { rule: "fact" });
  const other = memory("Nexus Forge ships on Fridays", { category: "Nexus Forge" });
  const takenOut = memory("Something about free city rp", { category: "" });
  const recall = recallForProject("add a shop to Free City RP", null, [filed, named, placedByWords, other, takenOut], own);
  assert.ok(recall);
  assert.equal(recall.project, "Free City RP");
  const ids = recall.memories.map((entry) => entry.id);
  assert.ok(ids.includes(filed.id), "filed under it");
  assert.ok(ids.includes(named.id), "names it");
  assert.ok(ids.includes(placedByWords.id), "placed there by its own words");
  // Taken out of every category, it still names the project, so it is still about it.
  assert.ok(ids.includes(takenOut.id));
  assert.ok(!ids.includes(other.id), "another project's memory is not recalled");
});

test("pinned first, then the newest, the archive last; never more than the cap", () => {
  const memories: RecallableMemory[] = [];
  const archivedNewest = memory("Free City RP note from the archive", { archived: true });
  for (let index = 0; index < maxRecalledMemories + 3; index += 1) memories.push(memory(`Free City RP fact ${index}`));
  const pinnedOld = { ...memory("Free City RP: never wipe the players table"), pinned: true, createdAt: "2026-01-01T00:00:00Z" };
  memories.push(pinnedOld, archivedNewest);
  const recall = recallForProject("Free City RP", null, memories, own);
  assert.ok(recall);
  assert.equal(recall.memories.length, maxRecalledMemories);
  assert.equal(recall.memories[0].id, pinnedOld.id, "pinned first even when oldest");
  assert.equal(recall.memories[1].body, `Free City RP fact ${maxRecalledMemories + 2}`, "then the newest");
  assert.ok(!recall.memories.some((entry) => entry.id === archivedNewest.id), "the archive comes after every live one");
});

test("the archive is still recalled when nothing live is about the project", () => {
  const archived = memory("Nexus Forge uses Unity 6", { archived: true });
  const recall = recallForProject("Nexus Forge", null, [archived], own);
  assert.deepEqual(recall?.memories.map((entry) => entry.id), [archived.id]);
});

test("a folder name is matched by the same name written as words", () => {
  const spoken = memory("the weather site uses the NWS radar");
  const recall = recallForProject("fix the radar", "weather-site", [spoken], []);
  assert.equal(recall?.project, "weather-site");
  assert.deepEqual(recall?.memories.map((entry) => entry.id), [spoken.id]);
});

test("nothing is recalled without a project, or when nothing is known about it", () => {
  assert.equal(recallForProject("what's the weather?", null, [memory("Free City RP uses QBCore")], own), null);
  assert.equal(recallForProject("add a shop to Nexus Forge", null, [memory("Free City RP uses QBCore")], own), null);
});

test("a long memory is cut short, and the note says where it came from", () => {
  const long = memory(`Free City RP ${"detail ".repeat(100)}`);
  const recall = recallForProject("Free City RP", null, [long], own);
  assert.ok(recall);
  assert.ok(recall.memories[0].body.length <= maxRecalledLength);
  assert.ok(recall.memories[0].body.endsWith("…"));
  const note = recallNote(recall);
  assert.match(note, /^What you already know about Free City RP, from what the person has told you before/);
  assert.match(note, /\n- Free City RP detail/);
});

test("the recall is handed to the reply once", () => {
  noteRecall("session-a", { project: "Nexus Forge", memories: [{ id: "1", title: "t", body: "b" }, { id: "2", title: "t", body: "b" }] });
  assert.deepEqual(takeRecall("session-a"), { project: "Nexus Forge", count: 2 });
  assert.equal(takeRecall("session-a"), null);
});

const configFor = (baseUrl: string): LocalModelConfig =>
  ({ baseUrl, model: "llama3.2", modelFromEnv: true, timeoutMs: 4000 });

test("the model is given what is known about the project with the question, and the reply says so", async () => {
  const engine = await fakeEngine({ reply: [{ message: { content: "Free City RP's database is on port 3306." } }] });
  const asked: Array<{ request: string; workingIn: string | null }> = [];
  const context: ToolContext = {
    memories: [],
    knowledge: [],
    sessionId: "recall-session",
    recallProject: (request, workingIn) => {
      asked.push({ request, workingIn });
      return recallForProject(request, workingIn, [memory("Free City RP's database is MariaDB on port 3306")], own);
    }
  };
  try {
    takeRecall("recall-session");
    const result = await runAgent(configFor(engine.baseUrl), "Which port is the Free City RP database on?", context);
    assert.equal(result.ok, true);
    const sent = engine.chats[0]?.messages ?? [];
    const question = sent.filter((message) => message.role === "user").at(-1);
    assert.match(String(question?.content), /What you already know about Free City RP/);
    assert.match(String(question?.content), /MariaDB on port 3306/);
    // Not in the system message, whose front the engine reuses from one request to the next.
    assert.doesNotMatch(String(sent[0]?.content), /What you already know about/);
    assert.equal(asked[0]?.request, "Which port is the Free City RP database on?");
    assert.deepEqual(takeRecall("recall-session"), { project: "Free City RP", count: 1 });
  } finally {
    engine.server.close();
  }
});

test("nothing is added when nothing is known", async () => {
  const engine = await fakeEngine({ reply: [{ message: { content: "Hello." } }] });
  const context: ToolContext = {
    memories: [],
    knowledge: [],
    sessionId: "recall-none",
    recallProject: (request, workingIn) => recallForProject(request, workingIn, [], own)
  };
  try {
    await runAgent(configFor(engine.baseUrl), "Say hello about Free City RP", context);
    const sent = engine.chats[0]?.messages ?? [];
    assert.doesNotMatch(JSON.stringify(sent), /What you already know about/);
    assert.equal(takeRecall("recall-none"), null);
  } finally {
    engine.server.close();
  }
});
