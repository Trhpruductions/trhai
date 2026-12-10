import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";

// What the Business and Growth screens draw: the sums are worked out by hand here, and the routes are
// checked end to end (the same session's records, nobody else's, and a card's answer only once graded).

const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-dashboards-"));
for (const [name, file] of [["TASKS", "tasks"], ["MEMORY", "memory"], ["ACCOUNTS", "accounts"], ["CONVERSATION", "conversations"], ["KNOWLEDGE", "knowledge"], ["BUSINESS", "business"], ["GROWTH", "growth"]] as const) {
  process.env[`ASSIST_${name}_FILE`] = path.join(dataDir, `${file}.json`);
}
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");
const { businessDashboard, growthDashboard, lastMonths } = await import("../src/services/dashboards.js");
const { runBusinessTool, businessAccessFor, memoryBusinessAccess, dayOf } = await import("../src/services/businessTools.js");
const { runGrowthTool, growthAccessFor, memoryGrowthAccess } = await import("../src/services/growthTools.js");

test.after(() => rmSync(dataDir, { recursive: true, force: true }));

const day = (iso: string) => new Date(`${iso}T12:00:00`);

test("the last six months end at this one, across a year boundary", () => {
  assert.deepEqual(lastMonths("2026-12-10", 6), ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(lastMonths("2027-02-03", 4), ["2026-11", "2026-12", "2027-01", "2027-02"]);
});

test("the business figures are the same sums the tools report", () => {
  const access = memoryBusinessAccess();
  const run = (name: Parameters<typeof runBusinessTool>[0], args: Record<string, unknown>, when = "2026-12-10") => {
    const result = runBusinessTool(name, args, access, day(when));
    assert.equal(result.ok, true, `setup ${name}: ${result.content}`);
    return result;
  };
  run("manage_invoices", { action: "create", client: "Dana Reyes", items: "Logo design | 1 | 450\nBusiness cards | 2 | 25", tax_percent: 10, due_on: "2026-12-01", date: "2026-11-20" }, "2026-11-20");
  run("manage_invoices", { action: "create", client: "Ravi Patel", items: "Website | 1 | 1000", due_on: "2027-01-15" }, "2026-12-05");
  run("manage_invoices", { action: "create", kind: "quote", client: "Mo", items: "Photos | 1 | 300" });
  run("manage_ledger", { action: "add", kind: "income", description: "Project payment", amount: 800, category: "Sales", client: "Dana Reyes", date: "2026-12-02" });
  run("manage_ledger", { action: "add", kind: "expense", description: "Editor licence", amount: 120.5, category: "Software", date: "2026-12-04" });
  run("manage_ledger", { action: "add", kind: "income", description: "Deposit", amount: 300, category: "Sales", client: "Ravi Patel", date: "2026-11-15" });
  run("track_time", { action: "add", client: "Dana Reyes", description: "Calls", hours: 2.5, date: "2026-12-03" });
  run("track_time", { action: "add", client: "Dana Reyes", description: "Old", hours: 1, date: "2026-11-03" });
  run("manage_contacts", { action: "add", person: "Dana Reyes", company: "Reyes Studio", email: "dana@example.com" });

  const dash = businessDashboard(memoryBusinessAccess(access.read()).read(), "2026-12-10");
  assert.equal(dash.month, "2026-12");
  assert.equal(dash.incomeCents, 80000);
  assert.equal(dash.expenseCents, 12050);
  assert.equal(dash.netCents, 80000 - 12050);
  // Dana: (450 + 2 x 25) = 500, plus 10% tax = 550.00; Ravi: 1000.00. Both open; the quote is not money owed.
  assert.equal(dash.outstandingCents, 55000 + 100000);
  assert.equal(dash.openInvoices, 2);
  assert.equal(dash.openQuotes, 1);
  assert.equal(dash.overdueCount, 1, "only Dana's invoice is past its due date");
  assert.equal(dash.minutesThisMonth, 150);
  assert.deepEqual(dash.monthly.at(-1), { month: "2026-12", incomeCents: 80000, expenseCents: 12050 });
  assert.deepEqual(dash.monthly.at(-2), { month: "2026-11", incomeCents: 30000, expenseCents: 0 });
  assert.deepEqual(dash.topClients[0], { client: "Dana Reyes", cents: 80000 });
  assert.equal(dash.invoices.find((i) => i.client === "Dana Reyes")?.overdue, true);
  assert.equal(dash.invoices.find((i) => i.client === "Ravi Patel")?.overdue, false);
  assert.equal(dash.contacts[0].company, "Reyes Studio");
  assert.equal(dash.counts.invoices, 3);
});

test("the growth figures: due cards, decks, goal progress and the recent days", () => {
  const access = memoryGrowthAccess();
  const run = (name: Parameters<typeof runGrowthTool>[0], args: Record<string, unknown>, when = "2026-12-10") => {
    const result = runGrowthTool(name, args, access, day(when));
    assert.equal(result.ok, true, `setup ${name}: ${result.content}`);
    return result;
  };
  run("manage_goals", { action: "add", title: "Get certified", milestones: "Course\nExam" });
  run("manage_goals", { action: "progress", goal: "G1", milestone: "1", note: "Started" });
  run("manage_goals", { action: "add", title: "Read ten books" });
  run("manage_goals", { action: "progress", goal: "G2", percent: 30 });
  run("study_cards", { action: "add", deck: "Spanish", cards: "hola | hello\ngracias | thank you" });
  run("study_cards", { action: "add", deck: "Capitals", cards: "France | Paris" });
  run("study_cards", { action: "grade", card: "C3", grade: "easy" });
  run("career_log", { action: "achievement", text: "Shipped it", date: "2026-12-09" });
  run("career_log", { action: "skill", skill: "Go", level: 3 });

  const dash = growthDashboard(access.read(), "2026-12-10");
  assert.equal(dash.activeGoals, 2);
  assert.equal(dash.averageProgress, Math.round((50 + 30) / 2));
  assert.equal(dash.totalCards, 3);
  assert.equal(dash.dueCards, 2, "the easy card moved on to a later day");
  assert.deepEqual(dash.decks.map((d) => [d.name, d.total, d.due]), [["Spanish", 2, 2], ["Capitals", 1, 0]]);
  assert.equal(dash.achievementsThisYear, 1);
  assert.equal(dash.skillCount, 1);
  assert.equal(dash.recentActivity.length, 14);
  assert.equal(dash.recentActivity.at(-1)?.count, 1, "today's check-in");
  assert.equal(dash.recentActivity.at(-2)?.count, 1, "yesterday's achievement");
  assert.equal(growthDashboard(access.read(), "2026-12-10").nextDueOn, undefined, "something is due, so there is no 'next'");
});

async function server() {
  const app = createApp();
  const s = app.listen(0);
  await once(s, "listening");
  const { port } = s.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  return {
    call: async (method: string, url: string, body?: unknown) => {
      const response = await fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      return { status: response.status, data: text ? JSON.parse(text) : null };
    },
    close: () => new Promise<void>((resolve) => s.close(() => resolve()))
  };
}

test("the routes show this session's records only, and grading goes through the tool's own code", async () => {
  const mine = "dash-mine";
  const theirs = "dash-theirs";
  const today = dayOf(new Date());
  runGrowthTool("study_cards", { action: "add", deck: "Spanish", cards: "hola | hello" }, growthAccessFor(mine), new Date());
  runGrowthTool("manage_goals", { action: "add", title: "Learn Spanish", milestones: "Unit 1\nUnit 2" }, growthAccessFor(mine), new Date());
  runGrowthTool("manage_goals", { action: "add", title: "Someone else's goal" }, growthAccessFor(theirs), new Date());
  assert.equal(runBusinessTool("manage_ledger", { action: "add", kind: "income", description: "Sale", amount: 50, category: "Sales" }, businessAccessFor(mine), new Date()).ok, true);

  const s = await server();
  try {
    assert.equal((await s.call("GET", "/v1/growth")).status, 400, "a session is required");
    const growth = await s.call("GET", `/v1/growth?sessionId=${mine}`);
    assert.equal(growth.status, 200);
    assert.deepEqual(growth.data.data.dashboard.goals.map((g: { title: string }) => g.title), ["Learn Spanish"]);
    assert.equal(growth.data.data.dashboard.dueCards, 1);

    const business = await s.call("GET", `/v1/business?sessionId=${mine}`);
    assert.equal(business.data.data.dashboard.incomeCents, 5000);
    assert.equal((await s.call("GET", `/v1/business?sessionId=${theirs}`)).data.data.dashboard.incomeCents, 0);

    const due = await s.call("GET", `/v1/growth/cards/due?sessionId=${mine}`);
    assert.deepEqual(due.data.data.cards.map((c: { front: string; back: string }) => [c.front, c.back]), [["hola", "hello"]], "the learner's own screen flips the card, so it has the answer");
    assert.deepEqual((await s.call("GET", `/v1/growth/cards/due?sessionId=${theirs}`)).data.data.cards, [], "and only this session's cards");

    assert.equal((await s.call("POST", "/v1/growth/cards/C1/grade", { sessionId: mine, grade: "maybe" })).status, 400);
    const graded = await s.call("POST", "/v1/growth/cards/C1/grade", { sessionId: mine, grade: "good" });
    assert.equal(graded.status, 200);
    assert.equal(graded.data.data.card.back, "hello");
    assert.equal(graded.data.data.card.box, 2);
    assert.equal((await s.call("POST", "/v1/growth/cards/C1/grade", { sessionId: theirs, grade: "good" })).status, 400, "not another session's card");

    const ticked = await s.call("POST", "/v1/growth/goals/G1/milestone", { sessionId: mine, index: 1, done: true });
    assert.equal(ticked.status, 200);
    assert.equal(ticked.data.data.dashboard.goals[0].progress, 50);
    const unticked = await s.call("POST", "/v1/growth/goals/G1/milestone", { sessionId: mine, index: 1, done: false });
    assert.equal(unticked.data.data.dashboard.goals[0].progress, 0);
    assert.equal((await s.call("POST", "/v1/growth/goals/G1/milestone", { sessionId: mine, index: 0, done: true })).status, 400);
    assert.equal((await s.call("POST", "/v1/growth/goals/G9/milestone", { sessionId: mine, index: 1, done: true })).status, 400);
  } finally {
    await s.close();
  }
});
