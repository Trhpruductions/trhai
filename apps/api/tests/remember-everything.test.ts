import test from "node:test";
import assert from "node:assert/strict";
import { extractMemoryCandidates } from "../src/services/memoryExtraction.js";
import { runTool } from "../src/services/agentTools.js";
import {
  appendTurn, deleteConversation, eraseConversations, listTurns, maxConversationsPerKey, maxTurnsPerKey, resetConversations, savedConversations
} from "../src/services/conversationStore.js";

// The owner asked on 2026-12-03 that the app "remember everything". What it kept was smaller than it
// looked: 50 memories a person (the 51st deleted the first), only the 25 newest ever searched, 200
// messages a conversation, 8,000 characters a message, and a search of what was said that reached
// only the dozen messages the model is sent. These hold the wider limits and the reach back.

test("facts about the person said in passing are saved, and questions are not", () => {
  const saved = (message: string) => extractMemoryCandidates(message).map((candidate) => candidate.body);
  assert.deepEqual(saved("I live in Providence, Rhode Island."), ["I live in Providence, Rhode Island"]);
  assert.deepEqual(saved("I work at the hospital as a nurse."), ["I work at the hospital as a nurse"]);
  assert.deepEqual(saved("I'm 34 years old."), ["I'm 34 years old"]);
  assert.deepEqual(saved("I am allergic to peanuts."), ["I am allergic to peanuts"]);
  assert.deepEqual(saved("I have a dog named Rex."), ["I have a dog named Rex"]);
  assert.deepEqual(saved("I have two cats called Mo and Jo."), ["I have two cats called Mo and Jo"]);
  assert.deepEqual(saved("I grew up in Ohio. I was born in 1990."), ["I grew up in Ohio", "I was born in 1990"]);
  for (const notAFact of ["I live in Ohio?", "Do I live in Ohio?", "I live in", "I have a question about my code.", "I work.", "I'm 5 years into this project."]) {
    assert.deepEqual(saved(notAFact), [], notAFact);
  }
});

test("conversations are kept long, and a long message is kept whole", () => {
  assert.ok(maxTurnsPerKey >= 5000, "a long conversation keeps its start");
  assert.ok(maxConversationsPerKey >= 3000);
  resetConversations();
  const long = "A history of the printing press. ".repeat(600);
  assert.ok(long.length > 18_000, "about 3,000 words");
  appendTurn("keeper", "assistant", long, undefined, "conv-long-one");
  const [kept] = savedConversations("keeper");
  assert.equal(kept.turns[0].content, long.trim(), "not cut at 8,000 characters");
});

test("what was said in an earlier conversation is found, labelled with where and when, and the question is not its own answer", async () => {
  const conversations = [
    {
      id: "c-now", title: "Weekend plans", updatedAt: "2026-12-03T10:00:00.000Z",
      turns: [{ role: "user", content: "What was the name of the boat I told you about?", createdAt: "2026-12-03T10:00:00.000Z" }]
    },
    {
      id: "c-old", title: "Sailing trip", updatedAt: "2026-11-20T09:00:00.000Z",
      turns: [
        { role: "user", content: "We are taking my uncle's boat, the Marigold, out to Block Island.", createdAt: "2026-11-20T09:00:00.000Z" },
        { role: "assistant", content: "Have a good trip on the Marigold.", createdAt: "2026-11-20T09:00:05.000Z" }
      ]
    }
  ];
  const result = await runTool(
    { name: "search_conversation", arguments: { query: "boat name Marigold" } },
    { memories: [], knowledge: [], request: "What was the name of the boat I told you about?", conversation: [], pastConversations: () => conversations }
  );
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /the user said \(in "Sailing trip", 2026-11-20\): We are taking my uncle's boat, the Marigold/);
  assert.doesNotMatch(result.content, /What was the name of the boat/, "the question asked now is not an answer");

  const nothing = await runTool(
    { name: "search_conversation", arguments: { query: "volcano" } },
    { memories: [], knowledge: [], request: "volcano?", conversation: [], pastConversations: () => conversations }
  );
  assert.equal(nothing.ok, false);
  assert.match(nothing.content, /Nothing said before matches "volcano"/);

  // With nothing saved at all (no session), the request's own messages are still searched, as before.
  const carried = await runTool(
    { name: "search_conversation", arguments: { query: "Marigold" } },
    { memories: [], knowledge: [], conversation: [{ role: "user", content: "The boat is the Marigold." }] }
  );
  assert.equal(carried.ok, true);
  assert.match(carried.content, /the user said: The boat is the Marigold/);
});

test("past the limits, the oldest messages and chats are kept in the archive; deleting a chat still deletes all of it", () => {
  resetConversations();
  const long = "11111111-aaaa-bbbb-cccc-000000000000";
  for (let i = 0; i < maxTurnsPerKey + 3; i += 1) appendTurn("hoarder", "user", `line ${i}`, undefined, long);
  assert.equal(listTurns("hoarder", undefined, long).length, maxTurnsPerKey, "the working chat stays at its size");
  const [whole] = savedConversations("hoarder");
  assert.deepEqual([whole.turns.length, whole.turns[0].content], [maxTurnsPerKey + 3, "line 0"], "nothing said is lost");
  deleteConversation("hoarder", long);
  assert.deepEqual(savedConversations("hoarder"), [], "a deleted chat takes its older messages with it");

  resetConversations();
  const chat = (n: number) => `22222222-aaaa-bbbb-cccc-${String(n).padStart(12, "0")}`;
  for (let i = 0; i <= maxConversationsPerKey; i += 1) appendTurn("collector", "user", `chat ${i}`, undefined, chat(i));
  const all = savedConversations("collector");
  assert.equal(all.length, maxConversationsPerKey + 1);
  assert.ok(all.some((conversation) => conversation.archived && conversation.turns.some((turn) => turn.content === "chat 0")), "the chat that made room is kept");
  assert.equal(eraseConversations("collector"), maxConversationsPerKey + 1);
  assert.deepEqual(savedConversations("collector"), [], "erasing takes the archive too");
});

