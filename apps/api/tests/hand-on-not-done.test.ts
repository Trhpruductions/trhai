import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { fakeEngine, type ChatBody, type FakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";
import { forgetBusyCardForTests, forgetHardwareForTests, knownHardware } from "../src/services/modelRouting.js";
import { notDoneReply } from "../src/services/requiredAction.js";
import type { Hardware } from "../src/services/modelSetup.js";

// Told to do something, a model answers in words and calls no tool (KNOWN_ISSUES #3: the 7B coder, in
// about a third of requests). The loop reminds it once; if it still does not act, the honest reply is
// "that did not get done". The owner asked on 2026-12-03 that AETHQORIN "do anything and everything
// being told", so before saying that, the request is given to the next installed model for the task,
// once - as a decline already is (declines.test.ts).
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-hand-on-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASSIST_TASK_FILE = path.join(dataDir, "tasks.json");
process.env.ASSIST_TASKS_FILE = path.join(dataDir, "todo.json");
process.env.ASSIST_TASK_HISTORY_FILE = path.join(dataDir, "task-history.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");

test.after(() => rmSync(dataDir, { recursive: true, force: true }));

const writer = "qwen3-4b-instruct-2507-abliterated";
const coder = "qwen2.5-coder-7b-abliterated";
const gib = 1024 ** 3;
const eightGbCard: Hardware = { totalMemoryBytes: 32 * gib, cpuCores: 12, gpu: { vendor: "nvidia", name: "Test card", memoryMiB: 8192, driver: "1" } };
const request = "Add buy milk to my to-do list.";

// What the coder said on the card on 2026-11-05 to this very request, with no tool called.
const wordsOnly: ScriptedReply = { message: { content: "Task added." } };
const addsIt: ScriptedReply = { message: { content: "", tool_calls: [{ function: { name: "add_task", arguments: { title: "buy milk" } } }] } };
const saysSo: ScriptedReply = { message: { content: "Added buy milk to your to-do list." } };

const toolResultSent = (body: ChatBody) => (body.messages ?? []).some((message) => message.role === "tool");

/** The first model asked only ever answers in words; any other does the job, unless `othersToo`. */
function engine(installed: string[], othersToo = false): Promise<FakeEngine> {
  let first: string | undefined;
  return fakeEngine({
    models: installed,
    reply: (body) => {
      first ??= body.model;
      if (body.model === first || othersToo) return wordsOnly;
      return toolResultSent(body) ? saysSo : addsIt;
    }
  });
}

async function streamedTurn(stub: FakeEngine, message: string) {
  const saved = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = stub.baseUrl;
  forgetBusyCardForTests();
  forgetHardwareForTests();
  knownHardware(() => eightGbCard);
  const app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  try {
    const response = await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/v1/assist/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "general", message, sessionId: `hand-on-${Date.now()}-${Math.random()}` })
    });
    const events = await response.text();
    const done = /event: done\ndata: (.+)/.exec(events);
    assert.ok(done, `the turn ended with an answer: ${events.slice(-300)}`);
    return { events, done: JSON.parse(done[1]) as { assistantMessage: string; model?: string } };
  } finally {
    if (saved === undefined) delete process.env.TRHAI_ENGINE_URL;
    else process.env.TRHAI_ENGINE_URL = saved;
    forgetHardwareForTests();
    app.closeAllConnections();
    await new Promise<void>((resolve) => app.close(() => resolve()));
  }
}

test("a model that will not act is reminded once, then the next model is given the request, and does it", async () => {
  const stub = await engine([coder, writer]);
  try {
    const { events, done } = await streamedTurn(stub, request);
    const first = stub.chats[0].model;
    const byFirst = stub.chats.filter((chat) => chat.model === first);
    const byNext = stub.chats.filter((chat) => chat.model !== first);
    assert.equal(byFirst.length, 2, "the first model: asked, then reminded - not a third time");
    assert.ok(byNext.length >= 2, "the next model: called the tool, then said so");
    assert.ok(byNext.some((chat) => (chat.messages ?? []).some((message) => message.role === "tool" && /buy milk/i.test(String(message.content)))),
      "add_task ran, and its result went back to the model");
    assert.match(done.assistantMessage, /Added buy milk/);
    assert.notEqual(done.assistantMessage, notDoneReply);
    assert.match(events, /event: reset\n/, "the window is told to clear anything the first model streamed");
  } finally {
    await stub.close();
  }
});

test("with only one model, it is not asked a third time: the reply says plainly it was not done", async () => {
  const stub = await engine([coder]);
  try {
    const { done } = await streamedTurn(stub, request);
    assert.equal(stub.chats.length, 2, "asked, then reminded, and that is all");
    assert.equal(done.assistantMessage, notDoneReply);
  } finally {
    await stub.close();
  }
});

test("given on once and still not done, the turn ends there, saying so, and no third model is asked", async () => {
  const stub = await engine([coder, writer, "llama3.2:latest"], true);
  try {
    const { done } = await streamedTurn(stub, request);
    const models = new Set(stub.chats.map((chat) => chat.model));
    assert.equal(models.size, 2, "two models, not three");
    assert.equal(stub.chats.length, 4, "each asked and reminded once");
    assert.equal(done.assistantMessage, notDoneReply);
    assert.doesNotMatch(done.assistantMessage, /Task added/, "never the claim that it was done");
  } finally {
    await stub.close();
  }
});
