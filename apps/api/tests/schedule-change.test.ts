import test from "node:test";
import assert from "node:assert/strict";
import {
  addSchedule, describeAction, describeCadence, listSchedules, resetSchedules, setSchedulePersistence, updateSchedule
} from "../src/services/scheduleStore.js";
import {
  changeScheduleFromRequest, parseChangeScheduleRequest, planScheduleChange, timingOf
} from "../src/services/scheduleChange.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { resetPendingConfirmations } from "../src/services/pendingConfirmation.js";

setSchedulePersistence(false);

// "move my 9am reminder to 10" made a second reminder at 10 and kept the one
// at 9. A schedule is now changed in place - its time, its days, its words or
// its name - and the reply says what it was and what it is.

/** 14 March 2026, 08:00 local. */
const morning = () => new Date(2026, 2, 14, 8, 0, 0, 0);

// ------------------------------------------------------------------ reading the request

test("the ways of asking to move a schedule are read: the schedule, and the new timing", () => {
  const timing = (message: string) => {
    const parsed = parseChangeScheduleRequest(message);
    assert.equal(parsed?.kind, "timing", message);
    return parsed?.kind === "timing" ? { target: parsed.target, ...parsed.timing } : null;
  };
  assert.deepEqual(timing("move my 9am reminder to 10am"), { target: "9am", minuteOfDay: 600 });
  assert.deepEqual(timing("change my water reminder to 8 pm"), { target: "water", minuteOfDay: 1200 });
  assert.deepEqual(timing("reschedule the standup reminder for 9:15 am"), { target: "standup", minuteOfDay: 555 });
  assert.deepEqual(timing("Please move my water reminder to noon."), { target: "water", minuteOfDay: 720 });
  assert.deepEqual(timing("move my water reminder to 14:30"), { target: "water", minuteOfDay: 870 });
  assert.deepEqual(timing("change the backup schedule to every 30 minutes"), { target: "backup", intervalMinutes: 30 });
  assert.deepEqual(timing("make my reminder about the bins every 2 hours"), { target: "the bins", intervalMinutes: 120 });
  assert.deepEqual(timing("make my water reminder weekdays only"), { target: "water", days: "weekdays" });
  assert.deepEqual(timing("make the water reminder every day"), { target: "water", days: "every day" });
  assert.deepEqual(timing("set my water reminder to 7:45 am on weekdays"), { target: "water", days: "weekdays", minuteOfDay: 465 });
});

test("a bare hour is kept bare, to be read against the schedule's own half of the day", () => {
  const parsed = parseChangeScheduleRequest("move my 9am reminder to 10");
  assert.deepEqual(parsed, { kind: "timing", target: "9am", timing: { bare: { hours: 10, minutes: 0 } } });
  const half = parseChangeScheduleRequest("push my water reminder to 11:30");
  assert.deepEqual(half, { kind: "timing", target: "water", timing: { bare: { hours: 11, minutes: 30 } } });
});

test("a schedule named with 'to' in it is told apart from the 'to' before the new time", () => {
  assert.deepEqual(parseChangeScheduleRequest("move my reminder to drink water to 10am"),
    { kind: "timing", target: "drink water", timing: { minuteOfDay: 600 } });
  assert.deepEqual(parseChangeScheduleRequest("move the reminder to go to the gym to 6 pm"),
    { kind: "timing", target: "go to the gym", timing: { minuteOfDay: 1080 } });
});

test("new words and new names are read as typed, capitals and all", () => {
  assert.deepEqual(parseChangeScheduleRequest("Change my water reminder to say Drink GREEN tea"),
    { kind: "words", target: "water", words: "Drink GREEN tea" });
  assert.deepEqual(parseChangeScheduleRequest("change my reminder to drink water to say drink tea"),
    { kind: "words", target: "drink water", words: "drink tea" });
  assert.deepEqual(parseChangeScheduleRequest('rename the water reminder to "Hydrate Now"'),
    { kind: "name", target: "water", name: "Hydrate Now" });
  assert.deepEqual(parseChangeScheduleRequest("change the water reminder's name to Hydrate"),
    { kind: "name", target: "water", name: "Hydrate" });
});

test("a request for a new schedule, or a change to something else, is not read as a change to a schedule", () => {
  for (const message of [
    "set a reminder for 9am to drink water", "set up a daily reminder at 8am to drink water", "make me a reminder every day at 9",
    "make a new reminder every 30 minutes",
    "set another alert for 6pm",
    "change my name to Bob",
    "move the file to documents",
    "change the meeting to 3pm",
    "", 42
  ]) {
    assert.equal(parseChangeScheduleRequest(message), null, String(message));
  }
});

test("timing that leaves words over is not timing", () => {
  assert.equal(timingOf("drink water"), null);
  assert.equal(timingOf("drink water at 10am"), null);
  assert.equal(timingOf("every 30 minutes at 9am"), null, "an interval has no time of day");
  assert.deepEqual(timingOf("10 am on weekdays"), { days: "weekdays", minuteOfDay: 600 });
});

// ------------------------------------------------------------------ working out the change

test("a bare hour is read as whichever of am and pm is nearer the time the schedule has", () => {
  const nineAm = { cadence: { kind: "daily" as const, minuteOfDay: 9 * 60 }, action: { kind: "remind" as const, text: "x" } };
  const ninePm = { ...nineAm, cadence: { kind: "daily" as const, minuteOfDay: 21 * 60 } };
  const ten = { kind: "timing" as const, target: "", timing: { bare: { hours: 10, minutes: 0 } } };
  assert.deepEqual(planScheduleChange(nineAm, ten), { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 600 } } });
  assert.deepEqual(planScheduleChange(ninePm, ten), { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 22 * 60 } } });
  // The nearer reading, on the clock face: "12" for a 9 am reminder is noon, not midnight; "1" for an 11 pm one is 1 am.
  const at = (hours: number) => ({ kind: "timing" as const, target: "", timing: { bare: { hours, minutes: 0 } } });
  assert.deepEqual(planScheduleChange(nineAm, at(12)), { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 12 * 60 } } });
  const elevenPm = { ...nineAm, cadence: { kind: "daily" as const, minuteOfDay: 23 * 60 } };
  assert.deepEqual(planScheduleChange(elevenPm, at(1)), { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 60 } } });
  // "3" for a 9 am reminder is six hours either way: asked, not guessed.
  assert.deepEqual(planScheduleChange(nineAm, at(3)), { ok: false, reason: "needs-half" });
  // An every-30-minutes schedule has no half to read it against: ask rather than guess.
  const every = { ...nineAm, cadence: { kind: "interval" as const, minutes: 30 } };
  assert.deepEqual(planScheduleChange(every, ten), { ok: false, reason: "needs-half" });
});

test("a new time keeps weekdays-only; new days keep the time", () => {
  const weekdays = { cadence: { kind: "daily" as const, minuteOfDay: 8 * 60, weekdaysOnly: true }, action: { kind: "remind" as const, text: "x" } };
  assert.deepEqual(planScheduleChange(weekdays, { kind: "timing", target: "", timing: { minuteOfDay: 9 * 60 } }),
    { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 540, weekdaysOnly: true } } });
  assert.deepEqual(planScheduleChange(weekdays, { kind: "timing", target: "", timing: { days: "every day" } }),
    { ok: true, change: { cadence: { kind: "daily", minuteOfDay: 480 } } });
});

test("a one-time reminder moved to a new time stays on its own day", () => {
  const at = new Date(2026, 2, 20, 15, 0).toISOString();
  const once = { cadence: { kind: "once" as const, at }, action: { kind: "remind" as const, text: "Call the bank" } };
  const plan = planScheduleChange(once, { kind: "timing", target: "", timing: { bare: { hours: 4, minutes: 0 } } }, morning());
  assert.ok(plan.ok);
  const moved = plan.ok && plan.change.cadence?.kind === "once" ? new Date(plan.change.cadence.at) : null;
  assert.equal(moved?.getDate(), 20);
  assert.equal(moved?.getHours(), 16, "4 against a 3 pm reminder is 4 pm");
});

test("new words for an ask stay an ask; for a reminder, stay a reminder", () => {
  const ask = { cadence: { kind: "daily" as const, minuteOfDay: 540 }, action: { kind: "ask" as const, prompt: "old" } };
  assert.deepEqual(planScheduleChange(ask, { kind: "words", target: "", words: "summarise the news" }),
    { ok: true, change: { action: { kind: "ask", prompt: "Summarise the news" } } });
  const remind = { ...ask, action: { kind: "remind" as const, text: "old" } };
  assert.deepEqual(planScheduleChange(remind, { kind: "words", target: "", words: "drink tea" }),
    { ok: true, change: { action: { kind: "remind", text: "Drink tea" } } });
});

// ------------------------------------------------------------------ the store

test("updateSchedule changes the schedule in place: same id, same runs, a fresh next time", () => {
  resetSchedules();
  addSchedule({ id: "w", name: "Water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 9 * 60 }, now: morning() });
  const updated = updateSchedule("w", { cadence: { kind: "daily", minuteOfDay: 10 * 60 } }, morning());
  assert.ok(updated.ok);
  assert.equal(listSchedules().length, 1, "changed, not added");
  assert.equal(updated.ok && describeCadence(updated.before.cadence), "Every day at 9:00 AM");
  assert.equal(updated.ok && describeCadence(updated.schedule.cadence), "Every day at 10:00 AM");
  assert.equal(new Date(listSchedules()[0].nextDueAt).getHours(), 10);
});

test("updateSchedule refuses what is not a schedule, and a one-time moment already gone", () => {
  resetSchedules();
  addSchedule({ id: "w", name: "Water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 540 }, now: morning() });
  assert.deepEqual(updateSchedule("nope", { name: "x" }), { ok: false, reason: "not-found" });
  assert.deepEqual(updateSchedule("w", { name: "   " }), { ok: false, reason: "invalid" });
  assert.deepEqual(updateSchedule("w", { cadence: { kind: "interval", minutes: 0 } }), { ok: false, reason: "invalid" });
  const past = new Date(morning().getTime() - 60_000).toISOString();
  assert.deepEqual(updateSchedule("w", { cadence: { kind: "once", at: past } }, morning()), { ok: false, reason: "in-the-past" });
  assert.equal(describeCadence(listSchedules()[0].cadence), "Every day at 9:00 AM", "left as it was");
});

test("updateSchedule's new words show where the schedule's words are shown", () => {
  resetSchedules();
  addSchedule({ id: "w", name: "Water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 540 }, now: morning() });
  updateSchedule("w", { action: { kind: "remind", text: "Drink tea" } });
  assert.equal(listSchedules()[0].prompt, "Drink tea");
  assert.match(describeAction(listSchedules()[0].action), /Drink tea/);
});

test("changing a schedule to what it already is says so and changes nothing", () => {
  resetSchedules();
  addSchedule({ id: "w", name: "Water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 540 }, now: morning() });
  assert.deepEqual(changeScheduleFromRequest("w", { kind: "timing", target: "water", timing: { minuteOfDay: 540 } }), { ok: false, reason: "unchanged" });
});

// ------------------------------------------------------------------ from chat, against the real store

function chatStore() {
  return {
    listSchedules: () => listSchedules().map((schedule) => ({
      id: schedule.id, name: schedule.name, cadenceLabel: describeCadence(schedule.cadence),
      actionLabel: describeAction(schedule.action), enabled: schedule.enabled
    })),
    removeSchedule: () => false,
    setScheduleEnabled: () => false,
    changeSchedule: changeScheduleFromRequest
  };
}

function seedTwo() {
  resetSchedules();
  resetPendingConfirmations();
  addSchedule({ id: "w", name: "Drink water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 9 * 60 } });
  addSchedule({ id: "b", name: "Nightly backup", prompt: "Run the backup", cadence: { kind: "daily", minuteOfDay: 2 * 60 } });
}

test("from chat: 'move my 9am reminder to 10' moves that one, and there is still only the one", async () => {
  seedTwo();
  const result = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-1", userMessage: "move my 9am reminder to 10", ...chatStore() });
  assert.equal(result.strategy, "schedule");
  assert.equal(result.assistantMessage, 'Moved "Drink water" from every day at 9:00 am to every day at 10:00 am.');
  assert.equal(listSchedules().length, 2, "no second reminder");
  assert.equal(describeCadence(listSchedules().find((schedule) => schedule.id === "w")!.cadence), "Every day at 10:00 AM");
  assert.equal(describeCadence(listSchedules().find((schedule) => schedule.id === "b")!.cadence), "Every day at 2:00 AM", "the other is untouched");
});

test("from chat: new words, a new name, and new days", async () => {
  seedTwo();
  const words = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-2", userMessage: "change my water reminder to say Drink green tea", ...chatStore() });
  assert.equal(words.assistantMessage, '"Drink water" now says "Drink green tea" (it said "Drink water"). It still runs every day at 9:00 am.');
  const name = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-2", userMessage: "rename the backup schedule to Backup at night", ...chatStore() });
  assert.equal(name.assistantMessage, 'Renamed "Nightly backup" to "Backup at night". It still runs every day at 2:00 am.');
  const days = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-2", userMessage: "make the water reminder weekdays only", ...chatStore() });
  assert.equal(days.assistantMessage, 'Moved "Drink water" from every day at 9:00 am to every weekday at 9:00 am.');
});

test("from chat: a name that matches nothing changes nothing and lists what is there", async () => {
  seedTwo();
  const result = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-3", userMessage: "move my grocery reminder to 5pm", ...chatStore() });
  assert.match(result.assistantMessage, /^No schedule matches "grocery", so nothing was changed\./);
  assert.match(result.assistantMessage, /Drink water: Every day at 9:00 AM/);
  assert.equal(describeCadence(listSchedules().find((schedule) => schedule.id === "w")!.cadence), "Every day at 9:00 AM");
});

test("from chat: with nothing set there is nothing to move, and 'set a reminder' is not taken for a change", async () => {
  resetSchedules();
  resetPendingConfirmations();
  const none = await runAssistantOrchestrator({ mode: "general", sessionId: "chg-4", userMessage: "move my water reminder to 10am", ...chatStore() });
  assert.match(none.assistantMessage, /No schedules are set, so there is nothing to change/);
  seedTwo();
  const create = await runAssistantOrchestrator({
    mode: "general", sessionId: "chg-4", userMessage: "set a reminder for 9am to drink water", ...chatStore(),
    complete: async () => "ok"
  } as Parameters<typeof runAssistantOrchestrator>[0]);
  assert.notEqual(create.strategy, "schedule", "a new reminder is not a change to an old one");
});

// ------------------------------------------------------------------ the model's tool

test("change_schedule changes the one named and makes no second one", async () => {
  const { runTool } = await import("../src/services/agentTools.js");
  resetSchedules();
  addSchedule({ id: "w", name: "Drink water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 540, weekdaysOnly: true }, now: morning() });
  const context = { memories: [], knowledge: [], now: () => morning(), request: "push the water reminder back an hour to 10:00" };

  const moved = await runTool({ name: "change_schedule", arguments: { schedule: "Drink water", daily_at: "10:00" } }, context);
  assert.equal(moved.ok, true, moved.content);
  assert.equal(moved.content, 'Changed "Drink water": Every weekday at 9:00 AM is now Every weekday at 10:00 AM. No second schedule was made.');
  assert.equal(listSchedules().length, 1);

  const words = await runTool({ name: "change_schedule", arguments: { schedule: "water", reminder: "Drink tea", new_name: "Tea" } }, context);
  assert.equal(words.ok, true, words.content);
  assert.match(words.content, /^Changed "Tea": renamed from "Drink water"; now .*Drink tea/);

  const every = await runTool({ name: "change_schedule", arguments: { schedule: "tea", weekdays_only: false } }, context);
  assert.match(every.content, /Every weekday at 10:00 AM is now Every day at 10:00 AM/);
});

test("change_schedule refuses what it cannot do, and changes nothing", async () => {
  const { runTool } = await import("../src/services/agentTools.js");
  resetSchedules();
  addSchedule({ id: "w", name: "Drink water", action: { kind: "remind", text: "Drink water" }, cadence: { kind: "daily", minuteOfDay: 540 }, now: morning() });
  addSchedule({ id: "x", name: "Drink more water", action: { kind: "remind", text: "More" }, cadence: { kind: "daily", minuteOfDay: 600 }, now: morning() });
  const context = { memories: [], knowledge: [], now: () => morning() };
  const refusals: Array<[Record<string, unknown>, RegExp]> = [
    [{ schedule: "groceries", daily_at: "10:00" }, /No schedule is called "groceries"/],
    [{ schedule: "water", daily_at: "10:00" }, /Several schedules match "water"/],
    [{ schedule: "Drink water" }, /Say what to change/],
    [{ schedule: "Drink water", daily_at: "25:00" }, /not a 24-hour time/],
    [{ schedule: "Drink water", daily_at: "10:00", every_minutes: "30" }, /Give one of/],
    [{ schedule: "Drink water", reminder: "a", prompt: "b" }, /not both/],
    [{ schedule: "Drink water", at: "2026-03-13 10:00" }, /already passed/]
  ];
  for (const [args, reason] of refusals) {
    const refused = await runTool({ name: "change_schedule", arguments: args }, context);
    assert.equal(refused.ok, false, JSON.stringify(args));
    assert.match(refused.content, reason, JSON.stringify(args));
  }
  assert.deepEqual(listSchedules().map((schedule) => describeCadence(schedule.cadence)), ["Every day at 9:00 AM", "Every day at 10:00 AM"]);
});

test("a request to change a schedule holds the turn to change_schedule, so add_schedule cannot leave two", async () => {
  const { actionAskedFor } = await import("../src/services/requiredAction.js");
  const { asksToChangeASchedule } = await import("../src/services/scheduleChange.js");
  for (const message of [
    "move my water reminder to 10", "reschedule the standup reminder", "push back my 9am reminder by an hour",
    "change the backup schedule so it runs on weekdays", "rename my reminder", "set my water reminder to 7"
  ]) {
    assert.equal(asksToChangeASchedule(message), true, message);
    assert.deepEqual(actionAskedFor(message)?.tools, ["change_schedule"], message);
  }
  for (const message of [
    "set a reminder for 9am to drink water", "remind me every day at 9 to drink water", "make a new alert", "move the file to documents",
    // "set up" and "make me" ask for a new one, whatever follows.
    "set up a daily reminder at 8am to drink water", "set up my reminder for 9am", "make me a reminder for 6pm",
    // A wish, and a pause, are not changes.
    "make sure the reminder goes off at 9", "switch off my reminder at 9"
  ]) {
    assert.equal(parseChangeScheduleRequest(message), null, message);
    assert.equal(asksToChangeASchedule(message), false, message);
  }
});
