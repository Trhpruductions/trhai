import test from "node:test";
import assert from "node:assert/strict";
import { pausedCount, upcomingRows } from "../src/lib/upcoming.js";

const now = Date.parse("2026-12-28T12:00:00.000Z");

test("switched-on schedules are listed soonest first, one without a time last", () => {
  const rows = upcomingRows([
    { id: "later", enabled: true, nextDueAt: "2026-12-29T12:00:00.000Z" },
    { id: "untimed", enabled: true },
    { id: "off", enabled: false, nextDueAt: "2026-12-28T12:01:00.000Z" },
    { id: "soon", name: "Stretch", enabled: true, nextDueAt: "2026-12-28T12:30:00.000Z", cadenceLabel: "Every day" }
  ], now);
  assert.deepEqual(rows.map((row) => row.id), ["soon", "later", "untimed"]);
  assert.deepEqual([rows[0].name, rows[0].note, rows[0].chip, rows[1].chip, rows[2].chip], ["Stretch", "Every day", "in 30 min", "in 1 d", ""]);
});

test("a run in progress and a run that went wrong are both said", () => {
  const [running, failed] = upcomingRows([
    { id: "a", enabled: true, running: true, nextDueAt: "2026-12-28T12:00:00.000Z" },
    { id: "b", enabled: true, lastStatus: "failed", cadenceLabel: "Every hour", nextDueAt: "2026-12-28T13:00:00.000Z" }
  ], now);
  assert.deepEqual([running.chip, running.tone], ["Running", "ok"]);
  assert.deepEqual([failed.note, failed.tone], ["Every hour · last run failed", "warn"]);
});

test("the switched-off ones are counted", () => {
  assert.equal(pausedCount([{ id: "a", enabled: false }, { id: "b", enabled: true }]), 1);
});
