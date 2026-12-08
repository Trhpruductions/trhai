import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { createMonthlyArchive } from "./monthlyArchive.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";

// Scheduled work, and the arithmetic that decides when it is due.
//
// The whole point of this file is that a schedule on screen means something.
// A panel that says "Every day at 9:00 AM" while nothing runs at nine is the
// simulated signal this codebase refuses everywhere else, so the timing lives
// here as pure functions that can be tested against a fixed clock, and the
// thing that actually fires them lives in scheduler.ts.
//
// Local time throughout, deliberately. This is an app running on one person's
// machine; "nine in the morning" means nine where they are, and converting to
// UTC would make a daily schedule drift across a daylight-saving boundary.

export type Cadence =
  /**
   * Once a day at a time of day. `weekdaysOnly` skips Saturday and Sunday:
   * "every weekday at 8am ask me whether the build passed" was saved as
   * every day, and the reply said so, which is honest and not what was
   * asked. Absent on schedules written before the flag existed, which means
   * every day, as they always did.
   */
  | { kind: "daily"; minuteOfDay: number; weekdaysOnly?: boolean }
  | { kind: "interval"; minutes: number }
  /**
   * Once, at a date and time - "remind me at three to call the bank". `at` is the
   * instant, as ISO. After it has fired, or was missed, the schedule is switched off
   * and stays on the list, so it is seen to have happened; it cannot be turned on
   * again once its moment has passed.
   */
  | { kind: "once"; at: string };

export type ScheduleRunStatus = "ok" | "failed" | "missed" | "interrupted";

/**
 * What a schedule does when it fires.
 *
 * "ask" puts a question to the assistant; "flow" runs the saved automation
 * flow. Kept as a tagged union rather than a nullable flow id because the two
 * are genuinely different actions, and a field that is sometimes a prompt and
 * sometimes not is how a store starts lying about its own contents.
 */
export type ScheduleAction =
  | { kind: "ask"; prompt: string }
  | { kind: "flow" }
  /**
   * The words themselves, shown when it fires; nothing is asked of a model.
   * "Remind me to drink water" needs no answer, and a model asked to produce
   * one at nine every morning is slow, and sometimes wrong, for nothing.
   */
  | { kind: "remind"; text: string };

export function isScheduleAction(value: unknown): value is ScheduleAction {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown; prompt?: unknown; text?: unknown };
  if (candidate.kind === "flow") return true;
  if (candidate.kind === "remind") return typeof candidate.text === "string" && candidate.text.trim().length > 0;
  return candidate.kind === "ask" && typeof candidate.prompt === "string" && candidate.prompt.trim().length > 0;
}

/** What the interface calls this action. */
export function describeAction(action: ScheduleAction): string {
  if (action.kind === "flow") return "Runs the saved flow";
  if (action.kind === "remind") return `Reminds you: “${action.text}”`;
  return `Asks: “${action.prompt}”`;
}

export type Schedule = {
  id: string;
  name: string;
  /**
   * What to ask when the action is "ask". Retained alongside `action` so a
   * schedule written before actions existed still loads — see loadFromDisk,
   * which fills the action in from it.
   */
  prompt: string;
  action: ScheduleAction;
  cadence: Cadence;
  enabled: boolean;
  createdAt: string;
  /** ISO time this is next expected to run. */
  nextDueAt: string;
  lastRunAt: string | null;
  lastStatus: ScheduleRunStatus | null;
  /** A short account of the last run — the reply's opening, or the failure. */
  lastDetail: string | null;
};

/**
 * One run of a schedule, as it went.
 *
 * lastStatus and lastDetail say how the latest run went and nothing about the
 * one before, so a schedule that failed on Tuesday and worked on Wednesday
 * looked as if it had always worked. These are each run in turn.
 */
export type ScheduleRun = {
  /** When it started; for a missed run, when it was due. */
  at: string;
  status: ScheduleRunStatus;
  detail: string | null;
  /** Measured once the run reported back. Absent for a missed or unfinished run. */
  durationMs?: number;
};

export const maxSchedules = 50;
export const maxPromptLength = 500;
export const maxDetailLength = 400;
export const maxRunsKept = 20;
const maxRunDetailLength = 200;
const startedDetail = "Started. If this is still showing, the run did not finish.";

/**
 * How late a daily schedule may fire and still be worth firing.
 *
 * Ten minutes. Past that it is not "the nine o'clock summary running a bit
 * late", it is yesterday's question answered against today's world — and the
 * machine having been asleep is the ordinary reason. Those are recorded as
 * missed rather than run, because silently producing a stale answer and
 * calling it the scheduled one would be worse than admitting it did not run.
 */
export const dailyGraceMs = 10 * 60 * 1000;

/**
 * How late a one-time schedule may fire and still be worth firing: two hours.
 * "Call the bank at three" at a quarter past is still the reminder; the next
 * morning it is a reproach. Past that it is recorded as missed - and the
 * schedule is over either way.
 */
export const onceGraceMs = 2 * 60 * 60 * 1000;

const minutesPerDay = 24 * 60;

export function isCadence(value: unknown): value is Cadence {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown; minuteOfDay?: unknown; minutes?: unknown; weekdaysOnly?: unknown; at?: unknown };
  if (candidate.kind === "daily") {
    return typeof candidate.minuteOfDay === "number"
      && Number.isInteger(candidate.minuteOfDay)
      && candidate.minuteOfDay >= 0
      && candidate.minuteOfDay < minutesPerDay
      && (candidate.weekdaysOnly === undefined || typeof candidate.weekdaysOnly === "boolean");
  }
  if (candidate.kind === "interval") {
    // A floor of one minute: anything faster is a busy loop wearing a
    // schedule's clothing, and nothing here is worth running that often.
    return typeof candidate.minutes === "number"
      && Number.isInteger(candidate.minutes)
      && candidate.minutes >= 1
      && candidate.minutes <= minutesPerDay;
  }
  if (candidate.kind === "once") {
    // A real instant. Whether it has passed is addSchedule's question, not the shape's.
    return typeof candidate.at === "string" && !Number.isNaN(Date.parse(candidate.at));
  }
  return false;
}

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "3:00 PM" - the clock the interface shows. */
function clockWords(hours24: number, minutes: number): string {
  const suffix = hours24 < 12 ? "AM" : "PM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** "Wed 4 Nov 2026 at 3:00 PM", in local time. */
export function calendarWords(date: Date): string {
  return `${dayNames[date.getDay()]} ${date.getDate()} ${monthNames[date.getMonth()]} ${date.getFullYear()} at ${clockWords(date.getHours(), date.getMinutes())}`;
}

/** "Every day at 9:00 AM", "Every 30 minutes", "Once, on Wed 4 Nov 2026 at 3:00 PM" — the words the interface shows. */
export function describeCadence(cadence: Cadence): string {
  if (cadence.kind === "once") return `Once, on ${calendarWords(new Date(cadence.at))}`;
  if (cadence.kind === "interval") {
    if (cadence.minutes === 60) return "Every hour";
    if (cadence.minutes % 60 === 0) return `Every ${cadence.minutes / 60} hours`;
    return `Every ${cadence.minutes} minute${cadence.minutes === 1 ? "" : "s"}`;
  }

  const when = clockWords(Math.floor(cadence.minuteOfDay / 60), cadence.minuteOfDay % 60);
  return cadence.weekdaysOnly ? `Every weekday at ${when}` : `Every day at ${when}`;
}

/**
 * The next time this cadence comes round, strictly after `from`.
 *
 * Strictly, so computing the next due time immediately after a run cannot
 * return the moment that just fired and loop.
 */
export function nextDueAfter(cadence: Cadence, from: Date): Date {
  // Once: its own moment, whenever that is. After it has fired the schedule is off
  // (claimRun, recordRun), so it is never asked for a next time.
  if (cadence.kind === "once") return new Date(cadence.at);
  if (cadence.kind === "interval") {
    return new Date(from.getTime() + cadence.minutes * 60_000);
  }

  const candidate = new Date(from);
  candidate.setHours(Math.floor(cadence.minuteOfDay / 60), cadence.minuteOfDay % 60, 0, 0);
  if (candidate.getTime() <= from.getTime()) {
    // setDate handles month and year rollover, and going through the Date API
    // rather than adding 86,400,000ms is what keeps this correct across a
    // daylight-saving change, where a local day is not 24 hours long.
    candidate.setDate(candidate.getDate() + 1);
  }
  // Saturday (6) and Sunday (0) are stepped over, one day at a time and
  // through the same API, for the same reason.
  if (cadence.weekdaysOnly) {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  }
  return candidate;
}

export type DueVerdict = "run" | "missed" | "waiting";

/**
 * Whether a schedule should fire now, was missed, or is simply not due.
 *
 * Interval schedules are never "missed": one every thirty minutes that comes
 * back after an hour asleep should just run. A daily one is different — see
 * dailyGraceMs.
 */
export function dueVerdict(schedule: Schedule, now: Date): DueVerdict {
  if (!schedule.enabled) return "waiting";

  const due = new Date(schedule.nextDueAt).getTime();
  if (Number.isNaN(due) || now.getTime() < due) return "waiting";

  if (schedule.cadence.kind === "daily" && now.getTime() - due > dailyGraceMs) {
    return "missed";
  }
  if (schedule.cadence.kind === "once" && now.getTime() - due > onceGraceMs) {
    return "missed";
  }
  return "run";
}

// ---- persistence -----------------------------------------------------------

/** `runs` is optional so a file written before it existed still loads. */
type PersistedShape = { version: 1; schedules: Schedule[]; runs?: Array<{ id: string; runs: ScheduleRun[] }> };

const scheduleFilePath = process.env.ASSIST_SCHEDULE_FILE
  ?? dataFile("assist-schedules.json");

let schedules: Schedule[] = [];
/**
 * Each schedule's runs, newest first. Kept beside the schedules rather than
 * on them, so the list every screen polls stays the size it was.
 */
const runsById = new Map<string, ScheduleRun[]>();
let loaded = false;
let persistenceEnabled = process.env.ASSIST_SCHEDULE_PERSIST !== "off";
let lastPersistError: string | null = null;

// A schedule's runs past the newest maxRunsKept: archived, not dropped (monthlyArchive.ts), under the
// schedule's id. Deleting the schedule deletes them with it; that is the person's own choice.
const runArchive = createMonthlyArchive<ScheduleRun>({
  root: process.env.ASSIST_SCHEDULE_RUNS_ARCHIVE_DIR ?? path.join(path.dirname(scheduleFilePath), "schedule-runs-archive"),
  label: "schedule runs archive",
  persist: () => persistenceEnabled,
  isEntry: (value): value is ScheduleRun => isRun(value),
  monthOf: (run) => run.at.slice(0, 7)
});

export function schedulePersistenceError(): string | null {
  return lastPersistError;
}

function isSchedule(value: unknown): value is Schedule {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<Schedule>;
  return typeof entry.id === "string"
    && typeof entry.name === "string"
    && typeof entry.prompt === "string"
    && typeof entry.enabled === "boolean"
    && typeof entry.createdAt === "string"
    && typeof entry.nextDueAt === "string"
    && isCadence(entry.cadence);
}

/**
 * Fill in an action for a schedule stored before actions existed.
 *
 * Migrating on read rather than asking anyone to do anything: a schedule
 * written by an older build is a perfectly good "ask" schedule, and it should
 * simply keep working.
 */
function withAction(entry: Schedule): Schedule {
  if (isScheduleAction(entry.action)) return entry;
  return { ...entry, action: { kind: "ask", prompt: entry.prompt } };
}

const runStatuses: ScheduleRunStatus[] = ["ok", "failed", "missed", "interrupted"];

function isRun(value: unknown): value is ScheduleRun {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<ScheduleRun>;
  return typeof run.at === "string"
    && runStatuses.includes(run.status as ScheduleRunStatus)
    && (run.detail === null || typeof run.detail === "string")
    && (run.durationMs === undefined || typeof run.durationMs === "number");
}

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(scheduleFilePath)) return;

  try {
    const parsed = readProtectedJsonFile(scheduleFilePath) as Partial<PersistedShape>;
    if (Array.isArray(parsed.schedules)) {
      schedules = parsed.schedules.filter(isSchedule).map(withAction);
    }
    for (const entry of Array.isArray(parsed.runs) ? parsed.runs : []) {
      if (!entry || typeof entry.id !== "string" || !Array.isArray(entry.runs)) continue;
      if (!schedules.some((schedule) => schedule.id === entry.id)) continue;
      runsById.set(entry.id, entry.runs.filter(isRun).slice(0, maxRunsKept));
    }
  } catch {
    // A corrupt file must never take the API down; start clean instead.
  }
}

/** Same retry-and-report shape as the memory store, and for the same reason. */
const persistAttempts = 3;

function saveToDisk(): void {
  if (!persistenceEnabled) return;

  const payload: PersistedShape = {
    version: 1,
    schedules,
    runs: [...runsById.entries()].map(([id, runs]) => ({ id, runs }))
  };
  const tempPath = `${scheduleFilePath}.tmp`;

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= persistAttempts; attempt += 1) {
    try {
      mkdirSync(path.dirname(scheduleFilePath), { recursive: true });
      assertProtectedJsonWritable(scheduleFilePath);
      writeProtectedJsonFile(tempPath, payload);
      renameSync(tempPath, scheduleFilePath);
      lastPersistError = null;
      return;
    } catch (error) {
      lastError = error;
      const until = Date.now() + attempt * 5;
      while (Date.now() < until) { /* brief backoff for a transient lock */ }
    }
  }

  lastPersistError = lastError instanceof Error ? lastError.message : String(lastError);
  console.error(`schedules could not be saved after ${persistAttempts} attempts: ${lastPersistError}`);
  try { rmSync(tempPath, { force: true }); } catch { /* nothing more to do */ }
}

export function listSchedules(): Schedule[] {
  loadFromDisk();
  return schedules.map((entry) => ({ ...entry }));
}

export function addSchedule(
  input: { id: string; name: string; prompt?: string; action?: ScheduleAction; cadence: Cadence; now?: Date }
): Schedule | null {
  loadFromDisk();

  const name = input.name.trim();
  // The action is what actually matters; `prompt` is the older way of saying
  // the same thing for an "ask". Either is accepted so a caller never has to
  // supply both.
  const action: ScheduleAction | null = isScheduleAction(input.action)
    ? input.action
    : typeof input.prompt === "string" && input.prompt.trim()
      ? { kind: "ask", prompt: input.prompt.trim() }
      : null;

  if (!name || !action || !isCadence(input.cadence)) return null;
  // A one-time schedule for a moment that has passed would fire at once, or be missed at
  // once; neither is what was asked for.
  if (input.cadence.kind === "once" && new Date(input.cadence.at).getTime() <= (input.now ?? new Date()).getTime()) return null;
  if (schedules.length >= maxSchedules) return null;

  const prompt = action.kind === "ask" ? action.prompt.slice(0, maxPromptLength)
    : action.kind === "remind" ? action.text.trim().slice(0, maxPromptLength) : "";
  const now = input.now ?? new Date();
  const schedule: Schedule = {
    id: input.id,
    name: name.slice(0, 120),
    prompt,
    action: action.kind === "ask" ? { kind: "ask", prompt } : action.kind === "remind" ? { kind: "remind", text: prompt } : action,
    cadence: input.cadence,
    enabled: true,
    createdAt: now.toISOString(),
    nextDueAt: nextDueAfter(input.cadence, now).toISOString(),
    lastRunAt: null,
    lastStatus: null,
    lastDetail: null
  };

  schedules = [...schedules, schedule];
  saveToDisk();
  return { ...schedule };
}

export function setScheduleEnabled(id: string, enabled: boolean, now = new Date()): Schedule | null {
  loadFromDisk();
  const target = schedules.find((entry) => entry.id === id);
  if (!target) return null;

  // A one-time schedule whose moment has passed is over: it cannot be turned on again.
  if (enabled && target.cadence.kind === "once" && new Date(target.cadence.at).getTime() <= now.getTime()) return { ...target };
  target.enabled = enabled;
  // Re-enabling starts the clock again from now rather than firing instantly
  // for a due time that passed while it was off.
  if (enabled) target.nextDueAt = nextDueAfter(target.cadence, now).toISOString();
  saveToDisk();
  return { ...target };
}

export type ScheduleChange = { name?: string; cadence?: Cadence; action?: ScheduleAction };

export type ScheduleUpdate =
  | { ok: true; before: Schedule; schedule: Schedule }
  | { ok: false; reason: "not-found" | "invalid" | "in-the-past" };

/**
 * Changes a schedule in place: its name, when it runs, or what it does - "move my 9am reminder to 10",
 * "make the backup every 30 minutes", "change the water reminder to say drink tea". Kept, not removed and
 * added again, so its history of runs stays with it. A new time starts the clock from now; a one-time
 * schedule moved to a moment still ahead is switched on again, since that is what moving it means.
 * Returns the schedule as it was and as it is, so the reply can say both.
 */
export function updateSchedule(id: string, change: ScheduleChange, now = new Date()): ScheduleUpdate {
  loadFromDisk();
  const target = schedules.find((entry) => entry.id === id);
  if (!target) return { ok: false, reason: "not-found" };
  const before = { ...target, cadence: { ...target.cadence }, action: { ...target.action } } as Schedule;

  const name = change.name === undefined ? target.name : change.name.trim().slice(0, 120);
  if (!name) return { ok: false, reason: "invalid" };
  if (change.cadence !== undefined && !isCadence(change.cadence)) return { ok: false, reason: "invalid" };
  if (change.action !== undefined && !isScheduleAction(change.action)) return { ok: false, reason: "invalid" };
  if (change.cadence?.kind === "once" && new Date(change.cadence.at).getTime() <= now.getTime()) return { ok: false, reason: "in-the-past" };

  target.name = name;
  if (change.action) {
    const prompt = change.action.kind === "ask" ? change.action.prompt.trim().slice(0, maxPromptLength)
      : change.action.kind === "remind" ? change.action.text.trim().slice(0, maxPromptLength) : "";
    target.prompt = prompt;
    target.action = change.action.kind === "ask" ? { kind: "ask", prompt } : change.action.kind === "remind" ? { kind: "remind", text: prompt } : change.action;
  }
  if (change.cadence) {
    target.cadence = change.cadence;
    target.nextDueAt = nextDueAfter(change.cadence, now).toISOString();
    if (change.cadence.kind === "once") target.enabled = true;
  }
  saveToDisk();
  return { ok: true, before, schedule: { ...target } };
}

export function removeSchedule(id: string): boolean {
  loadFromDisk();
  const next = schedules.filter((entry) => entry.id !== id);
  if (next.length === schedules.length) return false;
  schedules = next;
  runsById.delete(id);
  runArchive.erase(id);
  saveToDisk();
  return true;
}

/**
 * A schedule's runs, newest first; null when there is no such schedule. The newest maxRunsKept,
 * or with `everything` the archived ones after them too.
 */
export function listScheduleRuns(id: string, options: { everything?: boolean } = {}): ScheduleRun[] | null {
  loadFromDisk();
  if (!schedules.some((entry) => entry.id === id)) return null;
  const recent = (runsById.get(id) ?? []).map((run) => ({ ...run }));
  if (!options.everything) return recent;
  return [...recent, ...runArchive.all(id).reverse()];
}

/** Whether a schedule has runs older than the ones listed by default. */
export function hasArchivedRuns(id: string): boolean {
  return runArchive.months(id).length > 0;
}

function logRun(id: string, run: ScheduleRun): void {
  const runs = [run, ...(runsById.get(id) ?? [])];
  runsById.set(id, runs.slice(0, maxRunsKept));
  // Oldest first into the archive, as it keeps them.
  if (runs.length > maxRunsKept) runArchive.add(id, runs.slice(maxRunsKept).reverse());
}

/** Record what a run did and move the schedule on to its next occurrence. */
/**
 * Take a due run, before doing the work rather than after.
 *
 * nextDueAt used to advance only in recordRun, which happens once the work has
 * finished — and a scheduled turn against a local model can take half a
 * minute. Restart inside that window and the in-process guard is gone, the
 * schedule still looks due, and the tick that runs at startup fires it a
 * second time. For an action that builds an app or writes a document, that is
 * the same side effect happening twice with nothing to show it was a repeat.
 *
 * Claiming first inverts the failure. A run interrupted by a restart is lost
 * rather than repeated, which is the safer direction: a missed daily summary
 * is an inconvenience, a duplicated write is corruption. The claim is marked
 * "interrupted" so a run that never reported back says so, instead of the
 * schedule showing a cheerful last-status it did not earn.
 *
 * Returns null when the schedule is gone, so a caller cannot act on a claim
 * that was not granted.
 */
export function claimRun(id: string, now = new Date()): Schedule | null {
  loadFromDisk();
  const target = schedules.find((entry) => entry.id === id);
  if (!target) return null;

  target.lastStatus = "interrupted";
  target.lastDetail = startedDetail;
  target.nextDueAt = nextDueAfter(target.cadence, now).toISOString();
  // A one-time schedule has had its one time: off from here, kept on the list so it is seen to have happened.
  if (target.cadence.kind === "once") target.enabled = false;
  // Logged as interrupted for the same reason: recordRun turns it into the
  // real outcome, and a run that never reports back stays saying so.
  logRun(id, { at: now.toISOString(), status: "interrupted", detail: startedDetail });
  saveToDisk();
  return { ...target };
}

export function recordRun(
  id: string,
  status: ScheduleRunStatus,
  detail: string,
  now = new Date()
): Schedule | null {
  loadFromDisk();
  const target = schedules.find((entry) => entry.id === id);
  if (!target) return null;

  const runDetail = detail.trim().slice(0, maxRunDetailLength) || null;
  const claimed = runsById.get(id)?.[0];
  if (status === "missed") {
    // Logged at the time it was due, which is the time it is missing from.
    logRun(id, { at: target.nextDueAt, status, detail: runDetail });
  } else if (claimed && claimed.status === "interrupted" && claimed.durationMs === undefined && claimed.detail === startedDetail) {
    // The run claimRun started: finished now, with how long it took.
    claimed.status = status;
    claimed.detail = runDetail;
    claimed.durationMs = Math.max(0, now.getTime() - new Date(claimed.at).getTime());
  } else {
    logRun(id, { at: now.toISOString(), status, detail: runDetail });
  }

  // A missed run is not a run: it moves the schedule on and is noted, but
  // lastRunAt keeps pointing at the last time this actually did something.
  if (status !== "missed" && status !== "interrupted") {
    target.lastRunAt = now.toISOString();
  }
  target.lastStatus = status;
  target.lastDetail = detail.trim().slice(0, maxDetailLength) || null;
  target.nextDueAt = nextDueAfter(target.cadence, now).toISOString();
  if (target.cadence.kind === "once") target.enabled = false;
  saveToDisk();
  return { ...target };
}

export function resetSchedules(): void {
  schedules = [];
  runsById.clear();
  runArchive.clear();
  loaded = true;
  saveToDisk();
}

/** Test seam: drop in-process state and read the file again, as a restart would. */
export function reloadSchedulesFromDisk(): void {
  schedules = [];
  runsById.clear();
  loaded = false;
  loadFromDisk();
}

export function setSchedulePersistence(enabled: boolean): void {
  persistenceEnabled = enabled;
}
