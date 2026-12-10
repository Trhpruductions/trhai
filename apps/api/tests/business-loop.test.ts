import test from "node:test";
import assert from "node:assert/strict";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// The business tools through the real agent loop: offered for a business request and withheld from
// everything else, run when the model asks, their own lines forced into the answer, and the one
// destructive tool refused without a yes. The model here is scripted; the loop, the tool registry,
// the gating and the books are the real ones.

process.env.ASSIST_BUSINESS_PERSIST = "off";

const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { memoryBusinessAccess } = await import("../src/services/businessTools.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");

const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);
const businessNames = ["manage_contacts", "manage_invoices", "manage_ledger", "track_time", "remove_business_record"];

async function run(question: string, replies: ScriptedReply[], business = memoryBusinessAccess()) {
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return { result: await runAgent(config, question, { memories: [], knowledge: [], business, now: () => new Date(2026, 11, 10, 12, 0) } as never), engine, business };
  } finally {
    engine.server.close();
  }
}

test("the business tools are offered for a business request and withheld otherwise", async () => {
  const asked = await run("make an invoice for Dana Reyes for a logo, $450", [{ message: { content: "Sure." } }]);
  const offered = names(asked.engine.chats[0]?.tools ?? []);
  for (const name of ["manage_invoices", "manage_contacts", "manage_ledger", "track_time"]) assert.ok(offered.includes(name), name);
  const other = await run("list three facts about the moon", [{ message: { content: "It has no air." } }]);
  for (const name of businessNames) assert.equal(names(other.engine.chats[0]?.tools ?? []).includes(name), false, name);
  const calendar = await run("what's on my calendar tomorrow?", [{ message: { content: "Nothing." } }]);
  for (const name of businessNames) assert.equal(names(calendar.engine.chats[0]?.tools ?? []).includes(name), false, name);
});

test("a question may read the books but not change them, and nothing is offered with the switch off", () => {
  assert.ok(names(availableTools(true)).includes("manage_invoices"));
  const withheld = names(availableTools(true, { business: false }));
  for (const name of businessNames) assert.equal(withheld.includes(name), false, name);
  const onlyAsking = names(availableTools(false, { writes: false, business: true }));
  for (const name of businessNames) assert.equal(onlyAsking.includes(name), false, `${name} writes, so a plain question does not get it`);
});

test("an invoice the model asks for is made, added up by the tool, and its number and total are in the answer", async () => {
  const { result, business } = await run("make an invoice for Dana Reyes: logo design $450 and 3 revisions at $33.33, 7% tax", [
    { message: { content: "", tool_calls: [{ function: { name: "manage_invoices", arguments: {
      action: "create", client: "Dana Reyes", items: "Logo design | 1 | 450\nRevisions | 3 | 33.33", tax_percent: 7, due_days: 14
    } } }] } },
    { message: { content: "Done - the total is $600." } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed.map((used) => used.name), ["manage_invoices"]);
  assert.match(result.text, /INV-0001/);
  assert.match(result.text, /Total: \$588\.49/, "the tool's sum is what the user is told, not the model's");
  assert.equal(business.book().invoices.length, 1);
});

test("an expense, then a report: the books carry across calls in one request", async () => {
  const { result, business } = await run("log a $89.99 expense for design software today and tell me this month's totals", [
    { message: { content: "", tool_calls: [{ function: { name: "manage_ledger", arguments: { action: "add", kind: "expense", amount: 89.99, category: "Software", description: "Design tool" } } }] } },
    { message: { content: "", tool_calls: [{ function: { name: "manage_ledger", arguments: { action: "report", period: "2026-12" } } }] } },
    { message: { content: "Logged it." } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(business.book().ledger.length, 1);
  assert.match(result.text, /Expenses: \$89\.99/);
});

test("deleting a record is level 3 and is refused without a yes", async () => {
  assert.equal(permissionLevelOf("remove_business_record"), 3);
  for (const name of ["manage_contacts", "manage_invoices", "manage_ledger", "track_time"]) assert.equal(permissionLevelOf(name), 2, name);
  const business = memoryBusinessAccess();
  await runTool({ name: "manage_contacts", arguments: { action: "add", name: "Dana Reyes" } }, { memories: [], knowledge: [], business } as never);
  const refused = await runTool({ name: "remove_business_record", arguments: { what: "contact", reference: "Dana" } }, { memories: [], knowledge: [], business, confirmedActions: new Set() } as never);
  assert.equal(business.book().contacts.length, 1, `it was not removed without asking: ${refused.content}`);
  const allowed = await runTool({ name: "remove_business_record", arguments: { what: "contact", reference: "Dana" } }, { memories: [], knowledge: [], business, confirmedActions: new Set(["remove_business_record"]) } as never);
  assert.equal(allowed.ok, true, allowed.content);
  assert.equal(business.book().contacts.length, 0);
});

test("with no books to reach, the tool says so rather than pretend", async () => {
  const result = await runTool({ name: "manage_invoices", arguments: { action: "list" } }, { memories: [], knowledge: [] } as never);
  assert.equal(result.ok, false);
  assert.match(result.content, /no business books/i);
});
