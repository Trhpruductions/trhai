// Changing a schedule from chat: "move my 9am reminder to 10", "make the
// backup every 30 minutes", "change the water reminder to say drink tea",
// "rename my water reminder to hydrate".
//
// Before this there was no way to do it but to cancel the schedule and say it
// all again, and the model, asked to move one, called add_schedule and left
// two: the old time and the new. The schedule is changed in place here, so its
// history of runs stays with it and there is only ever the one.

import { normalizeSpelling } from "./spelling.js";
import { daysAskedFor, timeAskedFor, type DaysAsked } from "./scheduleRequest.js";
import {
  describeCadence, listSchedules, updateSchedule,
  type Cadence, type Schedule, type ScheduleAction, type ScheduleChange
} from "./scheduleStore.js";

/** The new timing a request names. A bare hour ("to 10") keeps the half of the day the schedule is in. */
export type TimingChange = {
  minuteOfDay?: number;
  /** "10", "10:30": no am or pm, so it is read against the schedule's own time. */
  bare?: { hours: number; minutes: number };
  days?: DaysAsked;
  intervalMinutes?: number;
};

export type RequestedScheduleChange =
  | { kind: "timing"; target: string; timing: TimingChange }
  | { kind: "words"; target: string; words: string }
  | { kind: "name"; target: string; name: string };

const changeVerb = /^(?:move|change|reschedule|push|shift|set|make|update|edit|switch|rename|retime|bring forward|bring back|put back) /;
const scheduleNoun = /\b(?:schedules?|reminders?|scheduled (?:tasks?|jobs?|runs?)|recurring (?:tasks?|jobs?)|automations?|alerts?)\b/;
/**
 * What after the verb says this is not a change to a schedule there is: "set a reminder", "make a new alert",
 * "set up", "make me" (another one); "make sure the reminder goes off at 9" (a wish, not a change); "switch off
 * my reminder", "switch it on" (a pause or a resume, which are not this).
 */
const indefinite = /^(?:up\b|me\b|us\b|sure\b|off\b|on\b|it (?:off|on)\b|(?:a|an|another|one|new|some)\b)/;

/** Where the new timing or words start: "... to 10am", "... for 9:15", "... at noon", "... so it says ...". */
const wordsLead = /\s+(?:to say|so (?:that )?it says|so (?:that )?it reads|to read|to tell me(?: to)?|saying)\s+/g;
const timingLead = /\s+(?:to|for|at|until|till|by|on|into|onto)\s+/g;

/** "on weekdays only", "every day", "every 30 minutes" at the very end, with no "to" before it. */
const trailingTiming = /\s+((?:only\s+)?(?:on\s+)?(?:week\s?days?|work\s?days?)(?:\s+only)?|every\s*day|daily|each day|every\s+\d+\s*(?:minutes?|mins?|hours?|hrs?)|every\s+(?:hour|half hour))$/;

/** The schedule's name, with the article and one trailing noun dropped - the same reading cancel uses. */
function targetOf(text: string): string {
  const bare = text.trim().replace(/^(?:my |the |that |this )+/, "").trim();
  const leadIn = bare.match(/^(?:schedules?|reminders?|automations?|alerts?) (?:to |for |about |that |called |named |saying |on )(.+)$/);
  if (leadIn) return leadIn[1].trim();
  return bare.replace(/(?:^|\s+)(?:schedules?|reminders?|scheduled (?:tasks?|jobs?|runs?)|recurring (?:tasks?|jobs?)|automations?|alerts?)$/, "").trim();
}

/**
 * Only timing, nothing else: "10am", "9:15", "noon", "weekdays only", "every
 * 30 minutes", "10 am on weekdays". Anything left over - "drink water" in
 * "my reminder to drink water" - means this is not the timing part, and null.
 */
export function timingOf(tail: string): TimingChange | null {
  let rest = ` ${tail.trim().toLowerCase()} `;
  const timing: TimingChange = {};

  const every = /\bevery\s+(\d+)\s*(minutes?|mins?|hours?|hrs?)\b/.exec(rest);
  const everyHour = /\bevery\s+(?:hour|half hour)\b/.exec(rest);
  if (every) {
    const minutes = Number(every[1]) * (every[2].startsWith("h") ? 60 : 1);
    if (minutes < 1 || minutes > 24 * 60) return null;
    timing.intervalMinutes = minutes;
    rest = rest.replace(every[0], " ");
  } else if (everyHour) {
    timing.intervalMinutes = everyHour[0].includes("half") ? 30 : 60;
    rest = rest.replace(everyHour[0], " ");
  }

  const days = daysAskedFor(rest);
  if (days) timing.days = days;
  rest = rest
    .replace(/\b(?:except|excluding|not\s+on|but\s+not|skip(?:ping)?)\s+(?:the\s+)?weekends?\b/g, " ")
    .replace(/\b(?:monday\s+(?:through|thru|to|-)\s+friday|mon(?:day)?\s*-\s*fri(?:day)?)\b/g, " ")
    .replace(/\b(?:every|each)\s*(?:single\s+)?(?:day|weekday|work\s?day)\b|\beveryday\b|\bdaily\b/g, " ")
    .replace(/\b(?:week\s?days?|work\s?days?)\b/g, " ")
    .replace(/\b(?:(?:7|seven)\s+days\s+a\s+week)\b/g, " ");

  const at = timeAskedFor(rest);
  if (at !== null) {
    timing.minuteOfDay = at;
    rest = rest
      .replace(/\b\d{1,2}(?::[0-5]\d)?\s*[ap]\.?\s*m\b\.?/g, " ")
      .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g, " ")
      .replace(/\b(?:noon|midday|midnight)\b/g, " ");
    // A 24-hour time is exact; "10:30" with no am/pm and an hour of 12 or
    // under is as bare as "10", and is read against the schedule's own half.
    const clock = /^\s*(?:at\s+)?(\d{1,2}):([0-5]\d)\s*$/.exec(tail.trim().toLowerCase().replace(/\b(?:every\s*day|daily|on\s+week\s?days?|week\s?days?|only)\b/g, " ").trim());
    if (clock && Number(clock[1]) >= 1 && Number(clock[1]) <= 12) {
      delete timing.minuteOfDay;
      timing.bare = { hours: Number(clock[1]), minutes: Number(clock[2]) };
    }
  } else {
    const bare = /(?:^|\s)(?:at\s+)?(\d{1,2})(?:\s+o'?clock)?(?=\s|$)/.exec(rest);
    if (bare && Number(bare[1]) >= 1 && Number(bare[1]) <= 12) {
      timing.bare = { hours: Number(bare[1]), minutes: 0 };
      rest = rest.replace(bare[0], " ");
    }
  }

  const left = rest.replace(/\b(?:at|on|only|instead|then|and|the|from now on|o'?clock|starting (?:now|today))\b/g, " ").trim();
  if (left.length > 0) return null;
  if (timing.minuteOfDay === undefined && !timing.bare && !timing.days && timing.intervalMinutes === undefined) return null;
  if (timing.intervalMinutes !== undefined && (timing.minuteOfDay !== undefined || timing.bare || timing.days)) return null;
  return timing;
}

/** The request, lower-cased and stripped of "please" and end punctuation, as the other schedule requests are. */
function plain(message: unknown): string | null {
  if (typeof message !== "string") return null;
  const text = normalizeSpelling(message.trim().toLowerCase())
    .replace(/^(?:please |could you |can you |would you |will you |hey |ok |okay )+/, "")
    .replace(/\s+please$/, "")
    .replace(/[.!?\s]+$/, "")
    .trim();
  return text.length > 0 ? text : null;
}

/**
 * Every place `pattern` starts in `text`, first first. The first split whose
 * tail is all timing wins, so "to 7:45 am on weekdays" is read whole, and a
 * name holding "to" ("my reminder to drink water to 10am") is passed over
 * because "drink water to 10am" is not all timing.
 */
function splitsOf(text: string, pattern: RegExp): Array<{ head: string; tail: string }> {
  const found: Array<{ head: string; tail: string }> = [];
  for (const match of text.matchAll(pattern)) {
    found.push({ head: text.slice(0, match.index), tail: text.slice((match.index ?? 0) + match[0].length) });
  }
  return found;
}

/** The same words as the user typed them, capitals and all, when they can be found; lower-case otherwise. */
function asTyped(original: string, lower: string): string {
  const at = original.toLowerCase().lastIndexOf(lower);
  return at >= 0 ? original.slice(at, at + lower.length) : lower;
}

const unquote = (value: string) => value.trim().replace(/^["'“‘]|["'”’]$/g, "").trim();

/**
 * "move my 9am reminder to 10am" and the other ways of asking for a schedule
 * to be changed - or null when the message is not that. A schedule must be
 * named as one already there ("my", "the"); "set a reminder for 9" is a new one.
 */
export function parseChangeScheduleRequest(message: unknown): RequestedScheduleChange | null {
  const text = plain(message);
  if (!text) return null;
  const verb = changeVerb.exec(text);
  if (!verb) return null;
  const afterVerb = text.slice(verb[0].length).trim();
  if (indefinite.test(afterVerb)) return null;

  const named = (head: string) => scheduleNoun.test(head) ? targetOf(head) : null;

  const original = String(message).trim().replace(/[.!?\s]+$/, "");

  if (verb[0].trim() === "rename") {
    const split = splitsOf(afterVerb, /\s+(?:to|as)\s+/g).at(-1);
    if (!split) return null;
    const target = named(split.head);
    const name = unquote(asTyped(original, split.tail));
    return target !== null && name ? { kind: "name", target, name } : null;
  }

  // "... to say drink tea": new words. Checked before timing, since the words may hold a time.
  for (const { head, tail } of splitsOf(afterVerb, wordsLead)) {
    const target = named(head);
    const words = unquote(asTyped(original, tail));
    if (target !== null && words) return { kind: "words", target, words };
  }

  // "... called hydrate", "... name to hydrate": a new name.
  const nameChange = /^(.+?)\s+(?:name|title)\s+to\s+(.+)$/.exec(afterVerb) ?? /^(.+?)\s+(?:to be called|to be named)\s+(.+)$/.exec(afterVerb);
  if (nameChange) {
    const target = named(nameChange[1].replace(/'s$/, ""));
    const name = unquote(asTyped(original, nameChange[2]));
    if (target !== null && name) return { kind: "name", target, name };
  }

  for (const { head, tail } of splitsOf(afterVerb, timingLead)) {
    const timing = timingOf(tail);
    const target = timing ? named(head) : null;
    if (timing && target !== null) return { kind: "timing", target, timing };
  }

  const trailing = trailingTiming.exec(afterVerb);
  if (trailing) {
    const head = afterVerb.slice(0, trailing.index);
    const timing = timingOf(trailing[1]);
    const target = timing ? named(head) : null;
    if (timing && target !== null) return { kind: "timing", target, timing };
  }
  return null;
}

/** Minutes after midnight, local, of a once-schedule's moment. */
function localMinute(at: string): number {
  const when = new Date(at);
  return when.getHours() * 60 + when.getMinutes();
}

/**
 * "10" said of a 9 am reminder is 10 am; of a 9 pm one, 10 pm; "12" of a 9 am
 * one is noon. Whichever of the two readings is nearer the time it has now, on
 * the clock face; null when both are as near ("3" for a 9 am reminder), which
 * is asked about rather than guessed.
 */
function resolveBare(bare: { hours: number; minutes: number }, reference: number): number | null {
  const morning = (bare.hours % 12) * 60 + bare.minutes;
  const evening = morning + 12 * 60;
  const apart = (minute: number) => {
    const gap = Math.abs(minute - reference);
    return Math.min(gap, 24 * 60 - gap);
  };
  if (apart(morning) === apart(evening)) return null;
  return apart(morning) < apart(evening) ? morning : evening;
}

export type ScheduleChangePlan =
  | { ok: true; change: ScheduleChange }
  | { ok: false; reason: "needs-time" | "needs-half" };

/** The new cadence or action, worked out from the schedule as it is and what the request names. */
export function planScheduleChange(current: Pick<Schedule, "cadence" | "action">, requested: RequestedScheduleChange, now = new Date()): ScheduleChangePlan {
  if (requested.kind === "name") return { ok: true, change: { name: requested.name } };
  if (requested.kind === "words") {
    const words = requested.words.charAt(0).toUpperCase() + requested.words.slice(1);
    const action: ScheduleAction = current.action.kind === "ask" ? { kind: "ask", prompt: words } : { kind: "remind", text: words };
    return { ok: true, change: { action } };
  }

  const timing = requested.timing;
  if (timing.intervalMinutes !== undefined) return { ok: true, change: { cadence: { kind: "interval", minutes: timing.intervalMinutes } } };

  const cadence = current.cadence;
  const reference = cadence.kind === "daily" ? cadence.minuteOfDay : cadence.kind === "once" ? localMinute(cadence.at) : null;
  let minute = timing.minuteOfDay;
  if (minute === undefined && timing.bare) {
    // 13 and over cannot be bare (it would have been read as 24-hour); 1-12 is read as am or pm by resolveBare.
    const resolved = reference === null ? null : resolveBare(timing.bare, reference);
    if (resolved === null) return { ok: false, reason: "needs-half" };
    minute = resolved;
  }

  if (cadence.kind === "once" && !timing.days) {
    if (minute === undefined) return { ok: false, reason: "needs-time" };
    const at = new Date(cadence.at);
    // Moved within its own day; a one-time reminder whose day is already over moves to today.
    const day = at.getTime() < now.getTime() ? new Date(now) : at;
    const moved = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minute / 60), minute % 60);
    return { ok: true, change: { cadence: { kind: "once", at: moved.toISOString() } } };
  }

  const minuteOfDay = minute ?? reference;
  if (minuteOfDay === null || minuteOfDay === undefined) return { ok: false, reason: "needs-time" };
  const weekdaysOnly = timing.days ? timing.days === "weekdays" : cadence.kind === "daily" ? cadence.weekdaysOnly === true : false;
  const next: Cadence = weekdaysOnly ? { kind: "daily", minuteOfDay, weekdaysOnly: true } : { kind: "daily", minuteOfDay };
  return { ok: true, change: { cadence: next } };
}

export type ScheduleChangeOutcome =
  | { ok: true; name: string; before: { name: string; cadenceLabel: string; words: string }; after: { name: string; cadenceLabel: string; words: string } }
  | { ok: false; reason: "not-found" | "invalid" | "in-the-past" | "needs-time" | "needs-half" | "unchanged" };

function wordsOf(schedule: Schedule): string {
  return schedule.action.kind === "ask" ? schedule.action.prompt : schedule.action.kind === "remind" ? schedule.action.text : "";
}

/** Plans the change against the stored schedule and makes it. The orchestrator's way in. */
export function changeScheduleFromRequest(id: string, requested: RequestedScheduleChange, now = new Date()): ScheduleChangeOutcome {
  const current = listSchedules().find((schedule) => schedule.id === id);
  if (!current) return { ok: false, reason: "not-found" };
  const plan = planScheduleChange(current, requested, now);
  if (!plan.ok) return plan;

  const same = (plan.change.cadence && JSON.stringify(plan.change.cadence) === JSON.stringify(current.cadence))
    || (plan.change.name !== undefined && plan.change.name.trim() === current.name)
    || (plan.change.action && JSON.stringify(plan.change.action) === JSON.stringify(current.action));
  if (same) return { ok: false, reason: "unchanged" };

  const updated = updateSchedule(id, plan.change, now);
  if (!updated.ok) return updated;
  const view = (schedule: Schedule) => ({ name: schedule.name, cadenceLabel: describeCadence(schedule.cadence), words: wordsOf(schedule) });
  return { ok: true, name: updated.schedule.name, before: view(updated.before), after: view(updated.schedule) };
}

/**
 * Whether a request asks for a schedule already there to be changed - worded
 * any way, so the model's turn is held to change_schedule and cannot answer
 * it with add_schedule and leave two.
 */
export function asksToChangeASchedule(message: string): boolean {
  const text = plain(message);
  if (!text) return false;
  const verb = /^(?:move|change|reschedule|push|shift|update|edit|rename|retime|switch|bring forward|bring back|put back|set|make) /.exec(text);
  if (!verb) return false;
  const afterVerb = text.slice(verb[0].length);
  if (indefinite.test(afterVerb) || !scheduleNoun.test(afterVerb)) return false;
  // "set my reminder" and "make my reminder" only with something after them to change it to.
  return !/^(?:set|make) $/.test(verb[0]) || /\s(?:to|for|at|every|on|daily|weekdays?)\b/.test(afterVerb);
}

/** The schedule a model names, by its name or its words: exactly, or the one it alone contains. */
export function findNamedSchedule(words: string): { ok: true; schedule: Schedule } | { ok: false; content: string } {
  const all = listSchedules();
  const needle = words.trim().toLowerCase();
  const listed = () => all.map((schedule) => `- ${schedule.name}: ${describeCadence(schedule.cadence)}`).join("\n");
  if (all.length === 0) return { ok: false, content: "No schedules are set, so there is nothing to change." };
  if (!needle) return { ok: false, content: `Say which schedule to change, by name. The schedules:\n${listed()}` };
  const exact = all.filter((schedule) => schedule.name.trim().toLowerCase() === needle);
  if (exact.length === 1) return { ok: true, schedule: exact[0] };
  const contains = all.filter((schedule) =>
    `${schedule.name} ${wordsOf(schedule)} ${describeCadence(schedule.cadence)}`.toLowerCase().includes(needle));
  if (contains.length === 1) return { ok: true, schedule: contains[0] };
  if (contains.length > 1) {
    return { ok: false, content: `Several schedules match "${words}", so nothing was changed. Name one exactly:\n${contains.map((schedule) => `- ${schedule.name}: ${describeCadence(schedule.cadence)}`).join("\n")}` };
  }
  return { ok: false, content: `No schedule is called "${words}", so nothing was changed. The schedules:\n${listed()}` };
}
