import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// Asking for work is not asking what the app can do, and a reply that ran nothing did nothing
// (workRequests.ts). Live on 0.1.21 with the owner's game.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-work-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_TASK_PERSIST = "off";
const { asksForWork, claimsWorkNothingDid, isNotANewWebApp, nothingWasStarted } = await import("../src/services/workRequests.js");
const { composeReply } = await import("../src/services/replyComposer.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");

test.after(() => rmSync(workspace, { recursive: true, force: true }));

const strategy = (message: string) => composeReply({ message, memories: [], history: [], mode: "assist" } as never).strategy;

test("a request for work that mentions tools or abilities is not answered with the tool list", () => {
  for (const message of [
    "use your tools to build my game",
    "start building my game from scratch and show me what you can do",
    `# CATFIGHT brief\n\n${"Preserve the existing systems. ".repeat(20)}I want two Unreal integration capabilities. Run your tests.`
  ]) assert.notEqual(strategy(message), "capability", message.slice(0, 60));
  for (const message of ["what can you do?", "tell me what you can do", "what are your tools?"]) {
    assert.equal(asksForWork(message), false, message);
    assert.equal(strategy(message), "capability", message);
  }
});

test("an engine game, or my game, is not an app to scaffold", () => {
  assert.equal(isNotANewWebApp("This is an existing Unreal Engine C++ project. Build it out."), true);
  assert.equal(isNotANewWebApp("build my game catfight"), true);
  assert.equal(isNotANewWebApp("build a task tracker where projects have many tasks"), false);
});

test("work promised or a look reported with no tool run is caught, and an offer is not", () => {
  assert.equal(claimsWorkNothingDid("I will start working on your game Catfight now. I've reviewed the current status of the project.", 0), true);
  assert.equal(claimsWorkNothingDid("I'll build the game from scratch, starting with the foundation.", 0), true);
  assert.equal(claimsWorkNothingDid("I've reviewed the project.", 1), false);
  assert.equal(claimsWorkNothingDid("Would you like me to start? I'll build the game if you say so.", 0), false);
  assert.equal(claimsWorkNothingDid("A game loop reads input, updates and draws.", 0), false);
});

async function withEngine(replies: ScriptedReply[], run: () => Promise<void>) {
  const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply: replies });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
}

test("a model that says it is building, having run nothing, is told so and then replaced", async () => {
  const claim = { message: { content: "I'll build the game from scratch, starting with the foundation." } };
  await withEngine([claim, claim, claim], async () => {
    const result = await runAssistantOrchestrator({
      userMessage: "rebuilding the game up from scratch", sessionId: "builder", history: [], memoryContext: [], mode: "assist"
    } as never);
    assert.equal(result.assistantMessage, nothingWasStarted);
  });
});
