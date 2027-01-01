// A project as it was before a development task changed it, so the whole of the task can be taken
// back in one go: what it changed goes back, what it made is taken out, what it removed returns.
// A file changed again since is left as it is, and said.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readChangeJournal, removeChangeRecord } from "./changeJournal.js";
import { backupsRoot } from "./fileBackups.js";
import { projectRecordFile, readProjectRecord, writeProjectRecord, type ProjectCheck } from "./projectRecord.js";

/** What a build or a package manager makes: not the person's work, and far too much to copy. */
export const skippedFolders = new Set(["node_modules", ".git", "Binaries", "Intermediate", "Saved", "DerivedDataCache", "Content", "dist", "build", "out", ".next", ".cache", "vendor", "coverage", "__pycache__"]);
const maxFileBytes = 5_000_000;
const maxTotalBytes = 100_000_000;
const maxFiles = 3000;
const keepSnapshots = 20;
const keepDays = 30;

type Manifest = {
  project: string;
  takenAt: string;
  /** Each file as it was before the task, by what it held. */
  files: Record<string, string>;
  /** What the task's own steps changed: the hash before and after, null for "was not there". */
  changed: Record<string, { before: string | null; after: string | null }>;
  /** The last result the project had before anything was changed. */
  check?: ProjectCheck;
  /** What each file held when the step now running began. Still here afterwards only if it was cut off. */
  running?: Record<string, string>;
  /** Files the person changed between the task's steps: taking the task back out must not lose that. */
  byHand?: Record<string, true>;
};

export const snapshotsRoot = (): string => path.join(backupsRoot(), "tasks");
const snapshotFolder = (id: string): string => path.join(snapshotsRoot(), id.replace(/[^\w-]/g, ""));
const manifestFile = (id: string): string => path.join(snapshotFolder(id), "manifest.json");

/** Where the project's files are kept as they were before the task. */
export const snapshotBefore = (id: string): string => path.join(snapshotFolder(id), "before");

/** Every file of the project with what it holds; a big one by its size and time, which is enough to see a change. */
function scan(folder: string): Map<string, { hash: string; size: number }> {
  const found = new Map<string, { hash: string; size: number }>();
  const walk = (prefix: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(path.join(folder, prefix), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.size >= maxFiles) return;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (depth < 8 && !skippedFolders.has(entry.name)) walk(relative, depth + 1);
      } else if (entry.isFile() && relative !== projectRecordFile) {
        try {
          const info = statSync(path.join(folder, relative));
          const hash = info.size > maxFileBytes
            ? `big:${info.size}:${info.mtimeMs}`
            : createHash("sha256").update(readFileSync(path.join(folder, relative))).digest("hex");
          found.set(relative, { hash, size: info.size });
        } catch { /* unreadable: not something a step could change either */ }
      }
    }
  };
  walk("", 0);
  return found;
}

function readManifest(id: string): Manifest | null {
  try {
    return JSON.parse(readFileSync(manifestFile(id), "utf8")) as Manifest;
  } catch {
    return null;
  }
}

const writeManifest = (id: string, manifest: Manifest): void => writeFileSync(manifestFile(id), JSON.stringify(manifest), "utf8");

function copyInto(from: string, to: string): void {
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** Old snapshots go: the newest few, and none older than a month. */
function prune(now: number): void {
  let ids: string[] = [];
  try { ids = readdirSync(snapshotsRoot()); } catch { return; }
  const dated = ids.map((id) => ({ id, at: Date.parse(readManifest(id)?.takenAt ?? "") || 0 })).sort((a, b) => b.at - a.at);
  dated.forEach((entry, index) => {
    if (index >= keepSnapshots || now - entry.at > keepDays * 86_400_000) rmSync(snapshotFolder(entry.id), { recursive: true, force: true });
  });
}

/**
 * Keeps the project as it is, once for a task: the first copy, from before it touched anything, is
 * the one to go back to. Throws when it cannot, and then nothing is to be changed.
 */
const retryNote = (id: string, stepId: number): string => path.join(snapshotFolder(id), `retry-${stepId}.json`);
const hashOrNone = (file: string): string | null => existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null;

/** A step left a change that failed its check: remembers what was there before it, for another go. */
export function rememberForRetry(id: string, stepId: number, folder: string, was: Map<string, Buffer>, changed: string[]): void {
  const files = changed.map((relative) => ({
    relative, before: was.get(relative)?.toString("base64") ?? null, left: hashOrNone(path.join(folder, relative))
  }));
  mkdirSync(snapshotFolder(id), { recursive: true });
  writeFileSync(retryNote(id, stepId), JSON.stringify(files), "utf8");
}

/**
 * Takes a failed try back out before the next one, so it is not built on. Only where nothing has
 * touched the files since: an edit made by hand is kept, and the try with it.
 */
export function putBackForRetry(id: string, stepId: number, folder: string): string[] {
  const note = retryNote(id, stepId);
  if (!existsSync(note)) return [];
  const files = JSON.parse(readFileSync(note, "utf8")) as { relative: string; before: string | null; left: string | null }[];
  rmSync(note, { force: true });
  if (files.some((file) => hashOrNone(path.join(folder, file.relative)) !== file.left)) return [];
  for (const file of files) {
    const target = path.join(folder, file.relative);
    if (file.before === null) rmSync(target, { force: true });
    else writeFileSync(target, Buffer.from(file.before, "base64"));
  }
  return files.map((file) => file.relative);
}

export function takeSnapshot(id: string, project: string, folder: string): void {
  if (readManifest(id)) return;
  const files: Record<string, string> = {};
  let total = 0;
  mkdirSync(snapshotFolder(id), { recursive: true });
  for (const [relative, info] of scan(folder)) {
    files[relative] = info.hash;
    if (info.size > maxFileBytes || total + info.size > maxTotalBytes) continue;
    total += info.size;
    copyInto(path.join(folder, relative), path.join(snapshotFolder(id), "before", relative));
  }
  const record = readProjectRecord(folder);
  writeManifest(id, {
    project, takenAt: new Date().toISOString(), files, changed: {},
    ...(record.ok && record.record.check ? { check: record.record.check } : {})
  });
  prune(Date.now());
}

/** Notes each file that differs from what it was when a step began. */
function noteSince(manifest: Manifest, folder: string, was: Record<string, string>): string[] {
  const now = scan(folder);
  const differing: string[] = [];
  for (const relative of new Set([...Object.keys(was), ...now.keys()])) {
    const after = now.get(relative)?.hash ?? null;
    if ((was[relative] ?? null) === after) continue;
    manifest.changed[relative] = { before: manifest.files[relative] ?? null, after };
    differing.push(relative);
  }
  return differing;
}

/** Runs one step that changes the project, and notes what it changed, however the step ends. */
export async function noteChangesOf<T>(id: string, folder: string, step: () => Promise<T>): Promise<T> {
  const was = Object.fromEntries([...scan(folder)].map(([relative, info]) => [relative, info.hash]));
  const started = readManifest(id);
  if (started) {
    // Written down first: a step the app is closed during never gets to say what it changed.
    rmSync(path.join(snapshotFolder(id), "step"), { recursive: true, force: true });
    for (const [relative, hash] of Object.entries(was)) {
      // What an earlier step changed is not in the first copy, so it is kept here.
      if (hash !== started.files[relative] && !hash.startsWith("big:")) copyInto(path.join(folder, relative), path.join(snapshotFolder(id), "step", relative));
    }
    // What differs from how the task last left it was changed by someone else.
    for (const relative of new Set([...Object.keys(started.files), ...Object.keys(started.changed), ...Object.keys(was)])) {
      const left = relative in started.changed ? started.changed[relative].after : started.files[relative] ?? null;
      if ((was[relative] ?? null) !== left) started.byHand = { ...started.byHand, [relative]: true };
    }
    writeManifest(id, { ...started, running: was });
  }
  try {
    return await step();
  } finally {
    const manifest = readManifest(id);
    if (manifest) {
      noteSince(manifest, folder, was);
      delete manifest.running;
      writeManifest(id, manifest);
    }
  }
}

/**
 * Puts back what a step had half done when it was cut off, so the next try starts from where that
 * one did. The half-done files are kept beside the snapshot. Returns the files put back.
 */
export function putBackUnfinished(id: string, folder: string): string[] {
  const manifest = readManifest(id);
  const was = manifest?.running;
  if (!manifest || !was) return [];
  const back: string[] = [];
  for (const relative of noteSince(manifest, folder, was)) {
    const target = path.join(folder, relative);
    const hash = was[relative];
    const kept = path.join(snapshotFolder(id), hash === manifest.files[relative] ? "before" : "step", relative);
    if (hash !== undefined && !existsSync(kept)) continue;
    if (existsSync(target)) copyInto(target, path.join(snapshotFolder(id), "cut-off", relative));
    if (hash === undefined) rmSync(target, { force: true });
    else copyInto(kept, target);
    manifest.changed[relative] = { before: manifest.files[relative] ?? null, after: hash ?? null };
    back.push(relative);
  }
  delete manifest.running;
  writeManifest(id, manifest);
  return back;
}

/** The files a task changed and has not put back, from its folder. */
export function changedByTask(id: string): string[] {
  return Object.entries(readManifest(id)?.changed ?? {}).filter(([, change]) => change.before !== change.after).map(([relative]) => relative);
}

export type Restored = { restored: string[]; removed: string[]; left: string[] };

/** Puts the project back as it was before the task. Null when there is nothing kept for it. */
export function restoreSnapshot(id: string, folder: string, goal: string, since: string): Restored | null {
  const manifest = readManifest(id);
  if (!manifest) return null;
  // What a cut-off step changed was never noted, and is the task's too.
  if (manifest.running) noteSince(manifest, folder, manifest.running);
  delete manifest.running;
  const result: Restored = { restored: [], removed: [], left: [] };
  const now = scan(folder);
  for (const [relative, change] of Object.entries(manifest.changed)) {
    const current = now.get(relative)?.hash ?? null;
    if (current === change.before) continue;
    const target = path.join(folder, relative);
    const kept = path.join(snapshotFolder(id), "before", relative);
    // Changed again since, or too big to have been copied: not ours to overwrite.
    if (current !== change.after || manifest.byHand?.[relative] || (change.before !== null && !existsSync(kept))) {
      result.left.push(relative);
      continue;
    }
    if (change.before === null) {
      // Moved aside rather than deleted, so even this can be got back.
      const aside = path.join(snapshotFolder(id), "removed", relative);
      mkdirSync(path.dirname(aside), { recursive: true });
      try { renameSync(target, aside); } catch { copyInto(target, aside); rmSync(target, { force: true }); }
      result.removed.push(relative);
    } else {
      copyInto(kept, target);
      result.restored.push(relative);
    }
  }
  undoRecord(folder, goal, manifest.check);
  // Writes that are now reversed are not ones for "undo that" to stop at.
  const reversed = new Set([...result.restored, ...result.removed].map((relative) => path.resolve(folder, relative).toLowerCase()));
  for (const record of readChangeJournal()) {
    if (record.at >= since && reversed.has(path.resolve(record.path).toLowerCase())) removeChangeRecord(record.id);
  }
  manifest.changed = {};
  delete manifest.byHand;
  writeManifest(id, manifest);
  return result;
}

/** The task's own lines come out of the project's record, and the last result goes back to the one before. */
function undoRecord(folder: string, goal: string, before?: ProjectCheck): void {
  const read = readProjectRecord(folder);
  if (!read.ok) return;
  const { check: _since, ...record } = read.record;
  const done = record.done.filter((item) => !item.text.includes(`: ${goal}`));
  // With nothing written in it, it is only what the task's own checks left behind.
  const empty = done.length === 0 && record.open.length === 0 && record.issues.length === 0 && record.decisions.length === 0
    && !record.purpose && !record.stack;
  if (empty) rmSync(path.join(folder, projectRecordFile), { force: true });
  else writeProjectRecord(folder, { ...record, done, ...(before ? { check: before } : {}) });
}
