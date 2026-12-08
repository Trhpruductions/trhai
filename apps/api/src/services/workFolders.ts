// Working folders for the big jobs: the frames of a narrated video, a music video's work, a long
// recording turned into a wave file before it is written out.
//
// They were made in the system's temp folder, on the system drive, which is often the fullest. A
// narrated video is rendered frame by frame as pictures before it is encoded: ten minutes at 60
// frames a second is 36,000 of them, gigabytes, on a drive that on the PC this was built on had
// 1.9 GB left. So they go where the models go (storagePlacement.ts betterDrive): a solid-state
// drive with at least 100 GB free, or else the PC's roomiest fixed drive when it has at least 10 GB
// more free than the temp folder's, in <drive>:\TRHAI-Storage\work.
// Otherwise, and off Windows, the temp folder as before.
//
// Each job removes its own folder when it ends. One a crash left behind is removed at the next
// start once it is a day old (sweepOldWork); nothing else in that folder is ever touched.

import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { betterDrive, driveLetterOf, fixedDrivesNow, type Drive } from "./storagePlacement.js";

export type WorkDeps = {
  drives?: Drive[];
  /** Where a drive's TRHAI-Storage folder goes: the tests point it at a folder of their own. */
  rootOf?: (letter: string) => string;
  temp?: string;
  platform?: string;
};

/** Every working folder's name starts with this, so the sweep knows its own. */
export const workPrefix = "trhai-";
/** A working folder this old is a crash's leftover: no job runs for a day. */
const leftoverMs = 24 * 60 * 60 * 1000;

function workFolderOn(letter: string, deps: WorkDeps): string {
  return path.join(deps.rootOf?.(letter) ?? `${letter}:/`, "TRHAI-Storage", "work");
}

/** The folder a big job's working folder goes in: the better drive's (betterDrive), or the temp folder. */
export function workParent(deps: WorkDeps = {}): string {
  const temp = deps.temp ?? tmpdir();
  if ((deps.platform ?? process.platform) !== "win32") return temp;
  try {
    const to = betterDrive(driveLetterOf(temp), deps.drives ?? fixedDrivesNow());
    if (!to) return temp;
    const parent = workFolderOn(to.letter, deps);
    mkdirSync(parent, { recursive: true });
    return parent;
  } catch {
    // A drive that cannot be written to is no reason to fail the job: the temp folder still works.
    return temp;
  }
}

/** A new working folder for one big job. The job removes it when it ends. */
export function bigWorkDir(name: string, deps: WorkDeps = {}): string {
  return mkdtempSync(path.join(workParent(deps), `${workPrefix}${name}-`));
}

/**
 * Removes the working folders a crash left in <drive>:\TRHAI-Storage\work: only folders whose
 * name says they are ours, and only a day after they were last changed. A link is never followed.
 * Returns what was removed.
 */
export function sweepOldWork(deps: WorkDeps = {}, now: number = Date.now()): string[] {
  if ((deps.platform ?? process.platform) !== "win32") return [];
  const removed: string[] = [];
  for (const drive of deps.drives ?? fixedDrivesNow()) {
    const folder = workFolderOn(drive.letter, deps);
    if (!existsSync(folder)) continue;
    for (const entry of readdirSync(folder)) {
      if (!entry.startsWith(workPrefix)) continue;
      const full = path.join(folder, entry);
      try {
        const facts = lstatSync(full);
        if (!facts.isDirectory() || facts.isSymbolicLink()) continue;
        if (now - facts.mtimeMs < leftoverMs) continue;
        rmSync(full, { recursive: true, force: true, maxRetries: 2 });
        removed.push(full);
      } catch {
        // Held open by something: the next start tries again.
      }
    }
  }
  return removed;
}
