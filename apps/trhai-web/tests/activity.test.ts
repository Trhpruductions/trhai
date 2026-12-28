import test from "node:test";
import assert from "node:assert/strict";
import {
  activitySummary, durationWords, earlierRows, entryDetail, entryTitle, filterActivity, groupByDay, outcomeChip, plainToolName, type ActivityEntry
} from "../src/lib/activity.js";
import { filterSections } from "../src/lib/settings.js";

// Settings > Activity: how what AETHQORIN did is put into words.

const titles = { read_file: "Read a file", forget: "Forget a memory", run_command: "Run a command" };

test("an entry is named by the tool's title, or by what was asked when it was held or answered", () => {
  assert.equal(entryTitle({ at: "", tool: "read_file", outcome: "ran" }, titles), "Read a file");
  assert.equal(entryTitle({ at: "", tool: "forget", outcome: "held", action: "Forget this saved memory" }, titles), "Forget this saved memory");
  assert.equal(entryTitle({ at: "", tool: "forget", outcome: "approved", action: "Forget this saved memory" }, titles), "Forget this saved memory");
  // A tool the catalogue no longer lists still reads as words.
  assert.equal(entryTitle({ at: "", tool: "git_status", outcome: "ran" }, titles), "Git status");
  assert.equal(plainToolName("make_picture"), "Make picture");
});

test("the detail line names the tool behind an action, how long a run took, and an unwatched run", () => {
  assert.equal(entryDetail({ at: "", tool: "forget", outcome: "declined", action: "Forget this saved memory" }, titles), "Forget a memory");
  assert.equal(entryDetail({ at: "", tool: "read_file", outcome: "ran", durationMs: 40 }, titles), "under a second");
  assert.equal(entryDetail({ at: "", tool: "run_command", outcome: "no-result", durationMs: 12_400, unattended: true }, titles),
    "12 seconds · on a schedule, with nobody watching");
  assert.equal(durationWords(150_000), "3 minutes");
  assert.equal(durationWords(1_000), "1 second");
});

test("every outcome has words and a colour, and a held action stands out", () => {
  assert.deepEqual(outcomeChip({ at: "", tool: "x", outcome: "held" }), { words: "Asked you first", tone: "warn" });
  assert.equal(outcomeChip({ at: "", tool: "x", outcome: "approved" }).words, "You said yes");
  assert.equal(outcomeChip({ at: "", tool: "x", outcome: "declined" }).words, "You said no");
  assert.equal(outcomeChip({ at: "", tool: "x", outcome: "ran" }).tone, "ok");
});

test("filters keep what asked first, or what ran on a schedule", () => {
  const entries: ActivityEntry[] = [
    { at: "2026-12-03T10:00:00Z", tool: "read_file", outcome: "ran" },
    { at: "2026-12-03T09:00:00Z", tool: "forget", outcome: "held", action: "Forget this saved memory" },
    { at: "2026-12-03T08:00:00Z", tool: "forget", outcome: "declined", action: "Forget this saved memory" },
    { at: "2026-12-03T07:00:00Z", tool: "web_search", outcome: "ran", unattended: true }
  ];
  assert.equal(filterActivity(entries, "all").length, 4);
  assert.deepEqual(filterActivity(entries, "asked").map((entry) => entry.outcome), ["held", "declined"]);
  assert.deepEqual(filterActivity(entries, "schedules").map((entry) => entry.tool), ["web_search"]);
  assert.equal(activitySummary(entries), "2 tool runs, 1 action held for your yes.");
  // Seen live: "0 tool runs, 1 held for your yes." - a count of nothing is left out.
  assert.equal(activitySummary(entries.slice(1, 2)), "1 action held for your yes.");
  assert.equal(activitySummary(entries.slice(2, 3)), "1 answer to held actions.");
  assert.match(activitySummary([]), /^Nothing yet/);
});

test("entries are grouped by the local day: today, yesterday, then the date", () => {
  const now = new Date(2026, 11, 3, 15, 0);
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();
  const groups = groupByDay([
    { at: at(3, 14), tool: "a", outcome: "ran" },
    { at: at(3, 9), tool: "b", outcome: "ran" },
    { at: at(2, 23), tool: "c", outcome: "ran" },
    { at: at(1, 8), tool: "d", outcome: "ran" },
    { at: "not a time", tool: "e", outcome: "ran" }
  ], now);
  assert.deepEqual(groups.map((group) => [group.day === "Today" || group.day === "Yesterday" ? group.day : "date", group.entries.length]),
    [["Today", 2], ["Yesterday", 1], ["date", 1]]);
});

test("Settings finds the record by what people call it", () => {
  assert.ok(filterSections("activity").some((section) => section.id === "activity"));
  assert.ok(filterSections("history").some((section) => section.id === "activity"));
  assert.ok(filterSections("declined").some((section) => section.id === "activity"));
});

test("Home lists only what happened before this window opened, and dates anything not from today", () => {
  const now = new Date(2026, 11, 28, 15, 0, 0);
  const openedAt = new Date(2026, 11, 28, 14, 0, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5, 0).toISOString();
  const entries = [
    { at: at(28, 14), tool: "read_file", outcome: "ran" as const },
    { at: at(28, 9), tool: "read_file", outcome: "held" as const, action: "Delete this file" },
    { at: at(27, 22), tool: "list_files", outcome: "declined" as const }
  ];
  const rows = earlierRows(entries, { read_file: "Read a file" }, openedAt, 6, now);
  assert.deepEqual(rows.map((row) => [row.outcome, row.tone, row.text]), [
    ["ASKED YOU FIRST", "warn", "Delete this file"],
    ["YOU SAID NO", "info", "List files"]
  ]);
  assert.ok(!rows[0].when.includes("27") && rows[1].when.includes("27"), `dated wrongly: ${rows.map((row) => row.when)}`);
  assert.equal(earlierRows(entries, {}, openedAt, 1, now).length, 1);
});
