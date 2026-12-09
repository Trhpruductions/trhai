import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { fakeEngine } from "./helpers/fakeEngine.js";

// Project recall end to end (projectRecall.ts): a category made on the Memory screen, a memory
// filed under it, then a request about that project. The model is sent what is known with the
// question, and the reply says how many memories were recalled. Every store the route touches is
// pointed at a temporary directory before server.js loads, as in assist-agent.test.ts.
const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-project-recall-"));
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

async function withApp(run: (base: string, chats: () => Array<{ role: string; content: unknown }[]>) => Promise<void>) {
  const model = await fakeEngine({ reply: { message: { content: "Start with the shop's items list, then its prices." } } });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = model.baseUrl;
  const app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  try {
    await run(`http://127.0.0.1:${(app.address() as AddressInfo).port}`, () => model.chats.map((chat) => chat.messages ?? []));
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL;
    else process.env.TRHAI_ENGINE_URL = previous;
    await new Promise<void>((resolve) => app.close(() => resolve()));
    model.server.close();
  }
}

async function post(base: string, route: string, body: Record<string, unknown>) {
  const response = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() as { data?: Record<string, unknown> } };
}

test("a request about a project gets what is known about it, and the reply says so", async () => {
  await withApp(async (base, chats) => {
    const sessionId = "recall-route";
    assert.equal((await post(base, "/v1/assist/memory/categories", { sessionId, name: "Free City RP" })).status, 201);
    assert.equal((await post(base, "/v1/assist/memory", { sessionId, text: "The shop script must use ox_inventory, not qb-inventory", category: "Free City RP" })).status, 201);
    assert.equal((await post(base, "/v1/assist/memory", { sessionId, text: "My dog is called Rex" })).status, 201);

    const reply = await post(base, "/v1/assist", { sessionId, mode: "general", message: "Help me plan a new shop for Free City RP." });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body.data?.recalled, { project: "Free City RP", count: 1 });

    const sent = chats().at(-1) ?? [];
    const question = String(sent.filter((message) => message.role === "user").at(-1)?.content ?? "");
    assert.match(question, /What you already know about Free City RP/);
    assert.match(question, /ox_inventory, not qb-inventory/);
    assert.doesNotMatch(question, /Rex/, "a memory about something else is not given");
  });
});

test("a request about nothing the person has filed recalls nothing", async () => {
  await withApp(async (base) => {
    const reply = await post(base, "/v1/assist", { sessionId: "recall-route-empty", mode: "general", message: "Help me plan a birthday party." });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.data?.recalled, null);
  });
});
