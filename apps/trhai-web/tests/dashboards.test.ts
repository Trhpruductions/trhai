import test from "node:test";
import assert from "node:assert/strict";
import { barShares, daysUntil, dueWords, gradeChoices, hoursWords, invoiceBadge, money, moneyShort, monthShort, ringDash } from "../src/lib/dashboards";

test("money reads the way the assistant says it", () => {
  assert.equal(money(0), "$0.00");
  assert.equal(money(123450), "$1,234.50");
  assert.equal(money(-2000), "-$20.00");
  assert.equal(money(100000000), "$1,000,000.00");
  assert.equal(moneyShort(45000), "$450");
  assert.equal(moneyShort(120000), "$1.2k");
  assert.equal(moneyShort(100000), "$1k");
  assert.equal(moneyShort(250000000), "$2.5M");
  assert.equal(moneyShort(-120000), "-$1.2k");
});

test("months, hours and chart bars", () => {
  assert.equal(monthShort("2026-12"), "Dec");
  assert.equal(monthShort("2027-01"), "Jan");
  assert.equal(hoursWords(150), "2h 30m");
  assert.equal(hoursWords(120), "2h");
  assert.equal(hoursWords(45), "45m");
  assert.equal(hoursWords(0), "0m");
  assert.deepEqual(barShares([0, 50, 100]), [0, 0.5, 1]);
  assert.deepEqual(barShares([0, 0, 0]), [0, 0, 0], "an empty chart draws nothing");
  assert.deepEqual(barShares([]), []);
});

test("dates in words", () => {
  assert.equal(daysUntil("2026-12-15", "2026-12-10"), 5);
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  assert.equal(dueWords("2026-12-10", "2026-12-10"), "today");
  assert.equal(dueWords("2026-12-11", "2026-12-10"), "tomorrow");
  assert.equal(dueWords("2026-12-09", "2026-12-10"), "yesterday");
  assert.equal(dueWords("2026-12-22", "2026-12-10"), "in 12 days");
  assert.equal(dueWords("2026-12-01", "2026-12-10"), "9 days ago");
});

test("an invoice's badge: overdue wins, quotes are not 'open'", () => {
  assert.deepEqual(invoiceBadge({ status: "open", overdue: true, kind: "invoice" }), { label: "Overdue", tone: "danger" });
  assert.deepEqual(invoiceBadge({ status: "paid", overdue: false, kind: "invoice" }), { label: "Paid", tone: "ok" });
  assert.deepEqual(invoiceBadge({ status: "open", overdue: false, kind: "invoice" }), { label: "Open", tone: "warn" });
  assert.deepEqual(invoiceBadge({ status: "open", overdue: false, kind: "quote" }), { label: "Quote sent", tone: "accent" });
  assert.equal(invoiceBadge({ status: "void", overdue: false, kind: "invoice" }).tone, "muted");
});

test("a progress ring draws the right share of the circle, and never more or less", () => {
  const circumference = 2 * Math.PI * 20;
  const [drawn, rest] = ringDash(25, 20).split(" ").map(Number);
  assert.ok(Math.abs(drawn - circumference / 4) < 0.02);
  assert.ok(Math.abs(drawn + rest - circumference) < 0.02);
  assert.equal(Number(ringDash(0, 20).split(" ")[0]), 0);
  assert.ok(Math.abs(Number(ringDash(100, 20).split(" ")[0]) - circumference) < 0.02);
  assert.equal(ringDash(250, 20), ringDash(100, 20));
  assert.equal(ringDash(-5, 20), ringDash(0, 20));
});

test("the four grades are keys 1 to 4, in the order the service knows them", () => {
  assert.deepEqual(gradeChoices.map((g) => g.grade), ["again", "hard", "good", "easy"]);
  assert.deepEqual(gradeChoices.map((g) => g.key), ["1", "2", "3", "4"]);
});
