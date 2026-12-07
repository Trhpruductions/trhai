import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Six tools that were named by one test file each, or never run through the
// agent loop: their tests called runTool directly. A tool that works on its own
// can still be withheld from the model, have its result threaded back wrongly,
// or be reported as failed. Each test here offers the tool to a scripted model
// for a request it fits, has the model call it, and checks what came back.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-thin-tools-"));
process.env.ASCEND_WORKSPACE = workspace;

const { runAgent } = await import("../src/services/agentLoop.js");
const { resetMusicVideoJob } = await import("../src/services/musicVideoJob.js");
const { fakeEngine } = await import("./helpers/fakeEngine.js");
type ToolContext = import("../src/services/agentTools.js").ToolContext;
type LocalModelConfig = import("../src/services/localModel.js").LocalModelConfig;
type ScriptedReply = import("./helpers/fakeEngine.js").ScriptedReply;

const at = new Date("2026-08-17T12:00:00Z").toISOString();

const context: ToolContext = {
  memories: [
    { id: "m1", title: "Database", body: "The billing database is Postgres 16.", pinned: false, createdAt: at },
    { id: "m2", title: "Editor", body: "I write code in VS Code.", pinned: false, createdAt: at }
  ],
  knowledge: [],
  documents: [
    { id: "d1", title: "Runbook", body: "Rollback procedure: run scripts/rollback.sh." },
    { id: "d2", title: "Onboarding", body: "New starters get a laptop on day one." }
  ],
  now: () => new Date("2026-08-17T12:00:00Z")
};

const configFor = (baseUrl: string): LocalModelConfig =>
  ({ baseUrl, model: "llama3.2", modelFromEnv: true, timeoutMs: 4000 });

const toolCall = (name: string, args: Record<string, unknown>) => ({
  message: { content: "", tool_calls: [{ function: { name, arguments: args } }] }
});

const answer = (content: string) => ({ message: { content } });

type Chat = { messages: Array<{ role: string; content: string }>; tools?: Array<{ function: { name: string } }> };

/** Runs one request against a scripted model; returns the result, what the model was offered first, and the tool turn it was sent back. */
async function run(request: string, turns: ScriptedReply[], toolContext: ToolContext = context) {
  const engine = await fakeEngine({ reply: turns });
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, toolContext);
    const chats = engine.chats as Chat[];
    const offered = (chats[0]?.tools ?? []).map((tool) => tool.function.name);
    const toolTurn = chats[1]?.messages.find((message) => message.role === "tool")?.content ?? "";
    return { result, offered, toolTurn };
  } finally {
    engine.server.close();
  }
}

test("list_memories through the loop: offered, run, and every saved memory reaches the model", async () => {
  const { result, offered, toolTurn } = await run("What do you remember about me?", [
    toolCall("list_memories", {}),
    answer("You told me the billing database is Postgres 16 and that you write code in VS Code.")
  ]);

  assert.ok(offered.includes("list_memories"), "always offered");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "list_memories", ok: true }]);
  assert.match(toolTurn, /Postgres 16/);
  assert.match(toolTurn, /VS Code/);
});

test("list_memories through the loop: an empty store is reported as empty, not as a failure to answer", async () => {
  const { result, toolTurn } = await run("What do you remember about me?", [
    toolCall("list_memories", {}),
    answer("I don't have anything saved about you yet.")
  ], { ...context, memories: [] });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "list_memories", ok: false }]);
  assert.match(toolTurn, /nothing saved in memory/);
});

test("list_documents through the loop: the model is given every title", async () => {
  const { result, offered, toolTurn } = await run("Which documents are in my knowledge base?", [
    toolCall("list_documents", {}),
    answer("There are two: Runbook and Onboarding.")
  ]);

  assert.ok(offered.includes("list_documents"), "always offered");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "list_documents", ok: true }]);
  assert.match(toolTurn, /Runbook/);
  assert.match(toolTurn, /Onboarding/);
});

test("pin_memory through the loop: the matching memory is pinned, and only that one", async () => {
  const pins: Array<[string, boolean]> = [];
  const { result, offered } = await run("Pin the memory about my billing database", [
    toolCall("pin_memory", { fact: "billing database is Postgres 16" }),
    answer("Pinned: the billing database is Postgres 16.")
  ], { ...context, pinMemory: (id, pinned) => { pins.push([id, pinned]); return true; } });

  assert.ok(offered.includes("pin_memory"), "offered for a request to pin");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "pin_memory", ok: true }]);
  assert.deepEqual(pins, [["m1", true]]);
});

test("pin_memory through the loop: nothing saved matches, so nothing is pinned and the model is told", async () => {
  const pins: string[] = [];
  const { result, toolTurn } = await run("Pin the memory about my shoe size", [
    toolCall("pin_memory", { fact: "my shoe size" }),
    answer("I don't have anything saved about your shoe size, so nothing was pinned.")
  ], { ...context, pinMemory: (id) => { pins.push(id); return true; } });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "pin_memory", ok: false }]);
  assert.deepEqual(pins, []);
  assert.match(toolTurn, /nothing was marked/);
});

test("shift_time through the loop: offered when a clock time is named, and its sum reaches the model", async () => {
  const { result, offered, toolTurn } = await run("The film starts at 3pm and runs 2 hours 30 minutes. When does it end?", [
    toolCall("shift_time", { time: "3pm", hours: 2, minutes: 30 }),
    answer("It ends at 5:30 PM.")
  ]);

  assert.ok(offered.includes("shift_time"), "offered when a clock time is named");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "shift_time", ok: true }]);
  assert.match(toolTurn, /5:30/);
});

test("shift_time is not offered to a request with no clock time in it", async () => {
  const { offered } = await run("Who wrote Pride and Prejudice?", [answer("Jane Austen.")]);
  assert.ok(!offered.includes("shift_time"));
});

test("music_video_status through the loop: with nothing being made, the model is told so", async () => {
  resetMusicVideoJob();
  const { result, offered, toolTurn } = await run("How is my music video coming along?", [
    toolCall("music_video_status", {}),
    answer("No music video is being made right now, and none have been made yet.")
  ]);

  assert.ok(offered.includes("music_video_status"), "offered for a question about a music video");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "music_video_status", ok: true }]);
  assert.match(toolTurn, /No music video is being made/);
  assert.match(toolTurn, /None have been made yet/);
});

test("change_app through the loop: an app that was never built is refused, and the model is told why", async () => {
  const { result, offered, toolTurn } = await run("Change my recipe-box app so the add button is blue", [
    toolCall("change_app", { project: "recipe-box", change: "make the add button blue" }),
    answer("I couldn't change recipe-box: it wasn't built here, so there is nothing to rebuild it from.")
  ]);

  assert.ok(offered.includes("change_app"), "offered for a request to change an app");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed, [{ name: "change_app", ok: false }]);
  assert.match(toolTurn, /recipe-box was not built by build_app/);
});
