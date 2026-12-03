import test from "node:test";
import assert from "node:assert/strict";

const {
  conflictingMemories, forgetMemory, listForgottenFacts, recordMemoriesFromMessage, replaceOlderMemory, retrieveSessionMemories
} = await import("../src/services/assistMemoryStore.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { describePendingAction, resetPendingConfirmations } = await import("../src/services/pendingConfirmation.js");

// "remember that my api port is 8080", later "remember that my api port is 9090": both
// were kept, and "what is my api port?" was answered from whichever ranked first. Now the
// second is saved and the person is asked whether it replaces the first - never replaced
// on a guess, because "my kid's name is Sam" and "my kid's name is Alex" can both be true.

let sessions = 0;
const newSession = () => `conflict-${++sessions}`;
const bodies = (session: string) => retrieveSessionMemories(session, 50).map((memory) => memory.body).sort();

/** One chat turn, wired the way server.ts wires it. */
async function say(session: string, message: string) {
  const saved = recordMemoriesFromMessage(session, message);
  return runAssistantOrchestrator({
    mode: "general",
    sessionId: session,
    userMessage: message,
    memoryContext: retrieveSessionMemories(session, 50),
    memoryWrite: {
      available: true,
      saved: saved.length,
      savedBodies: saved.map((memory) => memory.body),
      conflicts: conflictingMemories(session, saved).map((conflict) => ({
        fresh: { id: conflict.fresh.id, body: conflict.fresh.body },
        older: conflict.older.map((memory) => ({ id: memory.id, body: memory.body }))
      }))
    },
    forgetMemory: (id: string) => forgetMemory(session, id),
    replaceMemory: (id: string) => replaceOlderMemory(session, id)
  });
}

test("a new memory that gives a subject a different value finds the older one; the same value, another subject or a vague one does not", () => {
  const session = newSession();
  recordMemoriesFromMessage(session, "remember that my api port is 8080");
  const fresh = recordMemoriesFromMessage(session, "remember that my api port is 9090");
  const found = conflictingMemories(session, fresh);
  assert.equal(found.length, 1);
  assert.match(found[0].fresh.body, /9090/);
  assert.deepEqual(found[0].older.map((memory) => memory.body), bodies(session).filter((body) => body.includes("8080")));

  const other = recordMemoriesFromMessage(session, "remember that my database host is rack-4");
  assert.deepEqual(conflictingMemories(session, other), []);

  const vague = newSession();
  recordMemoriesFromMessage(vague, "remember that it is cold in the office");
  assert.deepEqual(conflictingMemories(vague, recordMemoriesFromMessage(vague, "remember that it is warm in the garage")), []);
});

test("a correction replaces the old value by itself, so there is nothing to ask", () => {
  const session = newSession();
  recordMemoriesFromMessage(session, "remember that my api port is 8080");
  const corrected = recordMemoriesFromMessage(session, "actually correction: my api port is 7070");
  assert.equal(corrected.length, 1);
  assert.deepEqual(conflictingMemories(session, corrected), []);
  assert.equal(bodies(session).some((body) => body.includes("8080")), false);
});

test("asked, a yes drops the older memory and the new value is not hidden with it", async () => {
  resetPendingConfirmations();
  const session = newSession();
  recordMemoriesFromMessage(session, "remember that my api port is 8080");

  const asked = await say(session, "remember that my api port is 9090");
  assert.equal(asked.strategy, "confirm");
  assert.match(asked.assistantMessage, /^Saved: "[^"]*9090[^"]*"\. I also have "[^"]*8080[^"]*" from before\. Should the new one replace it\? Say yes to drop the old, or no to keep both\.$/);
  assert.equal(bodies(session).length, 2, "the new one is saved before anything is asked");

  const done = await say(session, "yes");
  assert.match(done.assistantMessage, /^Replaced\. Saved: "[^"]*9090[^"]*" - and "[^"]*8080[^"]*" is no longer kept\.$/);
  assert.deepEqual(bodies(session).map((body) => /9090/.test(body)), [true]);
  // forget would have kept "my api port is 8080" as a forgotten fact, which is matched by its
  // subject - and would have hidden 9090 too.
  assert.deepEqual(listForgottenFacts(session), []);
});

test("asked, a no keeps both, for a subject that really has two values", async () => {
  resetPendingConfirmations();
  const session = newSession();
  recordMemoriesFromMessage(session, "remember that my kid's name is Sam");
  const asked = await say(session, "remember that my kid's name is Alex");
  assert.equal(asked.strategy, "confirm");

  const kept = await say(session, "no");
  assert.match(kept.assistantMessage, /^Kept both: "[^"]*Sam[^"]*" and "[^"]*Alex[^"]*"\.$/);
  assert.equal(bodies(session).length, 2);
});

test("the confirmation card names the older memory and what replaces it", () => {
  assert.deepEqual(describePendingAction({
    tool: "replace_memory",
    arguments: { fresh: "my api port is 9090", older: [{ id: "a", body: "my api port is 8080" }] },
    request: "remember that my api port is 9090",
    askedAt: Date.now()
  }), { verb: "Replace an older memory", target: "\"my api port is 8080\" with \"my api port is 9090\"" });
});
