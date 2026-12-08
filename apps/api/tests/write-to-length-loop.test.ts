import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.ASCEND_WORKSPACE = mkdtempSync(path.join(tmpdir(), "ascend-parts-"));
const { runAgent } = await import("../src/services/agentLoop.js");
const { maxParts } = await import("../src/services/writeToLength.js");
import type { ToolContext } from "../src/services/agentTools.js";
import type { LocalModelConfig } from "../src/services/localModel.js";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// Seen on the card on 2026-12-08: "a 3000-word essay" came back as 891 words. Through the real loop
// with a stand-in model: a long piece is asked for part by part, streamed, and joined
// (writeToLength.ts, agentLoop.ts).

const context: ToolContext = { memories: [], knowledge: [], now: () => new Date("2026-12-08T12:00:00Z") };
const configFor = (baseUrl: string): LocalModelConfig => ({ baseUrl, model: "llama3.2", modelFromEnv: true, timeoutMs: 4000 });
const request = "Write a 3000-word essay on the history of the printing press.";

/** A part of `n` words that ends in a sentence, numbered so the parts can be told apart. */
function part(n: number, label: string): ScriptedReply {
  const words = Array.from({ length: n - 1 }, (_, i) => (i === 0 ? label : `word${i}`));
  return { message: { content: `${words.join(" ")} end.` } };
}

const lastUser = (body: { messages?: Array<{ role: string; content: unknown }> }) =>
  String([...(body.messages ?? [])].reverse().find((m) => m.role === "user")?.content ?? "");

test("a 3000-word essay is written in parts until it is long enough, streamed as it grows, and given back whole", async () => {
  const engine = await fakeEngine({ reply: [part(900, "One"), part(900, "Two"), part(900, "Three"), part(900, "Never")] });
  const tokens: string[] = [];
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, { ...context, request, writeInParts: true }, undefined, undefined, (t) => tokens.push(t));
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    if (!result.ok) return;
    // 900, 1,800, 2,700: long enough (85% of 3,000) after the third part. The fourth is never asked for.
    assert.equal(engine.chats.length, 3);
    assert.equal(result.text.split(/\s+/).length, 2700);
    assert.match(result.text, /^One /);
    assert.match(result.text, /end\.\n\nTwo /);
    assert.match(result.text, /end\.\n\nThree /);
    // Told up front it is written in parts, then asked for each next part, carrying on.
    assert.match(lastUser(engine.chats[0]), /history of the printing press\.\n\n\(This piece is about 3,000 words long/);
    assert.match(lastUser(engine.chats[1]), /Continue the piece from exactly where you stopped\. So far it is about 900 of the 3,000/);
    assert.match(lastUser(engine.chats[2]), /about 1,800 of the 3,000 words.*This is the last part/s);
    // The part before is in the conversation the model reads; no tools are offered for a part.
    assert.ok(engine.chats[1].messages?.some((m) => m.role === "assistant" && String(m.content).startsWith("One ")));
    assert.ok(!engine.chats[1].tools || engine.chats[1].tools.length === 0);
    // Streamed as one piece: the parts in order, a paragraph break between them.
    const streamed = tokens.join("");
    assert.ok(streamed.indexOf("One ") < streamed.indexOf("Two ") && streamed.indexOf("Two ") < streamed.indexOf("Three "));
    assert.match(streamed, /end\.\n\nTwo /);
  } finally {
    await engine.close();
  }
});

test("a part that adds next to nothing ends the piece: the model has finished", async () => {
  const engine = await fakeEngine({ reply: [part(900, "One"), part(20, "Tail"), part(900, "Never")] });
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, { ...context, request, writeInParts: true });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    assert.equal(engine.chats.length, 2);
    if (result.ok) assert.equal(result.text.split(/\s+/).length, 920);
  } finally {
    await engine.close();
  }
});

test("never more than the most parts, however short each is", async () => {
  const engine = await fakeEngine({ reply: Array.from({ length: maxParts + 3 }, (_, i) => part(150, `P${i}`)) });
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, { ...context, request, writeInParts: true });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    assert.equal(engine.chats.length, maxParts);
    if (result.ok) assert.equal(result.text.split(/\s+/).length, 150 * maxParts);
  } finally {
    await engine.close();
  }
});

test("a later part that runs past the reply limit leaves the parts before it as the piece", async () => {
  const engine = await fakeEngine({ reply: [part(900, "One"), { ...part(900, "Cut"), done_reason: "length" }] });
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, { ...context, request, writeInParts: true });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    if (result.ok) {
      assert.match(result.text, /^One /);
      assert.doesNotMatch(result.text, /Cut/);
    }
  } finally {
    await engine.close();
  }
});

test("without a length, or not as writing, a reply is one reply as before", async () => {
  for (const [question, inParts] of [
    ["Write an essay on the history of the printing press.", true], // no length named
    [request, false] // not routed as writing (a step of a plan, or a file to make)
  ] as const) {
    const engine = await fakeEngine({ reply: [part(900, "Only"), part(900, "Never")] });
    try {
      const result = await runAgent(configFor(engine.baseUrl), question, { ...context, request: question, ...(inParts ? { writeInParts: true } : {}) });
      assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
      assert.equal(engine.chats.length, 1, question);
      assert.doesNotMatch(lastUser(engine.chats[0]), /written in parts/);
    } finally {
      await engine.close();
    }
  }
});

test("a short length is asked again only when the reply is well short of it, and is not planned in parts", async () => {
  const short = "Write a 600-word story about a lighthouse.";
  const engine = await fakeEngine({ reply: [part(250, "One"), part(300, "Two"), part(300, "Never")] });
  try {
    const result = await runAgent(configFor(engine.baseUrl), short, { ...context, request: short, writeInParts: true });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    assert.doesNotMatch(lastUser(engine.chats[0]), /written in parts/);
    assert.equal(engine.chats.length, 2);
    if (result.ok) assert.equal(result.text.split(/\s+/).length, 550);
  } finally {
    await engine.close();
  }
});

test("a part that runs long reaches the length mid-flow: the piece is given a short ending, then stops", async () => {
  const engine = await fakeEngine({ reply: [part(1500, "One"), part(1500, "Two"), part(200, "Ending"), part(900, "Never")] });
  try {
    const result = await runAgent(configFor(engine.baseUrl), request, { ...context, request, writeInParts: true });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    assert.equal(engine.chats.length, 3);
    assert.match(lastUser(engine.chats[1]), /Write the next part, about 700 words, and stop where it ends, without concluding/);
    assert.match(lastUser(engine.chats[2]), /The piece is long enough now\. Write its ending/);
    if (result.ok) assert.match(result.text, /end\.\n\nEnding /);
  } finally {
    await engine.close();
  }
});
