import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";
import {
  keptMeasurements, median, modelUsage, modelUsageSummaries, recordModelCall, recordModelDecline, recordModelLoad, recordModelToolCall,
  reloadModelUsageFromDisk, resetModelUsage
} from "../src/services/modelUsage.js";
import { loadEngineModel } from "../src/services/modelEngine.js";
import { resetMetrics, toPrometheus } from "../src/services/metrics.js";
import { readProtectedJsonFile, writeProtectedJsonFile } from "../src/services/protectedJson.js";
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

// Loads (TASKS P2-3). With one model on the card at a time, every change of model is a load, and a slow
// load is time taken from the reply that waited for it.

test("a load is counted with how long it took, a failed one apart, and both reach the metrics", () => {
  resetMetrics();
  recordModelLoad("qwen3-8b", { ok: true, ms: 4200 });
  recordModelLoad("qwen3-8b", { ok: true, ms: 3800 });
  recordModelLoad("qwen3-8b", { ok: true, ms: 9000 });
  recordModelLoad("qwen3-8b", { ok: false });
  const usage = modelUsage("qwen3-8b");
  assert.equal(usage.loads, 3);
  assert.equal(usage.loadsFailed, 1);
  assert.deepEqual(usage.loadMs, [4200, 3800, 9000]);
  assert.equal(usage.lastUsedAt, null, "a load is not an answer");

  const [summary] = modelUsageSummaries();
  assert.equal(summary.loads, 3);
  assert.equal(summary.loadsFailed, 1);
  assert.equal(summary.medianLoadMs, 4200);

  const text = toPrometheus();
  assert.match(text, /^trhai_model_loads_total\{model="qwen3-8b",outcome="ok"\} 3$/m);
  assert.match(text, /^trhai_model_loads_total\{model="qwen3-8b",outcome="failed"\} 1$/m);
  assert.match(text, /^trhai_model_load_ms_count\{model="qwen3-8b"\} 3$/m);
});

test("a record written before loads were counted is read as it was, with no loads", () => {
  recordModelCall("older", { outcome: "ok", firstWordMs: 700 });
  const file = dataFile("model-usage.json");
  const saved = readProtectedJsonFile(file) as { models: Array<{ name: string; usage: Record<string, unknown> }> };
  for (const entry of saved.models) {
    delete entry.usage.loads;
    delete entry.usage.loadsFailed;
    delete entry.usage.loadMs;
  }
  writeProtectedJsonFile(file, saved);
  reloadModelUsageFromDisk();
  const usage = modelUsage("older");
  assert.equal(usage.ok, 1, "the counts it had are kept, not thrown away as a damaged file");
  assert.deepEqual(usage.firstWordMs, [700]);
  assert.equal(usage.loads, 0);
  assert.deepEqual(usage.loadMs, []);
  recordModelLoad("older", { ok: true, ms: 1500 });
  assert.equal(modelUsage("older").loads, 1);
});

/** A stand-in engine with one model, as a fetch: what /models says of it now, and how a request to load it is answered. */
function oneModel(id: string, listed: () => Record<string, unknown>, onLoad: () => Response = () => new Response('{"success":true}')) {
  return (async (url: string) => {
    if (url.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id, architecture: { input_modalities: ["text"] }, ...listed() }] }));
    return onLoad();
  }) as unknown as typeof fetch;
}
const loadedWith = (window: number) => ({ status: { value: "loaded" }, meta: { n_ctx: window, size: 1 } });

test("the engine loading a model for a request is one load; a model already loaded is none", async () => {
  let phase = "unloaded";
  let looks = 0;
  const loading = oneModel("qwen3-8b", () => {
    if (phase === "loading" && ++looks >= 2) phase = "loaded";
    return phase === "loaded" ? loadedWith(9216) : { status: { value: phase } };
  }, () => { phase = "loading"; return new Response('{"success":true}'); });

  assert.equal((await loadEngineModel("http://engine", "qwen3-8b", { fetchImpl: loading })).ok, true);
  let usage = modelUsage("qwen3-8b");
  assert.equal(usage.loads, 1);
  assert.equal(usage.loadMs.length, 1, "and timed");
  assert.ok(usage.loadMs[0] >= 200, `two looks a quarter second apart, measured as ${usage.loadMs[0]} ms`);

  // Asked again while it is still loaded: nothing to load, nothing counted.
  assert.equal((await loadEngineModel("http://engine", "qwen3-8b", { fetchImpl: loading })).ok, true);
  usage = modelUsage("qwen3-8b");
  assert.equal(usage.loads, 1);
  assert.equal(usage.loadsFailed, 0);
});

test("a load another request had begun is not counted twice, and one that fails is counted as failed", async () => {
  // The engine answers 400 "already running": someone else asked first, and counts it.
  let looks = 0;
  const begun = oneModel("qwen3-8b", () => (++looks >= 2 ? loadedWith(9216) : { status: { value: "unloaded" } }),
    () => new Response(JSON.stringify({ error: { code: 400, message: "model is already running" } }), { status: 400 }));
  assert.equal((await loadEngineModel("http://engine", "qwen3-8b", { fetchImpl: begun })).ok, true);
  assert.equal(modelUsage("qwen3-8b").loads, 0);

  let phase = "unloaded";
  const broken = oneModel("broken", () => {
    if (phase === "loading") { phase = "failed"; return { status: { value: "loading" } }; }
    return phase === "failed" ? { status: { value: "unloaded", failed: true, exit_code: 1 } } : { status: { value: "unloaded" } };
  }, () => { phase = "loading"; return new Response('{"success":true}'); });
  assert.equal((await loadEngineModel("http://engine", "broken", { fetchImpl: broken })).ok, false);
  assert.equal(modelUsage("broken").loads, 0);
  assert.equal(modelUsage("broken").loadsFailed, 1);

  const refused = oneModel("qwen3-4b", () => ({ status: { value: "unloaded" } }),
    () => new Response(JSON.stringify({ error: { code: 500, message: "something else went wrong" } }), { status: 500 }));
  assert.equal((await loadEngineModel("http://engine", "qwen3-4b", { fetchImpl: refused })).ok, false);
  assert.equal(modelUsage("qwen3-4b").loadsFailed, 1);
});

test("a load asked for by a call that was then stopped is counted by the call that sees it finish", async () => {
  // Seen live on 2026-12-06: the warm-up asked for the model as the question was typed, the question stopped
  // the warm-up, the engine finished the load regardless - and nobody counted it.
  let phase = "unloaded";
  let readyAt = 0;
  const engine = oneModel("qwen3-8b", () => {
    if (phase === "loading" && Date.now() >= readyAt) phase = "loaded";
    return phase === "loaded" ? loadedWith(9216) : { status: { value: phase } };
  }, () => { phase = "loading"; readyAt = Date.now() + 600; return new Response('{"success":true}'); });

  const warmUp = new AbortController();
  const asked = loadEngineModel("http://engine-a", "qwen3-8b", { fetchImpl: engine, signal: warmUp.signal, forWarmUp: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  warmUp.abort();
  assert.deepEqual(await asked, { ok: false, reason: "Stopped before the model was loaded." });
  assert.equal(modelUsage("qwen3-8b").loads, 0, "not loaded yet, so not counted yet");

  // The question that stopped it: it did not ask for the load, it only waits for it.
  assert.equal((await loadEngineModel("http://engine-a", "qwen3-8b", { fetchImpl: engine })).ok, true);
  const usage = modelUsage("qwen3-8b");
  assert.equal(usage.loads, 1);
  assert.equal(usage.loadMs.length, 1);
  assert.ok(usage.loadMs[0] >= 500, `timed from when the engine took it, measured as ${usage.loadMs[0]} ms`);

  // And only once.
  assert.equal((await loadEngineModel("http://engine-a", "qwen3-8b", { fetchImpl: engine })).ok, true);
  assert.equal(modelUsage("qwen3-8b").loads, 1);
});

test("a load nobody watched finish is counted, with no time made up for it", async () => {
  let phase = "unloaded";
  const engine = oneModel("qwen3-4b", () => (phase === "loaded" ? loadedWith(9216) : { status: { value: phase } }),
    () => { phase = "loading"; return new Response('{"success":true}'); });

  const warmUp = new AbortController();
  const asked = loadEngineModel("http://engine-b", "qwen3-4b", { fetchImpl: engine, signal: warmUp.signal, forWarmUp: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  warmUp.abort();
  await asked;
  // It finishes while nobody is looking; minutes later someone asks.
  phase = "loaded";
  assert.equal((await loadEngineModel("http://engine-b", "qwen3-4b", { fetchImpl: engine })).ok, true);
  const usage = modelUsage("qwen3-4b");
  assert.equal(usage.loads, 1);
  assert.deepEqual(usage.loadMs, [], "when it ended is not known, so no time is recorded");
});
