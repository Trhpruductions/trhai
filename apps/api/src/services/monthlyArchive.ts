import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";

// Where a store puts what it no longer holds itself, instead of deleting it.
//
// The owner, 2026-12-08: "it should save everything they ask to do and remember everything".
// The stores keep a working set - the newest few hundred actions, the last forty finished
// tasks - because every one of them is rewritten whole on each save and read on each
// request. What falls out of that set used to be deleted. It comes here instead.
//
// One encrypted file per person per month: <root>/<person>/<YYYY-MM>.json. A month's file is
// written only when entries are moved into it, so it is rewritten a batch at a time, never on
// each request, and an old month is never touched again. The person's folder is named by a
// hash of their key: a key is whatever a client sent as its session id, and must never name a
// path. With persistence off (tests, a copy that keeps nothing on disk) it is kept in memory.

export type MonthlyArchive<T> = {
  /** Moves entries in. They are filed by the month `monthOf` gives each. */
  add(owner: string, entries: T[]): void;
  /** The months an owner has entries in, newest first. */
  months(owner: string): string[];
  /** One month's entries, in the order they were added. */
  read(owner: string, month: string): T[];
  /** Every entry of an owner, month by month, oldest month first. */
  all(owner: string): T[];
  /** Takes out the entries `which` picks; returns them. */
  remove(owner: string, which: (entry: T) => boolean): T[];
  /** Deletes everything an owner has archived. */
  erase(owner: string): void;
  /** Test seam: everything, for every owner. */
  clear(): void;
};

export function createMonthlyArchive<T>(options: {
  /** The folder the owners' folders go in. */
  root: string;
  /** For the persistence-health report: "activity archive". */
  label: string;
  /** Whether it goes to disk; a function for a store whose persistence can be switched (tests). */
  persist: boolean | (() => boolean);
  isEntry: (value: unknown) => value is T;
  /** "YYYY-MM" for an entry; anything else is filed under "undated". */
  monthOf: (entry: T) => string;
}): MonthlyArchive<T> {
  const inMemory = new Map<string, Map<string, T[]>>();
  const persist = () => (typeof options.persist === "function" ? options.persist() : options.persist);
  const monthName = /^(\d{4}-\d{2}|undated)$/;

  const folderOf = (owner: string) => path.join(options.root, createHash("sha256").update(owner).digest("hex").slice(0, 24));
  const fileOf = (owner: string, month: string) => path.join(folderOf(owner), `${month}.json`);
  const monthFor = (entry: T) => {
    const month = options.monthOf(entry);
    return /^\d{4}-\d{2}$/.test(month) ? month : "undated";
  };

  function readFile(file: string): T[] {
    try {
      const parsed = readProtectedJsonFile(file) as { entries?: unknown };
      return Array.isArray(parsed.entries) ? parsed.entries.filter(options.isEntry) : [];
    } catch {
      return [];
    }
  }

  function writeMonth(owner: string, month: string, entries: T[]): void {
    if (!persist()) {
      const months = inMemory.get(owner) ?? new Map<string, T[]>();
      if (entries.length) months.set(month, entries);
      else months.delete(month);
      if (months.size) inMemory.set(owner, months);
      else inMemory.delete(owner);
      return;
    }
    const file = fileOf(owner, month);
    try {
      if (!entries.length) {
        rmSync(file, { force: true });
        return;
      }
      mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      assertProtectedJsonWritable(file);
      writeProtectedJsonFile(temp, { version: 1, entries });
      renameSync(temp, file);
      recordPersistSuccess(options.label);
    } catch (error) {
      // Reported, and never allowed to fail what it was keeping.
      recordPersistFailure(options.label, error);
    }
  }

  function read(owner: string, month: string): T[] {
    if (!persist()) return [...(inMemory.get(owner)?.get(month) ?? [])];
    const file = fileOf(owner, month);
    return existsSync(file) ? readFile(file) : [];
  }

  function months(owner: string): string[] {
    let names: string[];
    if (!persist()) names = [...(inMemory.get(owner)?.keys() ?? [])];
    else {
      try {
        names = readdirSync(folderOf(owner)).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5));
      } catch {
        names = [];
      }
    }
    // "undated" sorts after the digits, so newest first puts it first; it goes last instead.
    return names.filter((name) => monthName.test(name)).sort((left, right) =>
      left === "undated" ? 1 : right === "undated" ? -1 : right.localeCompare(left));
  }

  return {
    add(owner, entries) {
      const byMonth = new Map<string, T[]>();
      for (const entry of entries) byMonth.set(monthFor(entry), [...(byMonth.get(monthFor(entry)) ?? []), entry]);
      for (const [month, moved] of byMonth) writeMonth(owner, month, [...read(owner, month), ...moved]);
    },
    months,
    read,
    all(owner) {
      return [...months(owner)].reverse().flatMap((month) => read(owner, month));
    },
    remove(owner, which) {
      const removed: T[] = [];
      for (const month of months(owner)) {
        const entries = read(owner, month);
        const taken = entries.filter(which);
        if (!taken.length) continue;
        removed.push(...taken);
        writeMonth(owner, month, entries.filter((entry) => !taken.includes(entry)));
      }
      return removed;
    },
    erase(owner) {
      inMemory.delete(owner);
      if (persist()) rmSync(folderOf(owner), { recursive: true, force: true });
    },
    clear() {
      inMemory.clear();
      if (persist()) rmSync(options.root, { recursive: true, force: true });
    }
  };
}
