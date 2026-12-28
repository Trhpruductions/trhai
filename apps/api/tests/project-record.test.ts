import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// The project record (projectRecord.ts, projectRecordTools.ts, projectRecordRecall.ts): kept in the project's own folder,
// changed only by what the person says, given back with a request about that project. Real files in a temp workspace;
// the model is scripted, the loop, registry, gating and folder safety are real.

const workspace = mkdtempSync(path.join(tmpdir(), "ascend-project-record-"));
process.env.ASCEND_WORKSPACE = workspace;

const { runProjectTool } = await import("../src/services/projectRecordTools.js");
const { readProjectRecord, projectRecordFile, recallLines, emptyProject, addItem, maxItems } = await import("../src/services/projectRecord.js");
const { projectRecordNote, projectsWithRecords } = await import("../src/services/projectRecordRecall.js");
const { wantsProjectNotes, wantsTodo } = await import("../src/services/actionIntent.js");
const { availableTools } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

const day = new Date("2026-12-10T12:00:00Z");
const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);

function project(name: string): string {
  const folder = path.join(workspace, name);
  mkdirSync(folder, { recursive: true });
  return folder;
}
const folders = (current: string | null = null) => ({
  resolve: (p: string) => (p.includes("..") ? { ok: false as const, reason: "That path is outside my workspace." } : { ok: true as const, path: path.join(workspace, p) }),
  current: () => current,
  withRecords: () => projectsWithRecords()
});
const tool = (args: Record<string, unknown>, current: string | null = null) => runProjectTool("project_notes", args, folders(current), day);

test("a record is started by the first thing written, in the project's own folder", () => {
  const folder = project("shop-app");
  assert.match(tool({ action: "show", project: "shop-app" }).content, /no record yet/);
  const set = tool({ action: "set", project: "shop-app", purpose: "A small online shop for plants.", stack: "Node, Express, SQLite", title: "Plant Shop" });
  assert.equal(set.ok, true);
  assert.match(set.content, /Started the record/);
  assert.ok(existsSync(path.join(folder, projectRecordFile)));
  const loaded = readProjectRecord(folder);
  assert.ok(loaded.ok && loaded.record.name === "Plant Shop" && loaded.record.stack === "Node, Express, SQLite");
});

test("lines are added, numbered across the whole record, and never repeated", () => {
  project("shop-app");
  const a = tool({ action: "add", project: "shop-app", list: "open", text: "Add a checkout page" });
  const b = tool({ action: "add", project: "shop-app", list: "issue", text: "Prices round wrongly above 999" });
  assert.match(a.content, /as 1:/);
  assert.match(b.content, /as 2:/);
  const again = tool({ action: "add", project: "shop-app", list: "open", text: "add a checkout PAGE" });
  assert.equal(again.ok, false);
  assert.match(again.content, /already in/);
  assert.equal(tool({ action: "add", project: "shop-app", list: "nonsense", text: "x" }).ok, false);
  assert.equal(tool({ action: "add", project: "shop-app", text: "   " }).ok, false);
});

test("finishing moves a line to done; an issue fixed says Fixed; an unclear word asks", () => {
  project("shop-app");
  tool({ action: "add", project: "shop-app", text: "Write the about page" });
  tool({ action: "add", project: "shop-app", text: "Write the contact page" });
  const unclear = tool({ action: "finish", project: "shop-app", item: "Write the" });
  assert.equal(unclear.ok, false);
  assert.match(unclear.content, /could mean any of these/);
  const fixed = tool({ action: "finish", project: "shop-app", item: "rounding", list: "issues", note: "used integer cents" });
  assert.equal(fixed.ok, false, "nothing called rounding: the issue text is 'Prices round wrongly'");
  const real = tool({ action: "finish", project: "shop-app", item: "round wrongly", note: "used integer cents" });
  assert.equal(real.ok, true);
  assert.match(real.content, /Moved to done: 2\. Fixed: Prices round wrongly above 999 \(used integer cents\)/);
  const done = tool({ action: "finish", project: "shop-app", item: "1" });
  assert.equal(done.ok, true);
  const loaded = readProjectRecord(path.join(workspace, "shop-app"));
  assert.ok(loaded.ok && loaded.record.done.length === 2 && loaded.record.open.length === 2 && loaded.record.issues.length === 0);
});

test("dropping takes a line off without marking it done", () => {
  project("shop-app");
  const dropped = tool({ action: "drop", project: "shop-app", item: "contact page" });
  assert.equal(dropped.ok, true);
  assert.match(dropped.content, /not marked done/);
  const loaded = readProjectRecord(path.join(workspace, "shop-app"));
  assert.ok(loaded.ok && !loaded.record.done.some((item) => /contact/.test(item.text)) && !loaded.record.open.some((item) => /contact/.test(item.text)));
});

test("decisions are kept with the date, and show gives the whole record", () => {
  project("shop-app");
  assert.equal(tool({ action: "decide", project: "shop-app" }).ok, false);
  assert.match(tool({ action: "decide", project: "shop-app", decision: "Use cents everywhere, no floats." }).content, /Recorded the decision/);
  const shown = tool({ action: "show", project: "shop-app" }).content;
  assert.match(shown, /^Plant Shop \(Node, Express, SQLite\)/);
  assert.match(shown, /What it is: A small online shop for plants\./);
  assert.match(shown, /Still to do \(\d\):/);
  assert.match(shown, /2026-12-10: Use cents everywhere/);
});

test("with no project named it is the one in hand, then the only one with a record, then a question", () => {
  assert.match(tool({ action: "show" }, "shop-app").content, /^Plant Shop/);
  assert.match(tool({ action: "show" }).content, /^Plant Shop/, "the only one with a record");
  project("blog");
  tool({ action: "set", project: "blog", purpose: "My blog." });
  const asked = tool({ action: "show" });
  assert.equal(asked.ok, false);
  assert.match(asked.content, /Those with a record: .*shop-app/);
});

test("a folder that is not there, or outside the workspace, makes no record", () => {
  assert.match(tool({ action: "set", project: "ghost", purpose: "x" }).content, /no project folder called ghost/);
  assert.equal(existsSync(path.join(workspace, "ghost")), false);
  assert.match(tool({ action: "set", project: "../elsewhere", purpose: "x" }).content, /outside my workspace/);
});

test("a record that cannot be read is left alone and said so", () => {
  const folder = project("broken");
  writeFileSync(path.join(folder, projectRecordFile), "{ nope");
  const result = tool({ action: "add", project: "broken", text: "x" });
  assert.equal(result.ok, false);
  assert.match(result.content, /could not be read/);
  assert.equal(readFileSync(path.join(folder, projectRecordFile), "utf8"), "{ nope");
});

test("a list holds a bounded number of lines", () => {
  const record = emptyProject("Full", day.toISOString());
  for (let i = 0; i < maxItems; i += 1) assert.ok(!("refused" in addItem(record, "open", `line ${i}`, day.toISOString())));
  const over = addItem(record, "open", "one too many", day.toISOString());
  assert.ok("refused" in over && /is full/.test(over.refused));
});

test("the recall is short, says where it comes from, and is empty for an empty record", () => {
  const record = emptyProject("Empty", day.toISOString());
  assert.equal(recallLines(record), "");
  const loaded = readProjectRecord(path.join(workspace, "shop-app"));
  assert.ok(loaded.ok);
  if (!loaded.ok) return;
  const lines = recallLines(loaded.record);
  assert.match(lines, /aethqorin-project\.json/);
  assert.match(lines, /purpose: A small online shop/);
  assert.match(lines, /decisions: Use cents everywhere/);
  assert.ok(lines.length < 1800);
});

test("a request about a project in hand, or naming one, brings its record; others bring nothing", () => {
  assert.match(projectRecordNote("what's left on this?", "shop-app", false) ?? "", /Plant Shop/);
  assert.match(projectRecordNote("tell me about shop app", null, false) ?? "", /Plant Shop/);
  assert.equal(projectRecordNote("tell me a joke", null, false), null);
  assert.equal(projectRecordNote("fix the router", "no-record-here", false), null);
});

test("a game in progress is recalled for a request about making a game", async () => {
  const { runGameTool } = await import("../src/services/gameDevTools.js");
  const game = runGameTool("game_project", { action: "start", game: "Moon Miner", engine: "godot" }, {
    resolve: (f: string) => ({ ok: true as const, path: path.join(workspace, f) }), existing: () => []
  }, day);
  assert.equal(game.ok, true);
  const note = projectRecordNote("where am I in my game?", null, true) ?? "";
  assert.match(note, /A game in progress: "Moon Miner" \(godot\)/);
  assert.match(note, /phase concept, 0 of 21 steps done\. Next step: pitch/);
  assert.equal(projectRecordNote("tell me a joke", null, false), null);
});

test("the overview for the screen holds every project record and game, newest first, and only what is on disk", async () => {
  const { projectsOverview } = await import("../src/services/projectRecordRecall.js");
  const overview = projectsOverview();
  const names = overview.projects.map((card) => card.folder);
  assert.ok(names.includes("shop-app") && names.includes("blog"));
  assert.equal(names.includes("broken"), false, "a record that cannot be read is not drawn");
  const shop = overview.projects.find((card) => card.folder === "shop-app");
  assert.ok(shop && shop.name === "Plant Shop");
  assert.ok(shop && shop.decisions.some((decision) => /cents/.test(decision.text)));
  const game = overview.games.find((card) => card.folder === "games/moon-miner");
  assert.ok(game);
  if (!game) return;
  assert.equal(game.phase, "concept");
  assert.equal(game.stepsTotal, 21);
  assert.equal(game.phases.length, 7);
  assert.equal(game.next?.id, "pitch");
  assert.deepEqual(overview.projects.map((card) => card.updated), [...overview.projects.map((card) => card.updated)].sort().reverse());
});

test("requests about where a project stands are caught; the person's own lists and questions are not", () => {
  for (const yes of [
    "what's left on the shop app?", "where are we with the website", "log a decision: we use cents", "we decided to drop the blog", "show the known issues",
    "add 'checkout page' to the project's to-do", "update the project notes", "what's still to do on my game", "I decided to use SQLite for the bot"
  ]) assert.equal(wantsProjectNotes(yes), true, yes);
  for (const no of [
    "add buy milk to my to-do list", "what's left on my grocery list", "what is a decision log?", "tell me a joke", "explain known issues in React",
    "where am I with my errands", "remind me to call the bank", "we decided to go to the beach", "I chose the blue one"
  ]) assert.equal(wantsProjectNotes(no), false, no);
  assert.equal(wantsTodo("what's left on the shop app?"), false);
});

async function run(question: string, replies: ScriptedReply[]) {
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return { result: await runAgent(config, question, { memories: [], knowledge: [], now: () => new Date(2026, 11, 10, 12, 0) } as never), engine };
  } finally {
    engine.server.close();
  }
}

test("through the loop: offered for the request, the record's lines are in the prompt, and the change is on disk", async () => {
  assert.equal(permissionLevelOf("project_notes"), 2);
  assert.equal(names(availableTools(true, { projectNotes: false })).includes("project_notes"), false);
  const { result, engine } = await run("add 'order emails' to the shop-app project's to-do list", [
    { message: { content: "", tool_calls: [{ function: { name: "project_notes", arguments: { action: "add", project: "shop-app", text: "Send order emails" } } }] } },
    { message: { content: "Added." } }
  ]);
  assert.ok(names(engine.chats[0]?.tools ?? []).includes("project_notes"));
  const prompt = JSON.stringify(engine.chats[0]?.messages ?? []);
  assert.match(prompt, /About the project \\"Plant Shop\\"/, "the record came with the request, because it names the project");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.text, /Added to still to do as \d+: Send order emails/);
  const loaded = readProjectRecord(path.join(workspace, "shop-app"));
  assert.ok(loaded.ok && loaded.record.open.some((item) => item.text === "Send order emails"));
});

test("not offered for ordinary requests; a path outside the workspace is refused without machine access", async () => {
  const other = await run("list three facts about the moon", [{ message: { content: "It has no air." } }]);
  assert.equal(names(other.engine.chats[0]?.tools ?? []).includes("project_notes"), false);
  disarmCommands();
  try {
    const { result } = await run("what's left on the shop app?", [
      { message: { content: "", tool_calls: [{ function: { name: "project_notes", arguments: { action: "add", project: "../outside-check", text: "x" } } }] } },
      { message: { content: "Done." } }
    ]);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.match(result.text, /outside my workspace/i);
    assert.equal(existsSync(path.resolve("..", "outside-check")), false);
  } finally {
    armCommands();
  }
});

test("a note that names its project first belongs in that project's record", () => {
  for (const yes of [
    "For the project demo-app, note that we still need to add tests.",
    "for the demo-app project: record that the login page is broken",
    "note for the project demo-app: add tests"
  ]) assert.equal(wantsProjectNotes(yes), true, yes);
  for (const no of [
    "note that I like tea", "remember my project manager is Sam", "remember that in my project meeting we had cake",
    "for the weekend, note that the shop shuts early"
  ]) assert.equal(wantsProjectNotes(no), false, no);
});
