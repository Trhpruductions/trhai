import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { modelsBody, streamEvent, streamEvents } from "./helpers/fakeEngine.js";
import {
  cardRecentlyBusy, firstWordAllowanceMs, forgetBusyCardForTests, forgetHardwareForTests, knownHardware, modelOrderFor, noteBusyCard,
  busyCardMemoryMs
} from "../src/services/modelRouting.js";
import type { Hardware } from "../src/services/modelSetup.js";

// A graphics card someone else is using.
//
// On the owner's PC on 2026-12-02, with OBS open, qwen2.5-coder 7B took about seven minutes to read
// a prompt it reads in under a second. The request ran out its whole three minutes, the PC crawled,
// and the reply said only "the local model did not manage to carry it out". Now a model on a card
// that has not written a word long after it should have is given up on early, one small model gets
// the turn, the next few requests go to a small model first, and a turn that still cannot be done
// says the card is busy and what to do about it.
//
// The stand-in engine opens a reply for the big model and never writes a word of it - what that
// looked like from outside - and answers at once for the small one.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-busy-card-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASSIST_TASK_FILE = path.join(dataDir, "tasks.json");
process.env.ASSIST_TASK_HISTORY_FILE = path.join(dataDir, "task-history.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");

const big = "qwen2.5-coder-7b-abliterated";
const small = "qwen3-4b-instruct-2507-abliterated";
const gib = 1024 ** 3;
/** The owner's PC: an 8 GB card, room for a 7B model when nothing else wants it. */
const eightGbCard: Hardware = { totalMemoryBytes: 32 * gib, cpuCores: 12, gpu: { vendor: "nvidia", name: "Test card", memoryMiB: 8192, driver: "1" } };

test.beforeEach(() => {
  forgetBusyCardForTests();
  forgetHardwareForTests();
  knownHardware(() => eightGbCard);
});

test.after(() => {
  forgetBusyCardForTests();
  forgetHardwareForTests();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Code work, so the coder - the big model - is asked first. */
const request = { mode: "general", message: "Write a short checklist, eight items, for reviewing a pull request." };
const answer = "1. Read the description.\n2. Run the tests.\n";

type ChatRequest = { model?: string; stream?: boolean };

/**
 * A stand-in engine with `installed`; the big model opens its reply and writes nothing. Like the
 * real one's router, a dropped connection does not end the big model's work - only unloading it
 * does (KNOWN_ISSUES #41) - and while it is at work no other model can be loaded.
 */
function busyCardEngine(installed: string[]) {
  const chats: ChatRequest[] = [];
  const unloaded: string[] = [];
  let working: { end: () => void } | null = null;
  return new Promise<{ server: Server; baseUrl: string; chats: ChatRequest[]; unloaded: string[]; stillWorking: () => boolean }>((resolve) => {
    const server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk) => chunks.push(chunk as Buffer));
      incoming.on("end", () => {
        if (incoming.url === "/models") {
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify(modelsBody(installed)));
          return;
        }
        if (incoming.url === "/models/unload") {
          const { model } = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { model: string };
          unloaded.push(model);
          if (model === big) { working?.end(); working = null; }
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ success: true }));
          return;
        }
        if (incoming.url === "/models/load") {
          // One model at a time, and not while one is at work: what the router answers.
          response.writeHead(working ? 503 : 200, { "Content-Type": "application/json" });
          response.end(JSON.stringify(working ? { error: { message: "Try again later" } } : { success: true }));
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ChatRequest;
        chats.push(body);
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        if (body.model === big) {
          // The stream is open; the model is still reading the prompt, and never gets past it -
          // whether or not anyone is still listening.
          response.write(streamEvent(big, { role: "assistant", content: null }));
          working = { end: () => response.destroy() };
          return;
        }
        for (const event of streamEvents(body.model ?? "", { message: { role: "assistant", content: answer } })) response.write(event);
        response.end();
      });
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, chats, unloaded, stillWorking: () => working !== null });
    });
  });
}

async function withApi(engine: { baseUrl: string }, use: (base: string) => Promise<void>) {
  const env: Record<string, string> = { TRHAI_ENGINE_URL: engine.baseUrl, TRHAI_FIRST_WORD_MS: "400", TRHAI_MODEL_TIMEOUT_MS: "20000" };
  const saved = new Map<string, string | undefined>();
  for (const [name, value] of Object.entries(env)) {
    saved.set(name, process.env[name]);
    process.env[name] = value;
  }
  const app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  try {
    await use(`http://127.0.0.1:${(app.address() as AddressInfo).port}`);
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    app.closeAllConnections();
    await new Promise<void>((resolve) => app.close(() => resolve()));
  }
}

/** One streamed turn, to its end; the done event's reply. */
async function turn(base: string, sessionId: string): Promise<{ assistantMessage: string; strategy: string; model?: string }> {
  const response = await fetch(`${base}/v1/assist/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...request, sessionId })
  });
  assert.equal(response.status, 200);
  const events = await response.text();
  const done = /event: done\ndata: (.+)/.exec(events);
  assert.ok(done, `the turn ended with an answer event: ${events.slice(-400)}`);
  return JSON.parse(done[1]) as { assistantMessage: string; strategy: string; model?: string };
}

async function settledTask(base: string, sessionId: string) {
  const end = Date.now() + 5000;
  for (;;) {
    const current = (await (await fetch(`${base}/v1/agent-tasks?sessionId=${sessionId}`)).json()) as {
      data: { tasks: Array<{ status: string; error?: string; running: boolean }> };
    };
    const task = current.data.tasks[0];
    if ((task && !task.running) || Date.now() > end) return task;
    await delay(50);
  }
}

test("a big model that writes nothing on a busy card hands the turn to a small one, and the next turns start there", async () => {
  const engine = await busyCardEngine([big, small]);
  try {
    await withApi(engine, async (base) => {
      const started = Date.now();
      const first = await turn(base, "busy-card-1");
      assert.ok(Date.now() - started < 10_000, "given up on early, not after the whole time limit");
      assert.deepEqual(engine.chats.map((chat) => chat.model), [big, small], "the big model first, then the small one");
      assert.match(first.assistantMessage, /Read the description/, "the small model's answer is the reply");
      assert.deepEqual(engine.unloaded, [big], "and the big model was let go, so its work on the card ended");
      assert.equal(engine.stillWorking(), false);
      assert.equal(cardRecentlyBusy(), true);

      // The next turn does not find it out again: the small model is asked first.
      await turn(base, "busy-card-2");
      assert.deepEqual(engine.chats.map((chat) => chat.model), [big, small, small]);
    });
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test("with no smaller model to hand it to, the reply says the card is busy and what to do", async () => {
  const engine = await busyCardEngine([big]);
  try {
    await withApi(engine, async (base) => {
      const reply = await turn(base, "busy-card-only-big");
      assert.deepEqual(engine.chats.map((chat) => chat.model), [big], "asked once");
      assert.deepEqual(engine.unloaded, [big], "let go even with nothing to hand the turn to");
      assert.equal(reply.strategy, "failed");
      assert.match(reply.assistantMessage, /graphics card is too busy/);
      assert.match(reply.assistantMessage, /OBS or a game/);
      assert.match(reply.assistantMessage, /Nothing was changed/);
      const task = await settledTask(base, "busy-card-only-big");
      assert.equal(task.status, "failed");
      assert.match(task.error ?? "", new RegExp(`The graphics card was too busy for ${big}: it had not begun its reply after 400 ms`));
    });
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test("how long a model on a card has to write its first word", () => {
  const none = {} as NodeJS.ProcessEnv;
  assert.equal(firstWordAllowanceMs(2048, { ...eightGbCard, gpu: null }, none), null, "no card: the processor is slow anyway, left to the time limit");
  assert.equal(firstWordAllowanceMs(0, eightGbCard, none), 60_000, "a minute to load and start");
  assert.equal(firstWordAllowanceMs(2048, eightGbCard, none), 71_000, "plus a second for every 200 prompt tokens");
  assert.equal(firstWordAllowanceMs(30_000, eightGbCard, none), 210_000, "a whole window: longer than the time limit, so the limit decides");
  assert.equal(firstWordAllowanceMs(2048, null, { TRHAI_FIRST_WORD_MS: "500" }), 500, "set outright");
});

test("a busy card puts the small models first for a while, then lets the big ones back", () => {
  const installed = [big, small];
  assert.deepEqual(modelOrderFor("code", installed, { hardware: eightGbCard }), [big, small]);
  assert.deepEqual(modelOrderFor("code", installed, { hardware: eightGbCard, busy: true }), [small, big], "the big one stays, last");
  assert.deepEqual(modelOrderFor("quick", installed, { hardware: eightGbCard, busy: true, loaded: [big] }), [small, big],
    "not kept just because it is loaded");
  assert.deepEqual(modelOrderFor("code", installed, { hardware: eightGbCard, busy: true, pinned: big }), [big, small],
    "a model the person chose still goes first");

  const at = Date.parse("2026-12-02T17:36:00Z");
  noteBusyCard(at);
  assert.equal(cardRecentlyBusy(at + 60_000), true);
  assert.equal(cardRecentlyBusy(at + busyCardMemoryMs), false, "ten minutes on, the big models are tried first again");
});
