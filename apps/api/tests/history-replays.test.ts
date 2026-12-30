// Requests the owner typed, and what the app did with them, replayed.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { composeReply } from "../src/services/replyComposer.js";
import { workspaceRoot } from "../src/services/workspace.js";

const root = workspaceRoot();
const put = (file: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), "x");
};
put("catfight-game/package.json");
put("catfight-game/DEVELOPMENT_STATE.md");
put("CatfightUE/CatfightUE.uproject");
put("CatfightUE/Source/Game.cpp");
put("CatfightUE/Intermediate/built.obj");

const reply = (message: string) => composeReply({ message, memories: [], history: [], mode: "assist" } as never);

test("asked to start on a project that is here, the answer says what is in it and claims no work", () => {
  const answer = reply("can you start working on my game catfight now");
  assert.equal(answer.strategy, "project-start");
  assert.match(answer.text, /Nothing is changed yet/);
  assert.match(answer.text, /CatfightUE \(an Unreal Engine project\): .*Source\//);
  assert.match(answer.text, /catfight-game \(a JavaScript project\): .*DEVELOPMENT_STATE\.md/);
  assert.match(answer.text, /open catfight-game and add/);
  assert.doesNotMatch(answer.text, /Intermediate/);
});

test("a named change, a project that is not here, or an app to start is left to the rest of the app", () => {
  for (const message of [
    "work on my catfight game and add a pause screen",
    "start working on my spaceship game",
    "start my calculator app",
    "can you work on the project"
  ]) assert.notEqual(reply(message).strategy, "project-start", message);
});

test("the run-down asked for as it was typed gets the app's own list, not one the model makes up", () => {
  for (const message of ["give me a full run down of that you can do", "give me a list of everything you can do"]) {
    assert.equal(reply(message).strategy, "capability", message);
  }
  assert.match(reply("give me a full run down of that you can do").text, /Find your files and folders/);
});

test("a brief too long for the model to take in is saved, and there is a way on", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  const engine = await fakeEngine({
    models: ["qwen3-vl-4b-abliterated"],
    reply: () => ({ status: 400, body: { error: { code: 400, message: "request exceeds the available context size", type: "exceed_context_size_error" } } })
  });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const brief = `# My game\n\n${"Build the arena and keep the combat responsive. ".repeat(200)}`;
    const result = await runAssistantOrchestrator({ userMessage: brief, sessionId: "brief", history: [], memoryContext: [], mode: "assist" } as never);
    const saved = /saved as (briefs\/brief-[\d-]+\.md)/.exec(result.assistantMessage);
    assert.ok(saved, result.assistantMessage);
    assert.equal(readFileSync(path.join(root, saved[1]), "utf8").trim(), brief.trim());
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});
