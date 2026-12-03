import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";
import {
  keptMeasurements, median, modelUsage, modelUsageSummaries, recordModelCall, recordModelDecline, recordModelToolCall,
  reloadModelUsageFromDisk, resetModelUsage
} from "../src/services/modelUsage.js";
import { runAgent } from "../src/services/agentLoop.js";
import { generate } from "../src/services/localModel.js";
import { dataFile } from "../src/services/dataDirectory.js";

// How each model has done on this PC (KNOWN_ISSUES #8): counted where a request reaches the engine,
// kept across a restart, and read as shares and medians by the screen.

test.beforeEach(() => resetModelUsage());

test("each way a request ends is counted, and a stop is not held against the model", () => {
  const at = new Date("2026-12-03T12:00:00.000Z");
  recordModelCall("qwen3-8b", { outcome: "ok", firstWordMs: 800, writingMs: 4000, characters: 400 }, at);
  recordModelCall("qwen3-8b", { outcome: "ok", firstWordMs: 1200, writingMs: 2000, characters: 300 }, at);
  recordModelCall("qwen3-8b", { outcome: "cut-off" }, at);
  recordModelCall("qwen3-8b", { outcome: "no-reply" }, at);
  recordModelCall("qwen3-8b", { outcome: "failed" }, at);
  recordModelCall("qwen3-8b", { outcome: "stopped" }, at);
  const usage = modelUsage("qwen3-8b");
  assert.deepEqual([usage.calls, usage.ok, usage.cutOff, usage.noReply, usage.failed, usage.stopped], [6, 2, 1, 1, 1, 1]);
  assert.deepEqual(usage.firstWordMs, [800, 1200]);
  assert.deepEqual(usage.charsPerSecond, [100, 150]);
  const [summary] = modelUsageSummaries();
  assert.equal(summary.name, "qwen3-8b");
  assert.equal(summary.answeredShare, 2 / 5, "five that were not stopped, two answered");
  assert.equal(summary.medianFirstWordMs, 1000);
  assert.equal(summary.medianCharsPerSecond, 125);
  assert.equal(summary.lastOutcome, "stopped");
  assert.equal(summary.lastUsedAt, at.toISOString());
});

test("a short reply is no measure of speed, and only the newest measurements are kept", () => {
  recordModelCall("m", { outcome: "ok", firstWordMs: 500, writingMs: 300, characters: 400 });
  recordModelCall("m", { outcome: "ok", writingMs: 5000, characters: 10 });
  assert.deepEqual(modelUsage("m").charsPerSecond, [], "under a second, or a handful of characters");
  for (let index = 0; index < keptMeasurements + 10; index += 1) recordModelCall("m", { outcome: "ok", firstWordMs: index });
  const kept = modelUsage("m").firstWordMs;
  assert.equal(kept.length, keptMeasurements);
  assert.equal(kept.at(-1), keptMeasurements + 9, "the newest");
  // A reply that did not come is no measure of how long one takes.
  recordModelCall("n", { outcome: "no-reply", firstWordMs: 90_000 });
  assert.deepEqual(modelUsage("n").firstWordMs, []);
});

test("tool calls and declines are counted per model, and nothing is shown before a model is asked", () => {
  assert.deepEqual(modelUsageSummaries(), []);
  recordModelToolCall("coder", true);
  recordModelToolCall("coder", true);
  recordModelToolCall("coder", false);
  recordModelDecline("coder");
  const [summary] = modelUsageSummaries();
  assert.equal(summary.toolCalls, 3);
  assert.equal(summary.toolCallsOkShare, 2 / 3);
  assert.equal(summary.declined, 1);
  assert.equal(summary.answeredShare, null, "no request counted yet");
  assert.equal(summary.medianFirstWordMs, null);
});

test("the record outlives a restart, and a damaged file starts it again rather than failing", () => {
  recordModelCall("kept", { outcome: "ok", firstWordMs: 700 });
  reloadModelUsageFromDisk();
  assert.equal(modelUsage("kept").ok, 1);
  assert.deepEqual(modelUsage("kept").firstWordMs, [700]);
  const file = dataFile("model-usage.json");
  assert.ok(existsSync(file));
  writeFileSync(file, "{ not json");
  reloadModelUsageFromDisk();
  assert.deepEqual(modelUsageSummaries(), []);
  recordModelCall("kept", { outcome: "ok" });
  assert.equal(modelUsage("kept").calls, 1);
});

test("the middle of the measurements", () => {
  assert.equal(median([]), null);
  assert.equal(median([3]), 3);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

// ---------------------------------------------------------------- where it is counted

async function ask(reply: ScriptedReply | ScriptedReply[] | ((body: unknown, index: number) => ScriptedReply | { status: number; body: unknown }), streamed: boolean, question = "what is two and two?") {
  const engine = await fakeEngine({ models: ["qwen3-8b"], reply: reply as never });
  const config = { baseUrl: engine.baseUrl, model: "qwen3-8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return await runAgent(config, question, { memories: [], knowledge: [] }, undefined, undefined, streamed ? () => {} : undefined);
  } finally {
    engine.server.close();
  }
}

test("a streamed reply through the loop is counted as answered, with its first word timed", async () => {
  await ask({ message: { content: "Two and two make four. ".repeat(10) } }, true);
  const usage = modelUsage("qwen3-8b");
  assert.equal(usage.calls, 1);
  assert.equal(usage.ok, 1);
  assert.equal(usage.firstWordMs.length, 1, "streamed, so its first word was timed");
  assert.equal(usage.lastOutcome, "ok");
});

test("an engine that refuses, and a reply cut off at the limit, are counted as such", async () => {
  await ask(() => ({ status: 500, body: { error: { message: "cudaMalloc failed: out of memory" } } }), false);
  assert.equal(modelUsage("qwen3-8b").failed, 1);
  await ask({ message: { content: "Two and" }, done_reason: "length" }, false);
  assert.equal(modelUsage("qwen3-8b").cutOff, 1);
  assert.equal(modelUsage("qwen3-8b").firstWordMs.length, 0, "unstreamed: no first word to time");
});

test("a tool call the loop makes is counted against the model that made it", async () => {
  await ask([
    { message: { content: "", tool_calls: [{ function: { name: "calculate", arguments: { expression: "2 + 2" } } }] } },
    { message: { content: "Four." } }
  ], false, "what is 1234 * 5678?");
  const usage = modelUsage("qwen3-8b");
  assert.equal(usage.toolCalls, 1);
  assert.equal(usage.toolCallsOk, 1);
  assert.equal(usage.ok, 2, "both rounds answered");
});

test("a one-off request outside the loop (a summary, app authoring) is counted too", async () => {
  const engine = await fakeEngine({ models: ["qwen3-8b"], reply: { message: { content: "A summary." } } });
  try {
    const result = await generate({ baseUrl: engine.baseUrl, model: "qwen3-8b", modelFromEnv: true, timeoutMs: 5000 }, { rawPrompt: "Summarise this." } as never);
    assert.equal(result.ok, true);
  } finally {
    engine.server.close();
  }
  assert.equal(modelUsage("qwen3-8b").ok, 1);
});
