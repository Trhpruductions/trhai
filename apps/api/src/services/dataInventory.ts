import { closeSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { dataRoot } from "./dataDirectory.js";
import { dataKeyLocation, parseProtectedJson, protectedJsonLooksEncrypted, writeProtectedJsonFile } from "./protectedJson.js";
import { workspaceRoot } from "./workspace.js";
import { backupsFolderName, backupsHeld, keepDays } from "./fileBackups.js";

// What AETHQORIN keeps on this PC, file by file, for Settings > Data & privacy:
// what each store holds, how big it is, when it last changed, and whether it
// is actually encrypted - read from the file's own first bytes, not assumed
// from the code that should have written it.

export type DataFile = { name: string; about: string; bytes: number; modifiedAt: number; encrypted: boolean };

const about: Array<[RegExp, string]> = [
  [/backup/i, "A backup copy, kept from before a change to how something is stored"],
  [/^accounts\.json$/, "Accounts - passwords are kept only as salted hashes"],
  [/^assist-memory\.json$/, "What AETHQORIN remembers about you"],
  [/^assist-memory-archive\.json$/, "Memories past the newest 2,000 - kept and searched, never deleted unless you forget them"],
  [/^conversations\.json$/, "Your conversations"],
  [/^assist-knowledge\.json$/, "Your documents"],
  [/^assist-schedules\.json$/, "Schedules, and every run of each"],
  [/^assist-tasks\.json$/, "Your to-dos"],
  [/^tasks\.json$/, "The work in progress \"continue\" resumes"],
  [/^task-history\.json$/, "Finished work, with the steps it took"],
  [/^dev-tasks\.json$/, "Development tasks: what was asked to be built, each step and what came of it"],
  [/^tool-usage\.json$/, "How often each tool has run - counts and times only"],
  [/^activity-record\.json$/, "Which tools ran for you and when, and your answers to held actions - never what they were given"],
  [/^assist-flow\.json$/, "The automation flow"],
  [/^preferences\.json$/, "Preferences"],
  [/^command-arm\.json$/, "The machine-access switch"],
  [/^network-access\.json$/, "The key other devices need, when they are let in"],
  [/^database-connections\.json$/, "The database servers added in Settings, with their passwords"]
];

function describe(name: string): string {
  return about.find(([pattern]) => pattern.test(name))?.[1] ?? "Kept by AETHQORIN";
}

/** Whether a stored file is the encrypted envelope protectedJson writes, from its own opening bytes. */
export function looksEncrypted(file: string): boolean {
  let handle: number | null = null;
  try {
    handle = openSync(file, "r");
    const buffer = Buffer.alloc(400);
    const read = readSync(handle, buffer, 0, buffer.length, 0);
    return /"protected"\s*:\s*true/.test(buffer.subarray(0, read).toString("utf8"));
  } catch {
    return false;
  } finally {
    if (handle !== null) closeSync(handle);
  }
}

/**
 * Every store in the data folder still held as plain JSON, rewritten encrypted.
 *
 * Found 2026-10-02: accounts.json had been plain since August. Its store
 * writes encrypted, but only on a sign-in or an account change, and none had
 * happened since - signed out, it is never even read. preferences.json and
 * command-arm.json were the same. A store that is not saved again is never
 * encrypted, so this does it at startup, for every one.
 *
 * A file is replaced only once its encrypted copy has been read back and
 * matches what was there. Backups are left exactly as they are: whether to
 * keep a plain copy is the user's call, not this sweep's.
 */
export function encryptPlainStores(directory: string = dataRoot()): { encrypted: string[]; failed: Array<{ name: string; reason: string }> } {
  const encrypted: string[] = [];
  const failed: Array<{ name: string; reason: string }> = [];
  let names: string[] = [];
  try {
    names = readdirSync(directory);
  } catch {
    // No folder yet: nothing has been saved.
  }
  for (const name of names.sort()) {
    if (!name.endsWith(".json") || /backup/i.test(name)) continue;
    const file = path.join(directory, name);
    try {
      if (!statSync(file).isFile() || looksEncrypted(file)) continue;
    } catch {
      continue;
    }
    const temp = `${file}.encrypting.tmp`;
    try {
      const text = readFileSync(file, "utf8");
      if (protectedJsonLooksEncrypted(text)) continue;
      const value = JSON.parse(text) as unknown;
      writeProtectedJsonFile(temp, value);
      if (JSON.stringify(parseProtectedJson(readFileSync(temp, "utf8"))) !== JSON.stringify(value)) {
        throw new Error("the encrypted copy did not read back the same");
      }
      renameSync(temp, file);
      encrypted.push(name);
    } catch (error) {
      rmSync(temp, { force: true });
      failed.push({ name, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { encrypted, failed };
}

/**
 * The archives (monthlyArchive.ts): what a store no longer holds itself, kept rather than dropped.
 * Folders of per-person monthly files; each listed as one entry, with its size and whether every
 * file in it is encrypted.
 */
const archiveFolders: Array<[string, string]> = [
  ["conversation-archive", "Chats past the newest 3,000, and messages past the newest 5,000 in one chat"],
  ["activity-archive", "Older entries of the activity record, past the newest 300 per person"],
  ["task-history-archive", "Older finished work, past the newest 40 per person"],
  ["schedule-runs-archive", "Older runs of each schedule, past the newest 20"]
];

function archiveSummary(folder: string): { files: number; bytes: number; newestAt: number; encrypted: boolean } {
  const summary = { files: 0, bytes: 0, newestAt: 0, encrypted: true };
  const walk = (directory: string) => {
    let names: string[] = [];
    try {
      names = readdirSync(directory);
    } catch {
      return;
    }
    for (const name of names) {
      const full = path.join(directory, name);
      try {
        const info = statSync(full);
        if (info.isDirectory()) walk(full);
        else if (name.endsWith(".json")) {
          summary.files += 1;
          summary.bytes += info.size;
          summary.newestAt = Math.max(summary.newestAt, info.mtimeMs);
          if (!looksEncrypted(full)) summary.encrypted = false;
        }
      } catch {
        continue;
      }
    }
  };
  walk(folder);
  return summary;
}

export function dataInventory(): { directory: string; keyFile: string; workspace: string; files: DataFile[] } {
  const directory = dataRoot();
  let names: string[] = [];
  try {
    names = readdirSync(directory);
  } catch {
    // No folder yet: nothing has been saved.
  }
  const files: DataFile[] = [];
  for (const name of names) {
    // Temp files mid-write and the key itself are not stores.
    if (name.endsWith(".tmp") || name.startsWith(".trhai-data-key")) continue;
    const full = path.join(directory, name);
    try {
      const info = statSync(full);
      if (!info.isFile()) continue;
      files.push({ name, about: describe(name), bytes: info.size, modifiedAt: info.mtimeMs, encrypted: looksEncrypted(full) });
    } catch {
      continue;
    }
  }
  for (const [folder, what] of archiveFolders) {
    const held = archiveSummary(path.join(directory, folder));
    if (held.files === 0) continue;
    files.push({ name: `${folder}/`, about: `${what} (${held.files} file${held.files === 1 ? "" : "s"})`, bytes: held.bytes, modifiedAt: held.newestAt, encrypted: held.encrypted });
  }
  // The copies of files from outside the workspace are a folder, not a store, and still the person's
  // data: listed with what they hold and how much room they take.
  const backups = backupsHeld();
  if (backups.copies > 0) {
    files.push({
      name: `${backupsFolderName}/`,
      about: `${backups.copies} cop${backups.copies === 1 ? "y" : "ies"} of files outside the workspace, or of projects before a development task, each kept from just before AETHQORIN changed them, for ${keepDays} days`,
      bytes: backups.bytes,
      modifiedAt: backups.newestAt ?? 0,
      encrypted: false
    });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { directory, keyFile: dataKeyLocation(), workspace: workspaceRoot(), files };
}
