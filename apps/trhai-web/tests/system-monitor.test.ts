import test from "node:test";
import assert from "node:assert/strict";
import { idleWords, reachWords, visibleAddresses, windowWords, modelRecordWords, shortDuration, type ModelRecord } from "../src/lib/systemMonitor.js";

// The System and Network workspaces' wording.

test("a loaded model says the window it was given", () => {
  // The engine fits each model's window to the graphics card, so it is the
  // figure that differs from one model to the next: measured on an 8 GB card.
  assert.equal(windowWords({ name: "qwen3-8b", sizeBytes: 5_200_000_000, windowTokens: 9216 }), "9,216-token window");
  assert.equal(windowWords({ name: "qwen2.5-coder-7b", sizeBytes: 4_700_000_000, windowTokens: 31232 }), "31,232-token window");
  assert.equal(windowWords({ name: "a", sizeBytes: 100, windowTokens: null }), null, "not said until the engine says it");
  assert.equal(windowWords({ name: "a", sizeBytes: 100, windowTokens: 0 }), null);
});

test("when a model will be let go reads as how long it may sit idle, or that it is kept", () => {
  assert.equal(idleWords(300), "let go after 5 idle minutes");
  assert.equal(idleWords(60), "let go after 60 idle seconds");
  assert.equal(idleWords(90), "let go after 2 idle minutes");
  assert.equal(idleWords(120), "let go after 2 idle minutes");
  assert.equal(idleWords(0), "kept loaded");
  assert.equal(idleWords(null), "kept loaded");
});

test("who can reach the service follows from what it is bound to", () => {
  const thisPc = [{ address: "127.0.0.1", family: "IPv4" }, { address: "::1", family: "IPv6" }];
  assert.deepEqual(reachWords({ port: 4000, addresses: thisPc, fromNetwork: false, keyRequired: false }),
    { text: "Listening on 127.0.0.1 and ::1, port 4000: only this PC can reach it.", fromNetwork: false });
  assert.deepEqual(reachWords({ port: 4000, addresses: [thisPc[0]], fromNetwork: false, keyRequired: false }),
    { text: "Listening on 127.0.0.1, port 4000: only this PC can reach it.", fromNetwork: false });
  const every = [{ address: "::", family: "IPv6" }];
  assert.deepEqual(reachWords({ port: 4000, addresses: every, fromNetwork: true, keyRequired: true }), {
    text: "Listening on every address, port 4000: other devices on your network can reach it, unless a firewall blocks the port, and only with the access key.",
    fromNetwork: true
  });
  assert.deepEqual(reachWords({ port: 4000, addresses: every, fromNetwork: true, keyRequired: false }),
    { text: "Listening on every address, port 4000: other devices on your network can reach it, unless a firewall blocks the port.", fromNetwork: true });
  assert.equal(reachWords(null).fromNetwork, null);
});

test("loopback and link-local addresses, of both kinds, are left out unless asked for", () => {
  const list = [
    { address: "127.0.0.1", family: "IPv4", internal: true },
    { address: "fe80::1", family: "IPv6", internal: false },
    { address: "169.254.83.107", family: "IPv4", internal: false },
    { address: "192.168.1.20", family: "IPv4", internal: false }
  ];
  assert.deepEqual(visibleAddresses(list, false).map((entry) => entry.address), ["192.168.1.20"]);
  assert.equal(visibleAddresses(list, true).length, 4);
});

const record = (over: Partial<ModelRecord>): ModelRecord => ({
  name: "qwen3-8b", calls: 0, answeredShare: null, cutOff: 0, noReply: 0, failed: 0, stopped: 0, declined: 0, toolCalls: 0,
  toolCallsOkShare: null, medianFirstWordMs: null, medianCharsPerSecond: null, lastUsedAt: null, lastOutcome: null, ...over
});

test("a model's record reads as how often it answered, then only what was measured", () => {
  const good = modelRecordWords(record({
    calls: 21, stopped: 1, answeredShare: 19 / 20, noReply: 1, cutOff: 0, failed: 0, declined: 2, toolCalls: 10, toolCallsOkShare: 0.8,
    medianFirstWordMs: 1240, medianCharsPerSecond: 90
  }));
  assert.equal(good.headline, "Answered 95% of 20 requests");
  assert.equal(good.tone, "ok");
  assert.deepEqual(good.facts, [
    "First word in 1.2 s (typical)", "Writes about 15 words a second", "10 tool calls, 80% with a result", "Declined 2 tasks", "1 with no reply in time"
  ]);
  assert.equal(modelRecordWords(record({ calls: 4, answeredShare: 0.5, cutOff: 1, failed: 1 })).tone, "danger");
  assert.deepEqual(modelRecordWords(record({ calls: 4, answeredShare: 0.5, cutOff: 1, failed: 1 })).facts, ["1 reply cut off at the limit, 1 refused by the engine"]);
  assert.equal(modelRecordWords(record({ calls: 10, answeredShare: 0.7 })).tone, "warn");
  // Nothing measured: no facts, and no number made up.
  const stoppedOnly = modelRecordWords(record({ calls: 1, stopped: 1 }));
  assert.equal(stoppedOnly.headline, "Asked 1 time, stopped each time");
  assert.deepEqual(stoppedOnly.facts, []);
  assert.equal(stoppedOnly.tone, "");
  assert.equal(modelRecordWords(record({ calls: 1, answeredShare: 1, medianCharsPerSecond: 2 })).facts[0], "Writes about 1 word a second", "never \"1 words\"");
});

test("a model's loads read as how many and how long, and a model only loaded has no answers to report", () => {
  const loaded = modelRecordWords(record({ calls: 12, answeredShare: 1, medianFirstWordMs: 900, loads: 5, loadsFailed: 0, medianLoadMs: 4200, toolCalls: 2, toolCallsOkShare: 1 }));
  assert.deepEqual(loaded.facts, ["First word in 900 ms (typical)", "Loaded 5 times, typically in 4.2 s", "2 tool calls, 100% with a result"]);
  assert.deepEqual(modelRecordWords(record({ calls: 3, answeredShare: 1, loads: 1, medianLoadMs: null })).facts, ["Loaded 1 time"], "no time measured: none shown");
  assert.deepEqual(modelRecordWords(record({ calls: 3, answeredShare: 1, loads: 0, loadsFailed: 0, medianLoadMs: null })).facts, [], "never loaded here: nothing said");
  assert.deepEqual(modelRecordWords(record({ calls: 2, answeredShare: 0.5, failed: 1, loads: 1, medianLoadMs: 30000, loadsFailed: 2 })).facts,
    ["Loaded 1 time, typically in 30 s", "1 refused by the engine, 2 loads failed"]);
  // Loaded by a warm-up and not asked anything yet.
  const onlyLoaded = modelRecordWords(record({ calls: 0, loads: 1, medianLoadMs: 5100 }));
  assert.equal(onlyLoaded.headline, "Not asked yet");
  assert.equal(onlyLoaded.tone, "");
  assert.deepEqual(onlyLoaded.facts, ["Loaded 1 time, typically in 5.1 s"]);
  // A record from an API that does not count loads: read as before.
  assert.deepEqual(modelRecordWords(record({ calls: 1, answeredShare: 1 })).facts, []);
});

test("durations read short", () => {
  assert.equal(shortDuration(850), "850 ms");
  assert.equal(shortDuration(1240), "1.2 s");
  assert.equal(shortDuration(81_000), "81 s");
});
