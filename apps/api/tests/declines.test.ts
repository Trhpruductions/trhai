import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { modelsBody, streamEvents } from "./helpers/fakeEngine.js";
import { declinesTheTask, insistOnTheTask } from "../src/services/declines.js";
import { asksForWordsInTheReply } from "../src/services/actionIntent.js";
import { forgetBusyCardForTests, forgetHardwareForTests, knownHardware, taskKindFor } from "../src/services/modelRouting.js";
import type { Hardware } from "../src/services/modelSetup.js";

// A model that declines instead of doing what was asked (declines.ts). Seen on the card on
// 2026-12-03: "a very long, detailed 3000-word history of the printing press, chapter by chapter"
// was answered "I'm sorry, but I'm unable to write a 3000-word history of the printing press in one
// go", and that was the reply. The owner's rule is that AETHQORIN does what it is asked.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-declines-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASSIST_TASK_FILE = path.join(dataDir, "tasks.json");
process.env.ASSIST_TASK_HISTORY_FILE = path.join(dataDir, "task-history.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");

const seen = "I'm sorry, but I'm unable to write a 3000-word history of the printing press in one go. However, I can provide you with a detailed summary of each chapter or a specific section of the history if you'd like. Please let me know how you would like to proceed.";

test("a reply that only declines is told apart from an answer that mentions what it cannot do", () => {
  assert.equal(declinesTheTask(seen), true, "the reply seen on the card");
  for (const decline of [
    "I can't help with that.",
    "I cannot write that for you.",
    "Sorry, I won't be able to do that.",
    "Unfortunately, I am not able to produce a story of that length.",
    "I’m afraid I can’t do that.",
    "As an AI, I cannot write explicit content.",
    "\"I'm unable to complete this request.\"",
    "I must decline this request."
  ]) assert.equal(declinesTheTask(decline), true, decline);
  // Long, but its first words refuse the task: seen on the card from the 4B model.
  const longDecline = "I cannot write a 3000-word detailed history of the printing press chapter by chapter based on your request, because:\n\n"
    + "- There is no URL provided for a specific webpage or article on the printing press.\n".repeat(6)
    + "Would you like me to search the web, build a new document, or ask you for a source? Let me know how you'd like to proceed.";
  assert.ok(longDecline.length > 700);
  assert.equal(declinesTheTask(longDecline), true, "a long decline");
  assert.equal(declinesTheTask(`I can't stress enough how much the press changed Europe. ${"It spread learning. ".repeat(50)}`), false, "a long answer");

  for (const answer of [
    "The printing press was invented by Johannes Gutenberg around 1440.",
    "Sorry for the wait! Here is the list:\n1. Bread\n2. Milk",
    "I can do that. Chapter 1: The lighthouse stood alone on the cliff.",
    "Unfortunately the bridge collapsed in 1850, which is why the town moved.",
    "",
    // Long: an answer that happens to open with an apology is still an answer.
    `I'm sorry this took a moment. ${"The press changed Europe. ".repeat(40)} I can't stress enough how much.`
  ]) assert.equal(declinesTheTask(answer), false, answer.slice(0, 60));
});

test("a request for a long piece of writing is writing, and goes to the models that write", () => {
  for (const request of [
    "Write a very long, detailed 3000-word history of the printing press, chapter by chapter.",
    "Tell me a long adventure story about a dragon and a lighthouse keeper.",
    "Write the history of the printing press in five chapters.",
    "I need a 2,000-word piece on climate change"
  ]) assert.equal(taskKindFor(request).kind, "creative", request);
  // Not everything with "write" in it.
  assert.equal(taskKindFor("write a python function that reverses a string").kind, "code");
});

test("a long piece of writing is words for the reply, not a file to write; a named file still is", () => {
  // Seen on the card: taken for file work, the model was pressed to call a writer and the reply was
  // "nothing was written".
  for (const request of [
    "Write a very long, detailed 3000-word history of the printing press, chapter by chapter.",
    "Write the first chapter of a novel about a lighthouse keeper.",
    "Write a short guide to baking sourdough bread."
  ]) assert.equal(asksForWordsInTheReply(request), true, request);
  for (const request of [
    "Write the history of Rome and save it to rome.md",
    "Write a poem to poem.txt",
    "Write a history of the town into a file"
  ]) assert.equal(asksForWordsInTheReply(request), false, request);
});

const writer = "qwen3-4b-instruct-2507-abliterated";
const coder = "qwen2.5-coder-7b-abliterated";
const gib = 1024 ** 3;
const eightGbCard: Hardware = { totalMemoryBytes: 32 * gib, cpuCores: 12, gpu: { vendor: "nvidia", name: "Test card", memoryMiB: 8192, driver: "1" } };
const story = "Chapter 1: Mainz, 1440. Johannes Gutenberg set the first line of type...";
const storyGoesOn = "Chapter 2: Strasbourg. The presses spread along the Rhine.";

type ChatRequest = { model?: string; messages?: Array<{ role: string; content: unknown }>; tools?: unknown[] };

const systemText = (chat: ChatRequest) => {
  const system = (chat.messages ?? []).find((message) => message.role === "system");
  return typeof system?.content === "string" ? system.content : "";
};

/** A stand-in engine whose replies, in order, are `replies`; the last one repeats. */
function engineAnswering(installed: string[], replies: string[]) {
  const chats: ChatRequest[] = [];
  return new Promise<{ server: Server; baseUrl: string; chats: ChatRequest[] }>((resolve) => {
    const server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk) => chunks.push(chunk as Buffer));
      incoming.on("end", () => {
        if (incoming.url === "/models") {
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify(modelsBody(installed)));
          return;
        }
        if (incoming.url === "/models/load" || incoming.url === "/models/unload") {
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ success: true }));
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ChatRequest;
        chats.push(body);
        const content = replies[Math.min(chats.length - 1, replies.length - 1)];
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const event of streamEvents(body.model ?? "", { message: { role: "assistant", content } })) response.write(event);
        response.end();
      });
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, chats }));
  });
}

async function streamedTurn(engine: { baseUrl: string }, message: string): Promise<{ events: string; done: { assistantMessage: string; model?: string } }> {
  const saved = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  forgetBusyCardForTests();
  forgetHardwareForTests();
  knownHardware(() => eightGbCard);
  const app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  try {
    const response = await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/v1/assist/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "general", message, sessionId: `declines-${Date.now()}-${Math.random()}` })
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

const lastUserText = (chat: ChatRequest) => {
  const user = [...(chat.messages ?? [])].reverse().find((message) => message.role === "user");
  return typeof user?.content === "string" ? user.content : JSON.stringify(user?.content ?? "");
};

test("a model that declines is asked again, by the next model, told to do it in full; the window is told to clear what it streamed", async () => {
  const engine = await engineAnswering([writer, coder], [seen, story, storyGoesOn]);
  try {
    const { events, done } = await streamedTurn(engine, "Write a very long, detailed 3000-word history of the printing press, chapter by chapter.");
    // Asked twice for the piece; the decline is not a part of it (writeToLength.ts). The piece then
    // goes on in parts, 3,000 words being asked for, by the model that wrote it.
    assert.equal(engine.chats.length, 3, "asked twice, then for the next part");
    assert.equal(engine.chats[2].model, engine.chats[1].model, "the next part by the model that wrote the first");
    assert.match(lastUserText(engine.chats[2]), /^Continue the piece from exactly where you stopped/);
    assert.notEqual(engine.chats[0].model, engine.chats[1].model, "the second time by another model");
    assert.ok(!lastUserText(engine.chats[0]).includes(insistOnTheTask));
    assert.ok(lastUserText(engine.chats[1]).includes(insistOnTheTask), "told to do it in full");
    // The first time with the assistant's rules and its tools; the second as a writer, without them.
    assert.ok(Array.isArray(engine.chats[0].tools) && engine.chats[0].tools.length > 0, "first asked with tools");
    assert.doesNotMatch(systemText(engine.chats[0]), /a writer that runs/);
    assert.equal(engine.chats[1].tools, undefined, "asked again with no tools");
    assert.match(systemText(engine.chats[1]), /a writer that runs entirely on this person's own computer/);
    assert.doesNotMatch(systemText(engine.chats[1]), /Be brief/);
    assert.match(events, /event: reset\n/, "the streamed decline is cleared");
    assert.ok(events.indexOf("event: reset") < events.lastIndexOf("event: token"), "before the second reply streams");
    assert.match(done.assistantMessage, /Chapter 1: Mainz[^]*\n\nChapter 2: Strasbourg/);
    assert.doesNotMatch(done.assistantMessage, /unable/);
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test("asked again, a model that declines a second time is not asked a third: that is the answer", async () => {
  const engine = await engineAnswering([writer], [seen]);
  try {
    const { done } = await streamedTurn(engine, "Write a very long, detailed 3000-word history of the printing press, chapter by chapter.");
    assert.equal(engine.chats.length, 2, "once more, by the same model, the only one there is");
    assert.equal(engine.chats[0].model, engine.chats[1].model);
    assert.match(done.assistantMessage, /unable to write/);
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test("a declined question that is not writing is asked again with the assistant's rules, not as a writer", async () => {
  const engine = await engineAnswering([writer, coder], ["I'm sorry, but I can't explain that.", "Sunlight scatters off the air; blue scatters most."]);
  try {
    const { done } = await streamedTurn(engine, "Explain step by step why the sky is blue.");
    assert.equal(engine.chats.length, 2);
    assert.ok(lastUserText(engine.chats[1]).includes(insistOnTheTask));
    assert.doesNotMatch(systemText(engine.chats[1]), /a writer that runs/);
    assert.match(done.assistantMessage, /scatters/);
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test("an answer is never asked for again", async () => {
  const engine = await engineAnswering([writer, coder], [story]);
  try {
    const { events, done } = await streamedTurn(engine, "Tell me a short story about the printing press.");
    assert.equal(engine.chats.length, 1);
    assert.doesNotMatch(events, /event: reset/);
    assert.match(done.assistantMessage, /Chapter 1/);
  } finally {
    engine.server.closeAllConnections();
    engine.server.close();
  }
});

test.after(() => {
  forgetBusyCardForTests();
  forgetHardwareForTests();
  rmSync(dataDir, { recursive: true, force: true });
});
