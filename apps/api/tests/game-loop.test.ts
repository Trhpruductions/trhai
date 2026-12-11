import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// The game project tool through the real agent loop and the real workspace: offered for a request to make a game and
// withheld from everything else, run when the model asks, files really on disk, and its own line forced into the answer.
// The model is scripted; the loop, the registry, the gating, the folder safety and the files are real.

const workspace = mkdtempSync(path.join(tmpdir(), "ascend-game-loop-"));
process.env.ASCEND_WORKSPACE = workspace;

const { availableTools } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);

async function run(question: string, replies: ScriptedReply[]) {
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return { result: await runAgent(config, question, { memories: [], knowledge: [], now: () => new Date(2026, 11, 10, 12, 0) } as never), engine };
  } finally {
    engine.server.close();
  }
}

test("offered for a request to make a game, withheld from everything else", async () => {
  const asked = await run("help me make a game in Godot", [{ message: { content: "Sure." } }]);
  assert.ok(names(asked.engine.chats[0]?.tools ?? []).includes("game_project"));
  const other = await run("list three facts about the moon", [{ message: { content: "It has no air." } }]);
  assert.equal(names(other.engine.chats[0]?.tools ?? []).includes("game_project"), false);
  assert.equal(names(availableTools(true, { gameDev: false })).includes("game_project"), false);
  assert.equal(names(availableTools(false, { writes: false, gameDev: true })).includes("game_project"), false);
  assert.equal(permissionLevelOf("game_project"), 2);
});

test("a game started and its design written are really on disk, and the answer carries the tool's lines", async () => {
  const { result } = await run("help me make a game called Moon Miner in Godot", [
    { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "start", name: "Moon Miner", engine: "godot", pitch: "Mine the moon and outrun the tax collector." } } }] } },
    { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "scaffold" } } }] } },
    { message: { content: "All set up!" } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed.map((used) => used.name), ["game_project", "game_project"]);
  const folder = path.join(workspace, "games", "moon-miner");
  assert.ok(existsSync(path.join(folder, "aethqorin-game.json")));
  assert.ok(existsSync(path.join(folder, "project.godot")));
  assert.match(readFileSync(path.join(folder, "project.godot"), "utf8"), /config\/name="Moon Miner"/);
  assert.match(result.text, /Started the game "Moon Miner"/);
  assert.match(result.text, /Checked: project\.godot is a Godot 4 project file/);
});

test("a plain ask for a design document gets the file, not only words", async () => {
  const { result } = await run("write me a game design document for Moon Miner", [
    { message: { content: "Here is the document: ..." } },
    { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "design", folder: "games/moon-miner" } } }] } },
    { message: { content: "Written." } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(result.toolsUsed.some((used) => used.name === "game_project"));
  assert.ok(existsSync(path.join(workspace, "games", "moon-miner", "GAME_DESIGN.md")));
});

test("without machine access a folder outside the workspace is refused, and nothing is written there", async () => {
  // The product's default is access on, where a game may live anywhere (as write_file may); the switch is what is tested here.
  disarmCommands();
  try {
    const { result } = await run("help me make a game", [
      { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "start", name: "Escape", folder: "../game-escape-check" } } }] } },
      { message: { content: "Done." } }
    ]);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(existsSync(path.join(workspace, "..", "game-escape-check")), false);
    assert.equal(existsSync(path.resolve("..", "game-escape-check")), false);
    assert.match(result.text, /outside my workspace/i);
    assert.match(result.text, /Nothing was made/);
  } finally {
    armCommands();
  }
});

test("a design document the person wrote survives a request to write one", async () => {
  const folder = path.join(workspace, "games", "own-doc");
  const { result } = await run("start a game project called Own Doc", [
    { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "start", name: "Own Doc" } } }] } },
    { message: { content: "Started." } }
  ]);
  assert.equal(result.ok, true);
  writeFileSync(path.join(folder, "GAME_DESIGN.md"), "# Mine\n");
  const again = await run("write the game design document for Own Doc", [
    { message: { content: "", tool_calls: [{ function: { name: "game_project", arguments: { action: "design", folder: "games/own-doc" } } }] } },
    { message: { content: "Written." } }
  ]);
  assert.equal(again.result.ok, true);
  assert.equal(readFileSync(path.join(folder, "GAME_DESIGN.md"), "utf8"), "# Mine\n");
  assert.ok(existsSync(path.join(folder, "GAME_DESIGN.generated.md")));
});
