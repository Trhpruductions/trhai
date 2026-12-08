import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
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

/** The newest entries kept in the record itself, for the screen; older ones are archived, never dropped. */
export const maxEntriesPerPerson = 300;
/** Entries are moved to the archive this many at a time, so it is written once per this many runs, not after every one. */
export const archiveBatch = 100;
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
      byPerson.set(person.key, person.entries.filter(isEntry));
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
  // Past the record's size, the oldest batch goes to the archive: nothing is forgotten (the owner,
  // 2026-12-08: "remember everything"), and the record the screen reads stays small.
  if (entries.length >= maxEntriesPerPerson + archiveBatch) archiveEntries(owner, entries.splice(0, entries.length - maxEntriesPerPerson));
  // Most recently active last, so the person least recently seen is the one moved out.
  byPerson.delete(owner);
  byPerson.set(owner, entries);
  while (byPerson.size > maxPeople) {
    const oldest = byPerson.keys().next().value;
    if (oldest === undefined || oldest === owner) break;
    archiveEntries(oldest, byPerson.get(oldest) ?? []);
    byPerson.delete(oldest);
  }
  saveSoon();
}

/**
 * Newest first: the person's own entries, and the schedules' runs on this PC when asked for.
 * The record holds the newest; `before` (the time of the oldest entry already shown) pages back
 * through the archive, and `everything` returns the lot, for a copy of the person's data.
 * Several entries can share a millisecond, so a page can end part-way through them: `shownAtBefore`
 * says how many of those at exactly `before` were already shown, and only those are skipped.
 */
export function listActivity(
  key: string | undefined,
  options: { includeMachine?: boolean; limit?: number; before?: string; shownAtBefore?: number; everything?: boolean } = {}
): ActivityEntry[] {
  load();
  const keys = [...(key && !isMachineKey(key) ? [key] : []), ...(options.includeMachine ? [machineKey] : [])];
  const before = options.before;
  const skip = before === undefined ? 0 : Math.max(0, Math.floor(options.shownAtBefore ?? 0));
  const limit = options.everything ? Number.POSITIVE_INFINITY : (options.limit ?? maxEntriesPerPerson) + skip;
  const newestFirst = (entries: ActivityEntry[]) =>
    // Each list is kept oldest first; reversed before a stable sort, entries made in the
    // same millisecond still come out newest first.
    entries.reverse().filter((entry) => before === undefined || entry.at <= before).sort((left, right) => right.at.localeCompare(left.at));
  const page = (found: ActivityEntry[]) => {
    let skipped = 0;
    return found.filter((entry) => entry.at !== before || ++skipped > skip).slice(0, limit - skip);
  };
  const found = newestFirst(keys.flatMap((owner) => [...(byPerson.get(owner) ?? [])]));
  if (found.length >= limit && !options.everything) return page(found);
  // Older than the record: the archive, a month at a time, newest month first, until there are enough.
  const months = [...new Set(keys.flatMap((owner) => archivedMonths(owner)))].sort().reverse();
  for (const month of months) {
    if (before !== undefined && month > before.slice(0, 7)) continue;
    found.push(...newestFirst(keys.flatMap((owner) => readArchiveMonth(owner, month))));
    if (found.length >= limit) break;
  }
  return page(found);
}

/** How many entries a person has altogether, in the record and the archive. */
export function countActivity(key: string | undefined, options: { includeMachine?: boolean } = {}): number {
  return listActivity(key, { ...options, everything: true }).length;
}

/** Erase one person's record and archive. Returns how many entries went. Never the PC's own record. */
export function eraseActivity(key: string): number {
  if (isMachineKey(key)) return 0;
  load();
  const count = countActivity(key);
  if (byPerson.delete(key)) save();
  eraseArchive(key);
  return count;
}

/** Erase the schedules' runs, record and archive - part of erasing the whole copy. */
export function eraseMachineActivity(): number {
  load();
  const count = listActivity(undefined, { includeMachine: true, everything: true }).length;
  if (byPerson.delete(machineKey)) save();
  eraseArchive(machineKey);
  return count;
}

// The archive: entries past the record's size, kept rather than dropped. One encrypted file per
// person per month (activity-archive/<person>/<YYYY-MM>.json); the person's folder is named by a
// hash of their key, so a session id can never name a path. Written a batch at a time.
const archiveRoot = process.env.ASSIST_ACTIVITY_ARCHIVE_DIR ?? path.join(path.dirname(recordPath), "activity-archive");
/** With persistence off (tests, a copy that keeps nothing on disk) the archive is kept in memory. */
const archiveInMemory = new Map<string, Map<string, ActivityEntry[]>>();

function archiveFolder(owner: string): string {
  return path.join(archiveRoot, createHash("sha256").update(owner).digest("hex").slice(0, 24));
}

function archiveEntries(owner: string, entries: ActivityEntry[]): void {
  if (!entries.length) return;
  const byMonth = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const month = entry.at.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), entry]);
  }
  for (const [month, moved] of byMonth) {
    if (!persistenceEnabled) {
      const months = archiveInMemory.get(owner) ?? new Map<string, ActivityEntry[]>();
      months.set(month, [...(months.get(month) ?? []), ...moved]);
      archiveInMemory.set(owner, months);
      continue;
    }
    try {
      const file = path.join(archiveFolder(owner), `${month}.json`);
      mkdirSync(path.dirname(file), { recursive: true });
      const kept = existsSync(file) ? readArchiveFile(file) : [];
      const temp = `${file}.tmp`;
      assertProtectedJsonWritable(file);
      writeProtectedJsonFile(temp, { version: 1, entries: [...kept, ...moved] });
      renameSync(temp, file);
      recordPersistSuccess("activity archive");
    } catch (error) {
      // Reported, and never allowed to fail what it was recording.
      recordPersistFailure("activity archive", error);
    }
  }
}

function readArchiveFile(file: string): ActivityEntry[] {
  try {
    const parsed = readProtectedJsonFile(file) as { entries?: unknown };
    return Array.isArray(parsed.entries) ? parsed.entries.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function archivedMonths(owner: string): string[] {
  if (!persistenceEnabled) return [...(archiveInMemory.get(owner)?.keys() ?? [])];
  try {
    return readdirSync(archiveFolder(owner)).filter((name) => /^\d{4}-\d{2}\.json$/.test(name)).map((name) => name.slice(0, 7));
  } catch {
    return [];
  }
}

function readArchiveMonth(owner: string, month: string): ActivityEntry[] {
  if (!persistenceEnabled) return [...(archiveInMemory.get(owner)?.get(month) ?? [])];
  return readArchiveFile(path.join(archiveFolder(owner), `${month}.json`));
}

function eraseArchive(owner: string): void {
  archiveInMemory.delete(owner);
  if (!persistenceEnabled) return;
  rmSync(archiveFolder(owner), { recursive: true, force: true });
}

/** Test seam. */
export function resetActivity(): void {
  loaded = true;
  byPerson.clear();
  archiveInMemory.clear();
  if (persistenceEnabled) rmSync(archiveRoot, { recursive: true, force: true });
  save();
}
