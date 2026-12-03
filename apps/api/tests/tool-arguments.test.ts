import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// KNOWN_ISSUES #18: system_status's drive, list_tasks's which and list_events's
// on and which took anything, and a value they could not read was dropped
// without a word - "the D drive" measured another drive, "pending" listed
// everything, "past" listed only what was to come. Against the real stores, in
// a throwaway folder.

const dir = mkdtempSync(path.join(tmpdir(), "trhai-tool-arguments-"));
process.env.ASCEND_WORKSPACE = dir;
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_CALENDAR_FILE = path.join(dir, "calendar.json");

const { runTool } = await import("../src/services/agentTools.js");
const { driveArgument, eventDayWord, eventScopeArgument, taskScopeArgument } = await import("../src/services/toolArguments.js");
const { resetTasks } = await import("../src/services/taskListStore.js");
const { todoAccessFor } = await import("../src/services/todoTools.js");
const { resetCalendar } = await import("../src/services/calendarStore.js");
const { calendarAccessFor } = await import("../src/services/calendarTools.js");

test.after(() => rmSync(dir, { recursive: true, force: true }));

const now = new Date(2026, 10, 5, 12, 0); // Thursday 5 November 2026, noon, local.
const context = (extra: Record<string, unknown> = {}) => ({
  memories: [], knowledge: [], todo: todoAccessFor("arguments"), calendar: calendarAccessFor("arguments"), now: () => now,
  confirmedActions: new Set<string>(), ...extra
}) as never;
const tool = (name: string, args: Record<string, unknown>, extra?: Record<string, unknown>) => runTool({ name, arguments: args }, context(extra));

// ---------------------------------------------------------------- the readings themselves

test("a drive is read in the forms a model writes, and nothing else is taken for one", () => {
  for (const [given, letter] of [
    ["D", "D"], ["d", "D"], ["D:", "D"], ["D:\\", "D"], ["D:/", "D"], ["E:\\games\\saves", "E"], [" c ", "C"],
    ["drive D", "D"], ["Drive d:", "D"], ["the D drive", "D"], ["D drive", "D"], ["the C: drive", "C"], ["disk F", "F"]
  ] as const) {
    assert.deepEqual(driveArgument(given), { ok: true, value: letter }, given);
  }
  for (const left of [undefined, null, "", "   "]) assert.deepEqual(driveArgument(left), { ok: true, value: "" }, String(left));
  for (const wrong of ["DD", "my games drive", "all", "C and D", "/home", "1", 4, true, ["C"], { letter: "C" }]) {
    const read = driveArgument(wrong);
    assert.equal(read.ok, false, JSON.stringify(wrong));
    assert.match(read.ok ? "" : read.reason, /is not a drive\. Give one letter such as C or D/);
  }
});

test("which part of the task list, in a model's words", () => {
  for (const word of ["open", "Open", "pending", "left", "remaining", "todo", "to do", "not done", "outstanding"]) {
    assert.deepEqual(taskScopeArgument(word), { ok: true, value: "open" }, word);
  }
  for (const word of ["done", "completed", "finished", "DONE"]) assert.deepEqual(taskScopeArgument(word), { ok: true, value: "done" }, word);
  for (const word of ["all", "everything", undefined, null, ""]) assert.deepEqual(taskScopeArgument(word), { ok: true, value: "all" }, String(word));
  for (const wrong of ["tomorrow", "urgent", 1, false]) assert.equal(taskScopeArgument(wrong).ok, false, String(wrong));
});

test("which events, in a model's words", () => {
  for (const word of ["upcoming", "coming up", "future", undefined, ""]) {
    assert.deepEqual(eventScopeArgument(word), { ok: true, value: "upcoming" }, String(word));
  }
  for (const word of ["all", "past", "everything", "ALL"]) assert.deepEqual(eventScopeArgument(word), { ok: true, value: "all" }, word);
  for (const wrong of ["today", "work", 7]) assert.equal(eventScopeArgument(wrong).ok, false, String(wrong));
});

test("today, tomorrow and yesterday are days, worked out from now; nothing looser is", () => {
  assert.equal(eventDayWord("today", now), "2026-11-05");
  assert.equal(eventDayWord(" Tomorrow ", now), "2026-11-06");
  assert.equal(eventDayWord("yesterday", now), "2026-11-04");
  // The last day of a month rolls into the next.
  assert.equal(eventDayWord("tomorrow", new Date(2026, 11, 31, 23, 30)), "2027-01-01");
  for (const loose of ["Friday", "next week", "2026-11-06", "", 5, null]) assert.equal(eventDayWord(loose, now), null, String(loose));
});

// ---------------------------------------------------------------- through the tools

test("list_tasks: 'pending' is what is left, and a word it cannot read is said, not taken for all", async () => {
  resetTasks();
  await tool("add_task", { title: "Buy milk" });
  await tool("add_task", { title: "Call the bank" });
  await tool("complete_task", { task: "Buy milk" });

  const left = await tool("list_tasks", { which: "pending" });
  assert.equal(left.ok, true, left.content);
  assert.match(left.content, /Call the bank/);
  assert.doesNotMatch(left.content, /Buy milk/);

  const wrong = await tool("list_tasks", { which: "urgent" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.content, /"urgent" is not a part of the list: which is open, done or all/);
});

test("list_events: 'tomorrow' is a day, 'past' takes in what has passed, and anything else is said", async () => {
  resetCalendar();
  await tool("add_event", { title: "Dentist", at: "2026-11-06 15:00" });
  await tool("add_event", { title: "Vet", at: "2026-11-09 10:00" });

  const tomorrow = await tool("list_events", { on: "tomorrow" });
  assert.equal(tomorrow.ok, true, tomorrow.content);
  assert.match(tomorrow.content, /Dentist/);
  assert.doesNotMatch(tomorrow.content, /Vet/);

  const today = await tool("list_events", { on: "today" });
  assert.equal(today.content, "Nothing is on the calendar on Thu 5 Nov 2026.");

  const everything = await tool("list_events", { which: "past" });
  assert.equal(everything.ok, true);
  assert.match(everything.content, /Dentist[\s\S]*Vet/);

  const wrong = await tool("list_events", { which: "work" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.content, /"work" is not a choice of events/);

  const notADay = await tool("list_events", { on: 20261106 });
  assert.equal(notADay.ok, false);
  assert.match(notADay.content, /on is one day, as YYYY-MM-DD/);

  // A date the calendar's reader cannot read is still refused by it, as before.
  assert.equal((await tool("list_events", { on: "Tuesday" })).ok, false);
});

const readings = async () => ({
  cpu: { model: "Test CPU", cores: 8, speedMhz: 0, fraction: 0.1, detail: "10% across 8 cores", unavailable: null },
  memory: { fraction: 0.5, detail: "8.0 / 16.0 GB", unavailable: null },
  gpu: {
    name: null, fraction: null, detail: "", unavailable: "No NVIDIA GPU detected on this machine.",
    vram: null, temperatureC: null, clockMhz: null, powerWatts: null
  },
  cloud: { services: [], detail: "" },
  disk: { fraction: null, detail: "", unavailable: "x" },
  network: { fraction: null, detail: "", unavailable: "Measuring…", receivedBytesPerSecond: null, sentBytesPerSecond: null },
  uptimeSeconds: 600,
  takenAt: new Date(0).toISOString()
});

test("system_status: a drive it cannot read is refused, never swapped for another drive", async () => {
  const wrong = await tool("system_status", { drive: "my games drive" }, { readTelemetry: readings });
  assert.equal(wrong.ok, false);
  assert.match(wrong.content, /"my games drive" is not a drive\./);
  assert.doesNotMatch(wrong.content, /Drive [A-Z]:|Disk /, "no drive was measured in its place");

  const left = await tool("system_status", {}, { readTelemetry: readings });
  assert.equal(left.ok, true);
  assert.match(left.content, /^Processor: /m);
});

test("system_status: 'the Q drive' is drive Q on Windows - and one that is not there says so", { skip: process.platform !== "win32" }, async () => {
  // Q: is not on the machines this runs on; if it ever is, the reading is real and still Q's.
  const result = await tool("system_status", { drive: "the Q drive" }, { readTelemetry: readings });
  assert.equal(result.ok, true);
  assert.match(result.content, /^Drive Q: /m);
});
