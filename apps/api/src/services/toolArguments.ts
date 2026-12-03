// Checking what the model passed to the three reading tools that used to take
// anything: system_status's drive, list_tasks's which, list_events's on and
// which (KNOWN_ISSUES #18).
//
// Before, a value they could not read was dropped without a word: "the D
// drive" measured the workspace's drive and the reply called it D, "pending"
// listed every task, "past" listed only what was still to come. Each reading
// here either understands the value - in the forms a model actually writes -
// or says what it could not read and what it takes, so the model can ask again.
// A value left out is not an error: each has a default.

import type { TaskScope } from "./todoTools.js";
import { localDay } from "./dayWords.js";

export type Read<T> = { ok: true; value: T } | { ok: false; reason: string };

const absent = (value: unknown) => value === undefined || value === null
  || (typeof value === "string" && value.trim() === "");

/** A short, quoted echo of what was given, for a reason. */
const echo = (value: unknown) => JSON.stringify(typeof value === "string" ? value.trim().slice(0, 40) : value);

/**
 * A drive letter, upper case, or "" when none was given (the workspace's drive).
 * Takes "D", "d:", "D:\", "D:\games", "drive D", "the D drive", "D drive".
 */
export function driveArgument(value: unknown): Read<string> {
  if (absent(value)) return { ok: true, value: "" };
  const text = typeof value === "string" ? value.trim() : "";
  const found = /^([a-z])(?::(?:[\\/].*)?)?$/i.exec(text)
    ?? /^(?:the\s+)?(?:drive|disk)\s+([a-z]):?$/i.exec(text)
    ?? /^(?:the\s+)?([a-z]):?\s+(?:drive|disk)$/i.exec(text);
  if (found) return { ok: true, value: found[1].toUpperCase() };
  return {
    ok: false,
    reason: `${echo(value)} is not a drive. Give one letter such as C or D, or leave drive out for the drive the workspace is on. Nothing was read.`
  };
}

const taskScopes: Record<string, TaskScope> = {
  open: "open", left: "open", remaining: "open", pending: "open", todo: "open", "to do": "open", undone: "open",
  "not done": "open", unfinished: "open", incomplete: "open", outstanding: "open", active: "open",
  done: "done", finished: "done", completed: "done", complete: "done", ticked: "done", closed: "done",
  all: "all", everything: "all", both: "all", any: "all"
};

/** list_tasks's which: open, done or all (the default). */
export function taskScopeArgument(value: unknown): Read<TaskScope> {
  if (absent(value)) return { ok: true, value: "all" };
  const scope = typeof value === "string" ? taskScopes[value.trim().toLowerCase()] : undefined;
  if (scope) return { ok: true, value: scope };
  return { ok: false, reason: `${echo(value)} is not a part of the list: which is open, done or all (or leave it out for all). Nothing was listed.` };
}

const eventScopes: Record<string, "upcoming" | "all"> = {
  upcoming: "upcoming", "coming up": "upcoming", future: "upcoming", next: "upcoming", soon: "upcoming", ahead: "upcoming",
  all: "all", everything: "all", past: "all", passed: "all", previous: "all", history: "all", any: "all"
};

/** list_events's which: upcoming (the default) or all, which takes in what has passed. */
export function eventScopeArgument(value: unknown): Read<"upcoming" | "all"> {
  if (absent(value)) return { ok: true, value: "upcoming" };
  const scope = typeof value === "string" ? eventScopes[value.trim().toLowerCase()] : undefined;
  if (scope) return { ok: true, value: scope };
  return { ok: false, reason: `${echo(value)} is not a choice of events: which is upcoming or all (or leave it out for upcoming). Nothing was listed.` };
}

const dayOffsets: Record<string, number> = { today: 0, tonight: 0, tomorrow: 1, yesterday: -1 };

/**
 * list_events's on, as YYYY-MM-DD, or null when it was left out. "today",
 * "tomorrow" and "yesterday" are worked out here from `now`: a model asked
 * "what's on today?" sends the word as often as the date. Anything else is
 * left to the calendar's own date reader, which says what it takes.
 */
export function eventDayWord(value: unknown, now: Date): string | null {
  if (typeof value !== "string") return null;
  const offset = dayOffsets[value.trim().toLowerCase()];
  if (offset === undefined) return null;
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return localDay(day);
}

/** Whether a value was given at all - "on": "" and "on": null are left out. */
export const given = (value: unknown) => !absent(value);
