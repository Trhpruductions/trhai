// Where the engine and the models are kept: on a solid-state drive with plenty of room, or else on
// the drive with the most room.
//
// The owner chose (2026-12-07): "Prefer SSD if roomy". A model loads from a solid-state drive in
// seconds and from a hard disk far more slowly (a 7B model took 59 s just to be read from a hard
// disk here), so a solid-state drive with at least 100 GB free wins; without one, the roomiest
// drive does, as before.
//
// They live under the user's app data folder (runtimeDir: %LOCALAPPDATA%\TRHAI\runtime), on the
// system drive - often the fullest one. On the PC this was built on that drive had 1.9 GB left
// while another had 1,317 GB, and the models were 28 GB of it.
//
// The usual path stays the usual path. When the files belong elsewhere they are put in a folder on
// the roomier drive (<drive>:\TRHAI-Storage\runtime) and the usual path becomes a junction to it:
// a link Windows follows for every program. Every version of the app, the engine, and a second
// copy of the app on the same PC (which shares the engine) keep finding everything where they
// always looked, and nothing that reads the path had to change.
//
// Two ways in:
//   - placeNewRuntime: before a copy's first download, when nothing is there yet to move.
//   - startStorageMove: when asked, for a copy whose models are already somewhere. It copies
//     everything, checks every file arrived whole, and only then, with the engine stopped,
//     points the usual path at the new place and removes the old copy.
//
// A junction is only ever removed with unlinkSync, which takes the link and leaves what it points
// to. Nothing here removes a folder recursively through a link.

import { execFile, spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync
} from "node:fs";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { engineState, restartEngine } from "./modelEngine.js";

/**
 * What a drive is made of, when Windows says: a solid-state drive loads a model in seconds, a
 * hard disk takes far longer. Settings says it, and betterDrive prefers a roomy solid-state drive.
 */
export type DriveKind = "ssd" | "hdd";

export type Drive = { letter: string; freeBytes: number; totalBytes: number; kind?: DriveKind };

/** Windows' MediaType for a physical disk: SSD, HDD, SCM (storage-class memory, faster still) or Unspecified. */
export function driveKindOf(mediaType: unknown): DriveKind | undefined {
  const type = typeof mediaType === "string" ? mediaType.trim().toUpperCase() : "";
  if (type === "SSD" || type === "SCM") return "ssd";
  if (type === "HDD") return "hdd";
  return undefined;
}

const gib = 1024 ** 3;
/** Another drive is worth it only with this much more room than where things are. */
const worthMovingBytes = 10 * gib;
/**
 * A solid-state drive with this much free is preferred over a roomier hard disk: room for every
 * model the app offers (about 30 GB), the workspace and big jobs' working files, with plenty over.
 */
export const roomySsdBytes = 100 * gib;
/** What a new copy may already have written before its first download: a few small records. */
const smallBytes = 1024 ** 2;

// ------------------------------------------------------------------ the drives

/** The drives from PowerShell's JSON: one object for one drive, a list for several. */
export function parseDrives(text: string): Drive[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const drives: Drive[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const { DeviceID, FreeSpace, Size, MediaType } = entry as Record<string, unknown>;
    const letter = typeof DeviceID === "string" ? /^([a-z]):$/i.exec(DeviceID.trim())?.[1] : undefined;
    const freeBytes = Number(FreeSpace);
    const totalBytes = Number(Size);
    if (!letter || !Number.isFinite(freeBytes) || !Number.isFinite(totalBytes) || totalBytes <= 0) continue;
    const kind = driveKindOf(MediaType);
    drives.push(kind ? { letter: letter.toUpperCase(), freeBytes, totalBytes, kind } : { letter: letter.toUpperCase(), freeBytes, totalBytes });
  }
  return drives;
}

// Each drive letter's physical disk and its MediaType. A PC where Storage's cmdlets are missing or
// refused still gets its drives, only without a kind.
const drivesScript = [
  "$kind = @{}",
  "try { $disk = @{}; " +
    "Get-PhysicalDisk -ErrorAction Stop | ForEach-Object { $disk[[string]$_.DeviceId] = [string]$_.MediaType }; " +
    "Get-Partition -ErrorAction Stop | Where-Object DriveLetter | ForEach-Object { $kind[[string]$_.DriveLetter] = $disk[[string]$_.DiskNumber] } " +
    "} catch {}",
  "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | " +
    "Select-Object DeviceID,FreeSpace,Size,@{ n = 'MediaType'; e = { $kind[$_.DeviceID.Substring(0, 1)] } } | ConvertTo-Json -Compress"
].join("; ");

type Run = (command: string, args: string[], options: { encoding: "utf8"; timeout: number; windowsHide: boolean }) => { status: number | null; stdout: string | null };

/**
 * This PC's own fixed drives and their free space: not a USB stick, a card reader, a network
 * share or a disc, any of which can be gone tomorrow. Windows only; elsewhere none, and nothing
 * is ever moved.
 *
 * TRHAI_FIXED_DRIVES (JSON, the same shape) stands in for the real ones: the tests set it to none,
 * so a test run never reads or moves anything on the PC it runs on.
 */
export function fixedDrives(run: Run = spawnSync as unknown as Run, platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): Drive[] {
  const named = env.TRHAI_FIXED_DRIVES;
  if (named !== undefined) return parseDrives(named);
  if (platform !== "win32") return [];
  const done = run("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    drivesScript
  ], { encoding: "utf8", timeout: 20_000, windowsHide: true });
  return done.status === 0 ? parseDrives(String(done.stdout ?? "")) : [];
}

/** Reads the drives without holding the API; null when they could not be read. */
export type ReadDrivesLater = () => Promise<Drive[] | null>;

/** fixedDrives in the background: the same PowerShell, run without holding the API while it starts and answers. */
export const fixedDrivesLater: ReadDrivesLater = () => {
  const named = process.env.TRHAI_FIXED_DRIVES;
  if (named !== undefined) return Promise.resolve(parseDrives(named));
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", drivesScript], { encoding: "utf8", timeout: 20_000, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : parseDrives(String(stdout ?? "")));
    });
  });
};

/** The drives are read again at most this often. */
export const drivesReadEveryMs = 60_000;

let cached: { at: number; drives: Drive[] } | null = null;
let rereading = false;

/**
 * The drives, read at most once a minute: the set-up screen asks every second while it downloads.
 * Only the very first read, at start, waits for the answer: everything placed at start needs one.
 * After that a stale answer is given at once and a fresh one read in the background. The 0.1.14
 * release check (2026-12-08) found the API held for over a minute by commands run while it
 * answered (buildInfo.ts); PowerShell here starts in a second or two on a quiet PC and up to the
 * 20 s limit on a busy one, once a minute while set-up runs. A read that fails keeps what was read
 * before, rather than showing no drives.
 */
export function fixedDrivesNow(now: number = Date.now(), later: ReadDrivesLater = fixedDrivesLater): Drive[] {
  if (!cached) {
    cached = { at: now, drives: fixedDrives() };
    return cached.drives;
  }
  if (now - cached.at > drivesReadEveryMs && !rereading) {
    // The attempt counts as the read: whatever it gives, the next is a minute away.
    cached = { at: now, drives: cached.drives };
    rereading = true;
    void later()
      .then((drives) => { if (drives && cached) cached = { at: cached.at, drives }; })
      .catch(() => { /* keep what was read before */ })
      .finally(() => { rereading = false; });
  }
  return cached.drives;
}

/** After a move: the next ask reads the drives afresh, and waits for them. */
function forgetDrives(): void {
  cached = null;
}

/** Test seam: forget what was read, as at start. */
export function forgetDrivesForTests(): void {
  cached = null;
  rereading = false;
}

/** The drive letter a path is on, upper case; null for a path without one. */
export function driveLetterOf(target: string): string | null {
  return /^([a-z]):/i.exec(target.trim())?.[1]?.toUpperCase() ?? null;
}

/** Where a folder really is: through a junction, where it points. A folder not made yet is where it would be. */
export function realLocation(dir: string): string {
  try {
    return realpathSync.native(dir);
  } catch {
    return path.resolve(dir);
  }
}

/** A solid-state drive with room to spare: what betterDrive prefers. */
export function roomySsd(drive: Drive | undefined): boolean {
  return drive?.kind === "ssd" && drive.freeBytes >= roomySsdBytes;
}

/**
 * The drive things should be on instead of the one they are on, or null to leave them:
 *   - on a solid-state drive with at least 100 GB free: stay;
 *   - else the roomiest such solid-state drive, if there is one;
 *   - else the roomiest fixed drive, when it has at least 10 GB more free.
 * A drive whose kind Windows does not report is never taken for a solid-state one.
 */
export function betterDrive(currentLetter: string | null, drives: Drive[]): Drive | null {
  if (drives.length === 0) return null;
  if (roomySsd(drives.find((drive) => drive.letter === currentLetter))) return null;
  const ssd = drives.filter(roomySsd).reduce<Drive | null>((most, drive) => (!most || drive.freeBytes > most.freeBytes ? drive : most), null);
  if (ssd) return ssd;
  const best = drives.reduce((most, drive) => (drive.freeBytes > most.freeBytes ? drive : most));
  if (best.letter === currentLetter) return null;
  const current = drives.find((drive) => drive.letter === currentLetter);
  if (current && best.freeBytes - current.freeBytes < worthMovingBytes) return null;
  return best;
}

/**
 * The folder on a drive the runtime (or the workspace) goes into: TRHAI-Storage\runtime, or
 * TRHAI-Storage-2 and on when that one already holds something. Never one with anything in it.
 */
export function storageFolderOn(letter: string, root: string = `${letter}:/`, name: "runtime" | "workspace" = "runtime"): string {
  for (let n = 1; n < 100; n += 1) {
    const folder = path.join(root, n === 1 ? "TRHAI-Storage" : `TRHAI-Storage-${n}`, name);
    if (!existsSync(folder) || readdirSync(folder).length === 0) return folder;
  }
  throw new Error(`There is no free folder name for the ${name === "runtime" ? "models" : "workspace"} on ${letter}:.`);
}

// ------------------------------------------------------------------ looking at folders

function isLink(target: string): boolean {
  try {
    return lstatSync(target).isSymbolicLink();
  } catch {
    return false;
  }
}

type FileEntry = { relative: string; size: number };

/** Every file under a folder, with its size. A link inside is not followed. */
function filesUnder(root: string): FileEntry[] {
  const found: FileEntry[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix ? path.join(prefix, entry.name) : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(full, relative);
      else if (entry.isFile()) found.push({ relative, size: statSync(full).size });
    }
  };
  if (existsSync(root)) walk(root, "");
  return found;
}

/** How much a folder holds. */
export function folderBytes(root: string): number {
  try {
    return filesUnder(realLocation(root)).reduce((sum, file) => sum + file.size, 0);
  } catch {
    return 0;
  }
}

/** Nothing there, or only the few small records a new copy writes before its first download. */
function holdsNothingYet(dir: string): boolean {
  if (!existsSync(dir)) return true;
  const files = filesUnder(dir);
  return files.every((file) => file.size < smallBytes) && files.reduce((sum, file) => sum + file.size, 0) < smallBytes;
}

// ------------------------------------------------------------------ a new copy

export type PlaceDeps = {
  drives?: Drive[];
  /** Where a drive's TRHAI-Storage folder goes: the tests point it at a folder of their own. */
  rootOf?: (letter: string) => string;
  env?: NodeJS.ProcessEnv;
  platform?: string;
};

/**
 * Before the first download: puts the runtime folder on the drive betterDrive picks, and the
 * usual path becomes a junction to it. Returns where it went; null when it stays, which is also
 * the answer for a folder TRHAI_RUNTIME_DIR names (put there on purpose), one already placed, one
 * that holds models (moved only when someone asks), or a PC where this drive is already the one.
 */
export function placeNewRuntime(runtime: string, deps: PlaceDeps = {}): string | null {
  const env = deps.env ?? process.env;
  if ((deps.platform ?? process.platform) !== "win32") return null;
  if (env.TRHAI_RUNTIME_DIR?.trim()) return null;
  if (isLink(runtime) || !holdsNothingYet(runtime)) return null;
  const to = betterDrive(driveLetterOf(runtime), deps.drives ?? fixedDrivesNow());
  if (!to) return null;

  const target = storageFolderOn(to.letter, deps.rootOf?.(to.letter));
  mkdirSync(target, { recursive: true });
  if (existsSync(runtime)) {
    // The small records already written go along; the folder is a real one here, not a link.
    for (const file of filesUnder(runtime)) {
      mkdirSync(path.dirname(path.join(target, file.relative)), { recursive: true });
      copyFileSync(path.join(runtime, file.relative), path.join(target, file.relative));
    }
    rmSync(runtime, { recursive: true, force: true });
  }
  mkdirSync(path.dirname(runtime), { recursive: true });
  symlinkSync(target, runtime, "junction");
  forgetDrives();
  return target;
}

/**
 * The workspace a new copy is about to make: where the pictures, the music videos and the apps
 * it builds are saved, under the home folder (Vexora\workspace) and so on the system drive. Put
 * on the drive betterDrive picks the same way, the usual path a junction to
 * <drive>:\TRHAI-Storage\workspace, so it is still found where the app, Explorer and the person
 * look for it. Only a workspace that does not exist yet: one that does holds someone's files and
 * stays where it is. Left alone when ASCEND_WORKSPACE names it, off Windows, or when this drive
 * is already the one. Returns where it went, or null.
 */
export function placeNewWorkspace(workspace: string, deps: PlaceDeps = {}): string | null {
  const env = deps.env ?? process.env;
  if ((deps.platform ?? process.platform) !== "win32") return null;
  if (env.ASCEND_WORKSPACE?.trim()) return null;
  if (existsSync(workspace) || isLink(workspace)) return null;
  const to = betterDrive(driveLetterOf(workspace), deps.drives ?? fixedDrivesNow());
  if (!to) return null;

  const target = storageFolderOn(to.letter, deps.rootOf?.(to.letter), "workspace");
  mkdirSync(target, { recursive: true });
  mkdirSync(path.dirname(workspace), { recursive: true });
  symlinkSync(target, workspace, "junction");
  forgetDrives();
  return target;
}

// ------------------------------------------------------------------ moving a copy's models

export type MoveJob = {
  state: "running" | "done" | "failed";
  from: string;
  to: string;
  totalBytes: number;
  doneBytes: number;
  error: string | null;
  /** Said when the move worked but something was left over, like an old file still held open. */
  note: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type MoveDeps = PlaceDeps & {
  /** Why it cannot start now - a download running - or null. */
  busy?: () => string | null;
  /** Runs `between` with the engine stopped and starts it again (modelEngine.restartEngine). */
  withEngineStopped?: (between: () => void) => Promise<unknown>;
  /** Whether the engine running belongs to another copy of the app on this PC. */
  engineIsOthers?: () => boolean;
};

let job: MoveJob | null = null;

export function storageMoveJob(): MoveJob | null {
  return job;
}

/** True while models are being moved: nothing may be downloaded into, or removed from, the folder meanwhile. */
export function movingStorage(): boolean {
  return job?.state === "running";
}

const sizeText = (bytes: number) => (bytes >= gib ? `${(bytes / gib).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`);

/** Starts moving the engine and models to another of this PC's drives, in the background. */
export function startStorageMove(runtime: string, letter: string, deps: MoveDeps = {}): { ok: true; job: MoveJob } | { ok: false; error: string } {
  const env = deps.env ?? process.env;
  if (movingStorage()) return { ok: false, error: "The models are being moved already." };
  if (env.TRHAI_RUNTIME_DIR?.trim()) {
    return { ok: false, error: "Where the models are kept is set by TRHAI_RUNTIME_DIR. Change that setting to move them." };
  }
  const busy = deps.busy?.();
  if (busy) return { ok: false, error: busy };
  if ((deps.engineIsOthers ?? (() => engineState().status === "external"))()) {
    return { ok: false, error: "Another copy of AETHQORIN on this PC is running the engine and has the models open. Close it, then move them." };
  }

  const drives = deps.drives ?? fixedDrivesNow();
  const to = drives.find((drive) => drive.letter === letter.trim().replace(/:$/, "").toUpperCase());
  if (!to) return { ok: false, error: `${letter} is not one of this PC's own drives.` };
  const from = realLocation(runtime);
  if (driveLetterOf(from) === to.letter) return { ok: false, error: `The models are on ${to.letter}: already.` };
  const files = filesUnder(from);
  if (files.length === 0) return { ok: false, error: "Nothing is installed yet. The first download goes to the best drive by itself." };
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (to.freeBytes < totalBytes + gib) {
    return { ok: false, error: `${to.letter}: has ${sizeText(to.freeBytes)} free, and moving needs about ${sizeText(totalBytes + gib)}.` };
  }

  const target = storageFolderOn(to.letter, deps.rootOf?.(to.letter));
  job = { state: "running", from, to: target, totalBytes, doneBytes: 0, error: null, note: null, startedAt: new Date().toISOString(), finishedAt: null };
  void runMove(job, runtime, files, deps);
  return { ok: true, job };
}

async function runMove(current: MoveJob, runtime: string, files: FileEntry[], deps: MoveDeps): Promise<void> {
  const { from, to } = current;
  let switched = false;
  try {
    // 1. A whole copy at the new place. The old one is untouched, and in use as before.
    for (const file of files) {
      const destination = path.join(to, file.relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(path.join(from, file.relative), destination);
      current.doneBytes += file.size;
    }
    // 2. Every file arrived whole, before anything is let go of.
    for (const file of files) {
      const arrived = await stat(path.join(to, file.relative)).catch(() => null);
      if (!arrived || arrived.size !== file.size) throw new Error(`${file.relative} did not copy whole.`);
    }

    // 3. With the engine stopped: the usual path points at the new place. Nothing thrown in here,
    //    so the engine is always started again.
    const linked = isLink(runtime);
    const aside = `${runtime}.moving-out`;
    let failed: unknown = null;
    const stopped = deps.withEngineStopped ?? ((between: () => void) => restartEngine(between));
    await stopped(() => {
      try {
        if (linked) unlinkSync(runtime); // the link only, never what it points to
        else renameSync(runtime, aside);
        try {
          symlinkSync(to, runtime, "junction");
          switched = true;
        } catch (error) {
          if (linked) symlinkSync(from, runtime, "junction");
          else renameSync(aside, runtime);
          throw error;
        }
      } catch (error) {
        failed = error;
      }
    });
    if (failed) throw failed;

    // 4. The old copy goes. It is a real folder: the old link's target, or the old folder set aside.
    const old = linked ? from : aside;
    try {
      await rm(old, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      current.note = `The models are on the new drive. The old copy at ${old} could not all be removed (a file may still be open); it can be deleted by hand.`;
    }
    current.doneBytes = current.totalBytes;
    current.state = "done";
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Only the new copy this move made is removed; the old one was never touched. Removed before the
    // move says it failed, so nobody reading that sees a half-made copy still there.
    if (!switched) await rm(to, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    current.error = /EBUSY|EPERM|EACCES/.test(reason)
      ? "A file is in use, so the models stay where they are. Close other programs that may use them (another copy of AETHQORIN) and try again."
      : `The models stay where they are: ${reason}`;
    current.state = "failed";
  } finally {
    current.finishedAt = new Date().toISOString();
    forgetDrives();
  }
}

// ------------------------------------------------------------------ for the set-up screen

export type StorageStatus = {
  /** The usual path, as every program names it. */
  path: string;
  /** Where the files really are. */
  storedAt: string;
  drive: string | null;
  /** Whether that drive is a solid-state drive or a hard disk, when Windows says. */
  driveKind: DriveKind | null;
  sizeBytes: number;
  /** A drive with much more room, to offer moving to; null when this is the right one. */
  better: Drive | null;
  move: MoveJob | null;
};

export function storageStatus(runtime: string, drives: Drive[] = fixedDrivesNow(), env: NodeJS.ProcessEnv = process.env): StorageStatus {
  const storedAt = realLocation(runtime);
  const drive = driveLetterOf(storedAt);
  const sizeBytes = folderBytes(runtime);
  // A move is offered only where one could start: not into a folder TRHAI_RUNTIME_DIR names (the
  // move refuses it), not with nothing installed (the first download is placed by itself), and not
  // while one runs. Found showing the app live: a copy with its folder named was offered a move it
  // would then refuse.
  const offer = !movingStorage() && !env.TRHAI_RUNTIME_DIR?.trim() && sizeBytes > 0;
  return {
    path: runtime,
    storedAt,
    drive,
    driveKind: drives.find((known) => known.letter === drive)?.kind ?? null,
    sizeBytes,
    better: offer ? betterDrive(drive, drives) : null,
    move: job
  };
}

export function resetStorageMoveForTests(): void {
  job = null;
  cached = null;
}
