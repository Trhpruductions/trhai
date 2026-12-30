import { appendFileSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { dataRoot } from "./dataDirectory.js";

// A copy of a file from outside the workspace, kept from just before AETHQORIN
// changed it.
//
// Inside the workspace every write goes in the change journal and the Files
// screen can put the latest back. Outside it - the person's own project, a
// game server's config, reached with machine access on - nothing could: the
// journal holds the text of the last 200 changes, but there is no undo for a
// path outside the workspace, and a long session of edits pushes the oldest
// out. A wrong edit to a file the person cares about is exactly the mistake
// that has to be recoverable, so before one is overwritten its bytes are
// copied here, and the reply says where.
//
// Kept for 30 days and at most 500 copies, oldest first out, so this cannot
// grow without end. A copy that cannot be made stops the write: changing a
// file with no way back is what this exists to prevent.

export const backupsFolderName = "file-backups";
const indexName = "index.jsonl";
export const keepDays = 30;
export const keepCopies = 500;

export type FileBackup = { at: string; original: string; copy: string; bytes: number };

export function backupsRoot(): string {
  return path.join(dataRoot(), backupsFolderName);
}

const two = (value: number) => String(value).padStart(2, "0");

/** The day's folder and the time, in local time: the person reads these names. */
function stamp(now: Date): { day: string; time: string } {
  return {
    day: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
    time: `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  };
}

/**
 * Copy a file before it is changed. Null when there is nothing to keep (a new
 * file); throws when a copy was needed and could not be made.
 */
export function backUpBeforeChange(original: string, now: Date = new Date()): FileBackup | null {
  let bytes: number;
  try {
    const info = statSync(original);
    if (!info.isFile()) return null;
    bytes = info.size;
  } catch {
    return null;
  }
  const copy = backupCopyPath(original, now);
  copyFileSync(original, copy, constants.COPYFILE_EXCL);
  return recordBackup({ at: now.toISOString(), original: path.resolve(original), copy, bytes }, now);
}

/**
 * Where a copy of this file made now goes; its day's folder is made. For a copy something else
 * writes - a database copies itself with VACUUM INTO, which stays whole while it is in use.
 */
export function backupCopyPath(original: string, now: Date = new Date()): string {
  const { day, time } = stamp(now);
  const folder = path.join(backupsRoot(), day);
  mkdirSync(folder, { recursive: true });
  return path.join(folder, `${time}-${randomBytes(2).toString("hex")}-${path.basename(original)}`);
}

/** Lists a copy that has been made, then tidies the old ones. */
export function recordBackup(backup: FileBackup, now: Date = new Date()): FileBackup {
  appendFileSync(path.join(backupsRoot(), indexName), `${JSON.stringify(backup)}\n`);
  try {
    pruneBackups(now);
  } catch {
    // Tidying is not the write's business; the copy just made is safe either way.
  }
  return backup;
}

/** Every copy still on disk, newest first. */
export function listBackups(): FileBackup[] {
  let lines: string[] = [];
  try {
    lines = readFileSync(path.join(backupsRoot(), indexName), "utf8").split(/\r?\n/);
  } catch {
    return [];
  }
  const backups: FileBackup[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as FileBackup;
      if (typeof entry.copy === "string" && existsSync(entry.copy)) backups.push(entry);
    } catch {
      // A half-written line from a crash: skipped, not fatal.
    }
  }
  return backups.reverse();
}

/** Drop copies older than keepDays, then the oldest beyond keepCopies. Returns how many went. */
export function pruneBackups(now: Date = new Date(), limits: { days?: number; copies?: number } = {}): number {
  const root = backupsRoot();
  if (!existsSync(root)) return 0;
  const cutoff = now.getTime() - (limits.days ?? keepDays) * 24 * 60 * 60 * 1000;
  const all = listBackups();
  const kept: FileBackup[] = [];
  let removed = 0;
  for (const backup of all) {
    const tooOld = Date.parse(backup.at) < cutoff;
    const tooMany = kept.length >= (limits.copies ?? keepCopies);
    if (tooOld || tooMany) {
      rmSync(backup.copy, { force: true });
      removed += 1;
    } else {
      kept.push(backup);
    }
  }
  // Day folders left empty, and the index, rewritten to what is still there.
  for (const name of readdirSync(root)) {
    const folder = path.join(root, name);
    try {
      if (statSync(folder).isDirectory() && readdirSync(folder).length === 0) rmSync(folder, { recursive: true, force: true });
    } catch {
      continue;
    }
  }
  if (removed > 0) {
    writeFileSync(path.join(root, indexName), kept.reverse().map((backup) => JSON.stringify(backup)).join("\n") + (kept.length ? "\n" : ""));
  }
  return removed;
}

/** How many copies there are and how much room they take, for Data & privacy. */
export function backupsHeld(): { copies: number; bytes: number; newestAt: number | null } {
  const backups = listBackups();
  let bytes = 0;
  for (const backup of backups) {
    try {
      bytes += statSync(backup.copy).size;
    } catch {
      continue;
    }
  }
  let copies = backups.length;
  let newestAt = backups[0] ? Date.parse(backups[0].at) : null;
  // The copies of projects kept before development tasks changed them (taskSnapshot.ts).
  const walk = (folder: string): void => {
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name !== "manifest.json") {
        try {
          const info = statSync(full);
          copies += 1;
          bytes += info.size;
          newestAt = Math.max(newestAt ?? 0, info.mtimeMs);
        } catch { continue; }
      }
    }
  };
  walk(path.join(backupsRoot(), "tasks"));
  return { copies, bytes, newestAt };
}

/** Remove every copy. For erasing a whole copy of the app's data. */
export function eraseBackups(): number {
  const count = listBackups().length;
  rmSync(backupsRoot(), { recursive: true, force: true });
  return count;
}
