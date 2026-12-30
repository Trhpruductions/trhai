import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// A question about an earlier chat is answered from the saved chats themselves (chatRecall.ts).
// Live on 0.1.21 the model read saved memory instead and said there was nothing.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-recall-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_TASK_PERSIST = "off";
const { parseChatRecall, recallReply } = await import("../src/services/chatRecall.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { appendTurn } = await import("../src/services/conversationStore.js");

test.after(() => rmSync(workspace, { recursive: true, force: true }));

const chat = (title: string, ...said: Array<[string, string]>) => ({
  title, turns: said.map(([role, content]) => ({ role, content, createdAt: "2026-12-29T15:00:00.000Z" }))
});

test("a question about an earlier chat is told apart from other questions", () => {
  assert.deepEqual(parseChatRecall("What code word did I mention in an earlier chat?"), { topic: "code word", whose: "user", namesAChat: true });
  assert.deepEqual(parseChatRecall("what did you tell me about the router last week?"), { topic: "router", whose: "assistant", namesAChat: false });
  assert.equal(parseChatRecall("what did we talk about yesterday?")?.topic, "");
  for (const other of [
    "what did I just ask you?",
    "what did you say before?",
    "what did I tell you earlier?",
    "how do I start another chat?",
    "where is the previous chat button?",
    "did you run the tests I asked for before?",
    "what did you mean when you said that before?",
    "what did I say first in this chat?",
    "what did I ask you to remember before?",
    "what did I put on my calendar last week?",
    "what is on my to-do list?",
    "In a previous chat you wrote a script; fix it",
    "how do I see earlier commits?"
  ]) assert.equal(parseChatRecall(other), null, other);
});

test("the answer is a quote with its date, and an earlier asking of the question is not the answer", () => {
  const question = parseChatRecall("What code word did I mention in an earlier chat?")!;
  const reply = recallReply(question, [
    chat("What code word did I mention in an earlier chat?",
      ["user", "What code word did I mention in an earlier chat?"], ["assistant", "I have no record of a code word."]),
    chat("In this test the code word is juniper.", ["user", "In this test the code word is juniper."], ["assistant", "ok"])
  ], "What code word did I mention in an earlier chat?");
  assert.equal(reply, "From your saved chats:\n\n- You said on Dec 29, 2026: \"In this test the code word is juniper.\"");
});

test("nothing found is said plainly when a chat was named, and left to saved memory otherwise", () => {
  const other = [chat("hello", ["user", "hello there"])];
  assert.match(recallReply(parseChatRecall("what did I say about the boat in an earlier chat?")!, other, "") ?? "", /found nothing about "boat"/);
  assert.equal(recallReply(parseChatRecall("what did I tell you about the boat before?")!, other, ""), null);
});

test("with no subject, the recent chats are listed", () => {
  const reply = recallReply(parseChatRecall("what did we talk about last week?")!,
    [chat("Planning the trip", ["user", "Planning the trip"])], "what did we talk about last week?");
  assert.match(reply ?? "", /most recent saved chats[\s\S]*"Planning the trip" \(Dec 29, 2026\)/);
});

test("asked in a new chat, the orchestrator quotes the earlier one without a model", async () => {
  appendTurn("recaller", "user", "In this test the code word is juniper.", undefined, "conv-first");
  appendTurn("recaller", "assistant", "ok", undefined, "conv-first");
  const result = await runAssistantOrchestrator({
    userMessage: "What code word did I mention in an earlier chat?", sessionId: "recaller", history: [], memoryContext: [], mode: "assist"
  } as never);
  assert.equal(result.strategy, "recall");
  assert.match(result.assistantMessage, /code word is juniper/);
});
