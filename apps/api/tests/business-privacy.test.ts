import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

// The business books hold other people's names, addresses and money. What the privacy screen says is
// held, copies and erases has to include them, and only the caller's own.

const dir = mkdtempSync(path.join(tmpdir(), "trhai-business-"));
process.env.ASCEND_WORKSPACE = dir;
process.env.ASSIST_BUSINESS_FILE = path.join(dir, "business.json");
process.env.ASSIST_GROWTH_FILE = path.join(dir, "growth.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dir, "accounts.json");
process.env.ASSIST_PRIVACY_REQUESTS_FILE = path.join(dir, "privacy-requests.json");
process.env.ASSIST_AUDIT_FILE = path.join(dir, "audit.json");
process.env.TRHAI_LICENSE_FILE = path.join(dir, "license.json");
process.env.TRHAI_TRIAL_MARKER = path.join(dir, "elsewhere", "trial-started");
delete process.env.TRHAI_AUTHORITY;

const { createApp } = await import("../src/server.js");
const { businessAccessFor, runBusinessTool } = await import("../src/services/businessTools.js");
const { readBook, reloadBusinessForTests } = await import("../src/services/businessStore.js");
const { growthAccessFor, runGrowthTool } = await import("../src/services/growthTools.js");
const { readGrowth } = await import("../src/services/growthStore.js");

const server = createApp().listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test.after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, route: string, body?: unknown): Promise<{ status: number; data: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const response = await fetch(`${base}${route}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await response.json().catch(() => null) as { data?: unknown } | null;
  return { status: response.status, data: payload?.data ?? payload };
}

test("the books are counted, copied and erased with the rest of what is kept, and only the caller's", async () => {
  const mine = "privacy-business";
  const theirs = "someone-else";
  const now = new Date(2026, 11, 10, 12, 0);
  runBusinessTool("manage_contacts", { action: "add", name: "Dana Reyes", email: "dana@reyes.example" }, businessAccessFor(mine), now);
  runBusinessTool("manage_ledger", { action: "add", kind: "income", amount: 250, description: "Logo job" }, businessAccessFor(mine), now);
  runBusinessTool("manage_contacts", { action: "add", name: "Not Mine" }, businessAccessFor(theirs), now);

  const summary = await call("GET", `/v1/privacy/summary?sessionId=${mine}`);
  assert.equal(summary.status, 200, JSON.stringify(summary.data).slice(0, 200));
  assert.equal(summary.data.held.businessRecords, 2);

  const copy = await call("GET", `/v1/privacy/export?sessionId=${mine}`);
  assert.equal(copy.status, 200, JSON.stringify(copy.data).slice(0, 200));
  assert.match(JSON.stringify(copy.data), /dana@reyes\.example/);
  assert.doesNotMatch(JSON.stringify(copy.data), /Not Mine/);

  const erased = await call("POST", "/v1/privacy/erase", { sessionId: mine, confirm: "ERASE", scope: { ownData: true } });
  assert.equal(erased.status, 200);
  assert.equal(erased.data.removed.businessRecords, 2);
  assert.equal(readBook(mine).contacts.length, 0);
  assert.equal(readBook(theirs).contacts.length, 1, "and nobody else's");
});

test("the books are still there after a restart: they are read back from the file", () => {
  runBusinessTool("manage_invoices", { action: "create", client: "Acme", items: "Site | 1 | 1000" }, businessAccessFor("restart-session"), new Date(2026, 11, 10, 12, 0));
  reloadBusinessForTests();
  const book = readBook("restart-session");
  assert.equal(book.invoices.length, 1);
  assert.equal(book.invoices[0].number, "INV-0001");
  assert.equal(book.nextInvoice, 2, "the numbering carries on rather than starting again");
});

test("the goals, cards and career log are counted, copied and erased too, and only the caller's", async () => {
  const mine = "privacy-growth";
  const theirs = "someone-else-growth";
  const now = new Date(2026, 11, 10, 12, 0);
  runGrowthTool("manage_goals", { action: "add", title: "Get certified as a nurse practitioner" }, growthAccessFor(mine), now);
  runGrowthTool("study_cards", { action: "add", deck: "Pharmacology", cards: "beta blocker | lowers heart rate" }, growthAccessFor(mine), now);
  runGrowthTool("career_log", { action: "achievement", text: "Led the night-shift training" }, growthAccessFor(mine), now);
  runGrowthTool("manage_goals", { action: "add", title: "Someone else's private goal" }, growthAccessFor(theirs), now);

  const summary = await call("GET", `/v1/privacy/summary?sessionId=${mine}`);
  assert.equal(summary.status, 200, JSON.stringify(summary.data).slice(0, 200));
  assert.equal(summary.data.held.growthRecords, 3);

  const copy = await call("GET", `/v1/privacy/export?sessionId=${mine}`);
  assert.equal(copy.status, 200, JSON.stringify(copy.data).slice(0, 200));
  assert.match(JSON.stringify(copy.data), /nurse practitioner/);
  assert.match(JSON.stringify(copy.data), /night-shift training/);
  assert.doesNotMatch(JSON.stringify(copy.data), /Someone else's private goal/);

  const erased = await call("POST", "/v1/privacy/erase", { sessionId: mine, confirm: "ERASE", scope: { ownData: true } });
  assert.equal(erased.status, 200);
  assert.equal(erased.data.removed.growthRecords, 3);
  assert.equal(readGrowth(mine).goals.length, 0);
  assert.equal(readGrowth(theirs).goals.length, 1, "and nobody else's");
});
