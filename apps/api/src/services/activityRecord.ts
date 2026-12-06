import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";

// What AETHQORIN did, and when: every tool it ran, every action held for a yes,
// and what the person answered (TASKS P6-3).
//
// The Tool center has counts and a "last used" per tool, and the Tasks screen has
// the steps of finished work, but nothing answered "what did it do yesterday
// afternoon?" or "did it ever run a command without asking?" - the questions
// someone asks of a program they have given their machine to.
//
// Kept per person (the same key their memories and conversations use), because
// what someone asked for is theirs. And deliberately without a tool's arguments
// or what it returned: those carry the person's words, file contents, message
// bodies, keys pasted into a command. Which tool, how it went, when, and for a
// held action the plain words of what was asked ("Forget this saved memory") is
// the whole entry - enough to see what happened, safe to show on any screen.

export type ActivityOutcome =
  /** The tool ran and came back with a result. */
  | "ran"
  /** It ran and came back with nothing: nothing matched, or it refused or failed. */
  | "no-result"
  /** Held for the person's yes instead of run. */
  | "held"
  /** The person said yes to a held action. */
  | "approved"
  /** The person said no to one. */
  | "declined";

export type ActivityEntry = {
  at: string;
  tool: string;
  outcome: ActivityOutcome;
  /** How long a run took. */
  durationMs?: number;
  /** For a held, approved or declined action: what it was, in the words the confirmation used. Never its target. */
  action?: string;
  /** True for a run from a schedule, with nobody watching. */
  unattended?: boolean;
};

export const maxEntriesPerPerson = 300;
const maxPeople = 200;
const outcomes: ActivityOutcome[] = ["ran", "no-result", "held", "approved", "declined"];

const recordPath = process.env.ASSIST_ACTIVITY_FILE ?? dataFile("activity-record.json");
const persistenceEnabled = process.env.ASSIST_ACTIVITY_PERSIST !== "off";
let loaded = false;
const byPerson = new Map<string, ActivityEntry[]>();

function isEntry(value: unknown): value is ActivityEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ActivityEntry>;
  return typeof entry.at === "string" && typeof entry.tool === "string" && outcomes.includes(entry.outcome as ActivityOutcome);
}

function load(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(recordPath)) return;
  try {
    const parsed = readProtectedJsonFile(recordPath) as { people?: Array<{ key?: unknown; entries?: unknown }> };
    for (const person of parsed.people ?? []) {
      if (typeof person?.key !== "string" || !Array.isArray(person.entries)) continue;
      byPerson.set(person.key, person.entries.filter(isEntry).slice(-maxEntriesPerPerson));
    }
  } catch {
    // An unreadable record must not stop a tool from running; it starts again.
  }
}

function save(): void {
  if (pendingSave) {
    clearTimeout(pendingSave);
    pendingSave = null;
  }
  if (!persistenceEnabled) return;
  try {
    const payload = { version: 1, people: [...byPerson.entries()].map(([key, entries]) => ({ key, entries })) };
    mkdirSync(path.dirname(recordPath), { recursive: true });
    const temp = `${recordPath}.tmp`;
    assertProtectedJsonWritable(recordPath);
    writeProtectedJsonFile(temp, payload);
    renameSync(temp, recordPath);
    recordPersistSuccess("activity record");
  } catch (error) {
    // Reported, and never allowed to fail what it was recording.
    recordPersistFailure("activity record", error);
  }
}

/**
 * Coalesces the writes of a burst into one. A turn can run a dozen tools in a second, and
 * the record is up to 300 entries for each of 200 people, encrypted: writing all of it
 * after every tool would cost more than many of the tools. Anything still unwritten is
 * written as the process exits; an erasure is written at once (eraseActivity).
 */
const saveDelayMs = 250;
let pendingSave: ReturnType<typeof setTimeout> | null = null;
let flushOnExit = false;

function saveSoon(): void {
  if (!persistenceEnabled || pendingSave) return;
  pendingSave = setTimeout(save, saveDelayMs);
  pendingSave.unref?.();
  if (!flushOnExit) {
    flushOnExit = true;
    process.once("exit", () => { if (pendingSave) save(); });
  }
}

/** Writes anything not yet written. For tests, and for a caller about to read the file. */
export function flushActivity(): void {
  if (pendingSave) save();
}

/** The key a run with no person behind it is kept under: a schedule, or a request with no session. */
export const machineKey = "this-pc";

/** A schedule runs as its own session, `schedule:<id>` (scheduler.ts), with nobody watching. */
const scheduleSession = /^schedule:/;

/**
 * Whether a key is the PC's own rather than a person's. A session id is whatever the
 * client sends, so an anonymous caller could name one of these; the PC's record is
 * reached only through includeMachine and eraseMachineActivity, which the routes give
 * to whoever may handle the whole copy.
 */
export function isMachineKey(key: string | undefined): boolean {
  const trimmed = key?.trim() ?? "";
  return trimmed === machineKey || scheduleSession.test(trimmed);
}

export function recordActivity(key: string | undefined, entry: Omit<ActivityEntry, "at">, now: Date = new Date()): void {
  load();
  const fromSchedule = scheduleSession.test(key ?? "");
  const owner = fromSchedule ? machineKey : key?.trim() || machineKey;
  const entries = byPerson.get(owner) ?? [];
  const clean: ActivityEntry = { at: now.toISOString(), tool: entry.tool, outcome: entry.outcome };
  if (typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs)) clean.durationMs = Math.max(0, Math.round(entry.durationMs));
  if (entry.action) clean.action = entry.action.slice(0, 80);
  if (entry.unattended || fromSchedule) clean.unattended = true;
  entries.push(clean);
  // Most recently active last, so the person least recently seen is the one dropped.
  byPerson.delete(owner);
  byPerson.set(owner, entries.slice(-maxEntriesPerPerson));
  while (byPerson.size > maxPeople) {
    const oldest = byPerson.keys().next().value;
    if (oldest === undefined || oldest === owner) break;
    byPerson.delete(oldest);
  }
  saveSoon();
}

/** Newest first: the person's own entries, and the schedules' runs on this PC when asked for. */
export function listActivity(key: string | undefined, options: { includeMachine?: boolean; limit?: number } = {}): ActivityEntry[] {
  load();
  const own = key && !isMachineKey(key) ? byPerson.get(key) ?? [] : [];
  const machine = options.includeMachine ? byPerson.get(machineKey) ?? [] : [];
  // Each list is kept oldest first; reversed before a stable sort, entries made in the
  // same millisecond still come out newest first.
  return [...[...own].reverse(), ...[...machine].reverse()]
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, options.limit ?? maxEntriesPerPerson);
}

/** Erase one person's record. Returns how many entries went. Never the PC's own record. */
export function eraseActivity(key: string): number {
  if (isMachineKey(key)) return 0;
  load();
  const count = byPerson.get(key)?.length ?? 0;
  if (byPerson.delete(key)) save();
  return count;
}

/** Erase the schedules' runs - part of erasing the whole copy. */
export function eraseMachineActivity(): number {
  load();
  const count = byPerson.get(machineKey)?.length ?? 0;
  if (byPerson.delete(machineKey)) save();
  return count;
}

/** Test seam. */
export function resetActivity(): void {
  loaded = true;
  byPerson.clear();
  save();
}
