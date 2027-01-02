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

// On 2027-01-02, on the real model, a directive worded as orders got "I could not complete that" when
// it was too long to read, and "Which file do you mean?" when it was read: neither kept it.
for (const [name, reply] of [
  ["too long to read", () => ({ status: 400, body: { error: { code: 400, message: "request exceeds the available context size", type: "exceed_context_size_error" } } })],
  ["read and not acted on", () => ({ message: { content: "Sure. I will get started on that." } })]
] as const) {
  test(`a brief worded as orders and ${name} is saved`, async () => {
    const { fakeEngine } = await import("./helpers/fakeEngine.js");
    const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
    const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply: reply as never });
    const previous = process.env.TRHAI_ENGINE_URL;
    process.env.TRHAI_ENGINE_URL = engine.baseUrl;
    try {
      const section = "1. THE FILE VIEWER\nReview everything about the file viewer. Every control must do something real.\nTest the file viewer at small and large window sizes. Keep what already works and do not replace a working part to make it look new.\n\n";
      const brief = `MASTER DIRECTIVE\n\nFinish the whole application properly. Read all of this before you start, work in order, and do not stop early.\n\n${section.repeat(40)}`;
      const result = await runAssistantOrchestrator({ userMessage: brief, sessionId: `orders-${name}`, history: [], memoryContext: [], mode: "general" } as never);
      const saved = /saved as (briefs\/brief-[\d-]+\.md)/.exec(result.assistantMessage);
      assert.ok(saved, result.assistantMessage);
      assert.equal(readFileSync(path.join(root, saved[1]), "utf8").trim(), brief.trim());
      assert.doesNotMatch(result.assistantMessage, /Which (?:file|folder)/);
    } finally {
      if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
      await engine.close();
    }
  });
}

// The step a saved brief is answered with has to work: on 2027-01-02 the model said it would read the
// file and did not.
test("\"summarize briefs/...\" reads the file in the workspace", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  mkdirSync(path.join(root, "briefs"), { recursive: true });
  writeFileSync(path.join(root, "briefs/brief-arena.md"), "The arena needs a pause menu and a round timer.");
  const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply: () => ({ message: { content: "- A pause menu and a round timer." } }) });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const result = await runAssistantOrchestrator({ userMessage: "summarize briefs/brief-arena.md", sessionId: "summarize-brief", history: [], memoryContext: [], mode: "general", generateText: async (prompt: string) => { assert.match(prompt, /round timer/); return { ok: true, text: "- A pause menu and a round timer." }; } } as never);
    assert.match(result.assistantMessage, /pause menu and a round timer/, result.assistantMessage);
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});

test("a brief whose answer runs past the length limit is saved too", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  const engine = await fakeEngine({
    models: ["qwen3-vl-4b-abliterated"],
    reply: () => ({ message: { content: "1. Project connection" }, done_reason: "length" })
  });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const brief = `# My game\n\n${"Build the arena and keep the combat responsive. ".repeat(200)}`;
    const result = await runAssistantOrchestrator({ userMessage: brief, sessionId: "brief-long-reply", history: [], memoryContext: [], mode: "assist" } as never);
    const saved = /saved as (briefs\/brief-[\d-]+\.md)/.exec(result.assistantMessage);
    assert.ok(saved, result.assistantMessage);
    assert.equal(readFileSync(path.join(root, saved[1]), "utf8").trim(), brief.trim());
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});

test("asked for a script, a model that only pastes code still leaves the file written", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  const engine = await fakeEngine({
    models: ["qwen2.5-coder-7b-abliterated"],
    reply: () => ({ message: { content: "```python\nimport os\n```" } })
  });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const result = await runAssistantOrchestrator({
      userMessage: "write me a python script that renames all the png files in a folder with a number in front",
      sessionId: "script", history: [], memoryContext: [], mode: "assist",
      // The service wires this to the coding model; here it hands back the file.
      authorApp: async () => ({ ok: true, text: "=== FILE: rename.py\nimport os\nfor n, name in enumerate(sorted(os.listdir('.'))):\n    if name.endswith('.png'):\n        os.rename(name, f'{n}_{name}')\n" })
    } as never);
    assert.doesNotMatch(result.assistantMessage, /What should the app do/);
    assert.deepEqual(result.toolsUsed?.map((tool) => tool.name), ["build_app"], result.assistantMessage);
    assert.match(result.assistantMessage, /^Wrote 1 files to [\w-]+\/ in the workspace: rename\.py\./);
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});

test("a port a check ran on is not quoted, and a request that names nothing still asks", async () => {
  const { verifiedDetail } = await import("../src/services/agentTools.js");
  const { saysWhatToMake } = await import("../src/services/makeRequests.js");
  assert.equal(verifiedDetail("Server running on port 4473"), "its own checks passed");
  assert.equal(verifiedDetail("Server running at http://localhost:4653/"), "its own checks passed");
  assert.equal(verifiedDetail("25/25 checks passed"), "25/25 checks passed");
  assert.equal(saysWhatToMake("make me an app"), false);
  assert.equal(saysWhatToMake("make me a snake game"), true);
});

test("a change to the code that only reached the notes is said to be not made", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  put("pause-game/package.json");
  put("pause-game/src/game.js");
  put("pause-game/DEVELOPMENT_STATE.md");
  const note = JSON.stringify({ name: "edit_file", arguments: { path: "pause-game/DEVELOPMENT_STATE.md", append: "- [ ] Pause" } });
  const boast = { message: { content: "This code now includes a pause function." } };
  const engine = await fakeEngine({ models: ["qwen2.5-coder-7b"], reply: [{ message: { content: note } }, boast, boast, boast] });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const result = await runAssistantOrchestrator({
      userMessage: "In my workspace, open pause-game and read DEVELOPMENT_STATE.md and the code. Add a pause: pressing Escape freezes the fight.", sessionId: "pause", history: [], memoryContext: [], mode: "assist"
    } as never);
    assert.match(result.assistantMessage, /code in pause-game is NOT changed/);
    assert.doesNotMatch(result.assistantMessage, /now includes a pause/);
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});

test("a code change is reported from the lines written, not from what the model says about them", async () => {
  const { editReport, editFrom } = await import("../src/services/editReport.js");
  const edit = editFrom("edit_file", {
    path: "catfight-game/src/game.js",
    old_text: "function updateGame(game, dt) {",
    new_text: "function updateGame(game, dt) {\n  if (game.state === 'paused') return;"
  })!;
  const report = editReport("catfight-game", [edit], "Add a pause on Escape. Add a test for it, run the tests.");
  assert.match(report, /1 line added/);
  assert.match(report, /game\.state === 'paused'/);
  assert.match(report, /No test was added/);
  assert.match(report, /not confirmed/);
  assert.equal(editFrom("edit_file", { path: "catfight-game/DEVELOPMENT_STATE.md", append: "- [ ] Pause" }), null);
});

test("new code is not put where it can never run", async () => {
  const { addedAfterReturn } = await import("../src/services/editReport.js");
  const before = "function handle(key) {\n  let handled = false;\n  return handled;\n}\n";
  const after = "function handle(key) {\n  let handled = false;\n  return handled;\n\n  // Pause\n  if (key === 'Escape') {\n    pause();\n  }\n}\n";
  assert.equal(addedAfterReturn("src/game.js", before, after), "return handled;");
  assert.equal(addedAfterReturn("src/game.js", before, before.replace("  return", "  pause();\n  return")), null);
  assert.equal(addedAfterReturn("src/game.js", before, before + "function pause() {}\n"), null);
  assert.equal(addedAfterReturn("src/a.js", "if (x)\n  return;\nnext();\n", "if (x)\n  return;\nnext();\nmore();\n"), null);
});

test("saying it built an app when nothing ran is caught", async () => {
  const { claimsWorkNothingDid } = await import("../src/services/workRequests.js");
  assert.equal(claimsWorkNothingDid('I built a simple app called "Trim Scratch" in the workspace.', 0), true);
  assert.equal(claimsWorkNothingDid("I've written a poem about your project.", 0), false);
  assert.equal(claimsWorkNothingDid("I built a simple app for you.", 1), false);
});

test("when the maker is run for a model that only acknowledged, its words are not shown", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  const engine = await fakeEngine({ models: ["qwen2.5-coder-7b-abliterated"], reply: () => ({ message: { content: "Got it - I'll keep that in mind." } }) });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const result = await runAssistantOrchestrator({
      userMessage: "make me a browser extension that hides ads", sessionId: "ack", history: [], memoryContext: [], mode: "assist",
      authorApp: async () => ({ ok: true, text: "=== FILE: manifest.json\n{\"manifest_version\": 3, \"name\": \"Hide\", \"version\": \"1\"}\n" })
    } as never);
    assert.doesNotMatch(result.assistantMessage, /keep that in mind/);
    assert.match(result.assistantMessage, /manifest\.json/);
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
});
