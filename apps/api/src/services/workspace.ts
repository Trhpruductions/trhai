import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { homedir, tmpdir } from "node:os";
import { readChangeJournal, recordChange, removeChangeRecord, type ChangeRecord } from "./changeJournal.js";
// One implementation of the containment check, not two. This file had its own
// copy, identical down to the reasoning; see machinePaths.ts.
import { isInsidePath } from "./machinePaths.js";
import { backUpBeforeChange } from "./fileBackups.js";

// The one place on disk the assistant may touch.
//
// Giving a language model file access is the point at which a helpful app
// becomes a dangerous one, so the rule here is not "validate the path" but
// "resolve it and check where it landed". Every string a model produces is
// treated as hostile: "../", an absolute path, a Windows drive letter, a
// symlink, a UNC share. None of them are special-cased, because a blocklist of
// bad patterns is a list you can always add one more entry to. Instead the
// path is resolved to what the filesystem would actually use and then required
// to sit inside the workspace root.
//
// Nothing outside this directory is reachable, including the app's own source.

/**
 * Where the assistant's files live. One directory, never anywhere else.
 *
 * Under the user's home folder rather than inside the repo. The default was
 * `<cwd>/workspace`, which put every app the assistant built inside the
 * project's own source tree: it needed gitignoring to stay out of commits, it
 * would be destroyed by a clean checkout, and someone looking for the app they
 * asked for had no reason to look there. Their own Ascend folder is somewhere
 * they can find it, back it up, and open in an editor.
 *
 * ASCEND_WORKSPACE still overrides, which is what the tests use.
 */
let testWorkspaceRoot: string | undefined;

export function workspaceRoot(): string {
  const configured = process.env.ASCEND_WORKSPACE;
  if (configured) return configured;

  // A test that forgets ASCEND_WORKSPACE lands in the real workspace and
  // writes there for real. That is not hypothetical: apps/api/workspace/it-nice
  // and a stray apps/escape.txt were both left behind by test runs, and each
  // was fixed by adding the override to one more file - a fix that holds only
  // until the next test file is written without it.
  //
  // So the guarantee moves here, where forgetting is not possible. Nine test
  // files currently reach workspace code without setting the override; whether
  // any of them writes today matters less than the fact that nothing stops one
  // from starting to.
  //
  // ASCEND_WORKSPACE still wins, because the tests that set it need to know
  // the path in order to assert against it.
  if (process.env.NODE_TEST_CONTEXT) {
    testWorkspaceRoot ??= mkdtempSync(path.join(tmpdir(), "trhai-test-workspace-"));
    return testWorkspaceRoot;
  }

  return defaultWorkspaceRoot();
}

/**
 * Where a real run puts the workspace, with no test isolation in front of it.
 *
 * Separate from workspaceRoot because the guard above would otherwise make the
 * production choice untestable: a test asking workspaceRoot where the default
 * lives gets the throwaway directory and learns nothing. That is exactly what
 * happened - "the default workspace is outside the repo" started failing on the
 * commit that added the isolation, because a temp directory is indeed outside
 * the repo but is not the user's Vexora folder.
 *
 * Both properties are worth keeping, so both are kept: this function answers
 * what the policy is, workspaceRoot answers where to write right now.
 */
export function defaultWorkspaceRoot(): string {
  // homedir() is empty in some containerised environments; falling back to the
  // working directory is worse than nothing there, so it keeps the old
  // behaviour rather than writing to the filesystem root.
  const home = homedir();
  return home ? path.join(home, "Vexora", "workspace") : path.join(process.cwd(), "workspace");
}

/** Nothing bigger than this is read back; a model cannot use it and it crowds out the exchange. */
export const maxReadBytes = 100_000;
/**
 * How much of a file read_file opens. More than it shows: a long file is shown
 * as its start and end with the middle left out, and the lines in between are
 * reached by asking for them - so they have to be within reach.
 */
export const maxOpenedBytes = 5_000_000;
/** A cap on what a single write may produce. */
export const maxWriteBytes = 500_000;
/** Enough to be useful, small enough that a listing stays readable. */
export const maxListedFiles = 200;

/**
 * How much of the tree is examined before the newest are chosen from it.
 *
 * Larger than what is returned, because the walk has to see a file before it
 * can know how recent it is. Still bounded: this is a workspace of generated
 * projects, not a filesystem crawl, and an unbounded walk on a pathological
 * tree would hang the request.
 */
const maxWalkedEntries = 5_000;

/**
 * Turn a caller's path into an absolute one inside the workspace, or null.
 *
 * Null means refused. It is never an error to be logged and continued past —
 * the caller must stop.
 */


/**
 * The path the filesystem would actually use, with every symlink followed.
 *
 * `path.resolve` is lexical and does not read the disk, so it cannot see a
 * link. A path that has not been created yet cannot be resolved at all, so
 * this walks up to the nearest ancestor that does exist, resolves that, and
 * re-attaches the missing tail — which is what makes the check work for a
 * write to a file that is about to be created.
 */
function resolveRealPath(target: string): string {
  const absolute = path.resolve(target);
  const missing: string[] = [];
  let current = absolute;

  for (;;) {
    try {
      const real = realpathSync(current);
      return missing.length === 0 ? real : path.join(real, ...missing.slice().reverse());
    } catch {
      const parent = path.dirname(current);
      // Reached the filesystem root without finding anything that exists.
      if (parent === current) return absolute;
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

export function resolveInWorkspace(relativePath: string): string | null {
  if (typeof relativePath !== "string" || !relativePath.trim()) return null;

  // A NUL byte truncates the path at the system call, so a name containing one
  // can resolve to somewhere other than what was checked.
  if (relativePath.includes("\0")) return null;

  const root = path.resolve(workspaceRoot());
  const resolved = path.resolve(root, relativePath);

  // Lexical containment: catches "..", an absolute path, a drive letter.
  if (!isInsidePath(root, resolved)) return null;

  // Containment as the filesystem sees it.
  //
  // The lexical check above cannot see a symlink, and a link inside the
  // workspace pointing outside it resolves to a path that looks perfectly
  // contained. This file used to claim the opposite — that a link pointing
  // out was refused here — and that was simply wrong: nothing read the disk.
  // On Windows a junction is the same escape and needs no privileges to
  // create.
  //
  // The root is resolved too, not just the target: a workspace that itself
  // sits under a symlinked home directory would otherwise fail every check.
  const realRoot = resolveRealPath(root);
  const realTarget = resolveRealPath(resolved);
  if (!isInsidePath(realRoot, realTarget)) return null;

  // The lexical path is what the caller asked for and what it will operate
  // on. The real path was only ever needed to answer whether that is allowed.
  return resolved;
}

function ensureRoot(): string {
  const root = path.resolve(workspaceRoot());
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  return root;
}

export type WorkspaceEntry = {
  path: string;
  bytes: number;
  directory: boolean;
  /**
   * Last modification, epoch milliseconds.
   *
   * Carried because "what did TRHAI just build" is the question the work view
   * exists to answer, and it cannot be answered from a directory walk: the
   * walk is in readdir order, so reversing it gives the alphabetically last
   * file, not the newest one. The stat is already taken to get the size, so
   * this costs nothing.
   */
  modifiedAt: number;
};

/** Everything in the workspace, as paths relative to its root. */
export function listWorkspace(subdirectory = "."): WorkspaceEntry[] | null {
  const target = resolveInWorkspace(subdirectory);
  if (!target) return null;

  ensureRoot();
  if (!existsSync(target)) return [];

  const root = path.resolve(workspaceRoot());
  const found: WorkspaceEntry[] = [];

  const walk = (directory: string) => {
    if (found.length >= maxWalkedEntries) return;

    let entries: string[];
    try {
      entries = readdirSync(directory);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (found.length >= maxWalkedEntries) return;

      const full = path.join(directory, entry);
      let info: ReturnType<typeof statSync>;
      try {
        // resolveInWorkspace refuses a link that points outside the
        // workspace, so a listing that walks into one cannot lead anywhere a
        // later read would be allowed to follow.
        //
        // That claim was false until the real-path check was added — this
        // said the same thing while nothing in the codebase read the disk to
        // check. A comment asserting a guarantee is worth exactly as much as
        // the code implementing it.
        info = statSync(full);
      } catch {
        continue;
      }

      const relative = path.relative(root, full).split(path.sep).join("/");
      if (info.isDirectory()) {
        found.push({ path: relative, bytes: 0, directory: true, modifiedAt: info.mtimeMs });
        walk(full);
      } else {
        found.push({ path: relative, bytes: info.size, directory: false, modifiedAt: info.mtimeMs });
      }
    }
  };

  walk(target);

  // Newest first, then truncate — in that order.
  //
  // Stopping the walk at maxListedFiles meant the listing was whatever
  // readdir reached first, so a project created a minute ago could be missing
  // entirely while a year-old one filled the response. The work view then
  // showed six files from an unrelated old project and none of the ones that
  // had just been written, and no amount of client-side sorting could fix it:
  // the new files were never sent.
  found.sort((left, right) => right.modifiedAt - left.modifiedAt);
  return found.slice(0, maxListedFiles);
}

/**
 * Whether decoded text is really binary that was read as UTF-8.
 *
 * Decided from the content rather than the file name. The first version of
 * the Files page guessed from the extension and would have told you
 * ".git/config", "HEAD" and "COMMIT_EDITMSG" were not text — they have no
 * extension and are plainly readable. A name is a hint; the bytes are the
 * fact.
 *
 * A NUL byte is the classic signal, since text essentially never contains
 * one. Decoding binary as UTF-8 also produces replacement characters, so a
 * high proportion of those means the same thing — but a low proportion is
 * ordinary in text that has a couple of mangled characters in it, which is
 * why this is a ratio and not a presence check.
 */
export function looksBinary(content: string): boolean {
  if (content.length === 0) return false;
  if (content.includes("\u0000")) return true;

  // Sampled rather than counted in full: this runs on every read, and the
  // first few KB decide the question for any real file.
  const sample = content.slice(0, 4096);
  let replacements = 0;
  for (const character of sample) {
    if (character === "\uFFFD") replacements += 1;
  }
  return replacements / sample.length > 0.1;
}

export type ReadResult =
  | { ok: true; content: string; truncated: boolean }
  | { ok: false; reason: string };

export function readWorkspaceFile(relativePath: string): ReadResult {
  const target = resolveInWorkspace(relativePath);
  if (!target) return { ok: false, reason: "That path is outside the workspace." };

  if (!existsSync(target)) return { ok: false, reason: `There is no file at "${relativePath}".` };

  let info: ReturnType<typeof statSync>;
  try {
    info = statSync(target);
  } catch {
    return { ok: false, reason: `"${relativePath}" could not be read.` };
  }

  if (info.isDirectory()) return { ok: false, reason: `"${relativePath}" is a directory, not a file.` };

  try {
    const raw = readFileSync(target);
    const truncated = raw.byteLength > maxReadBytes;
    return {
      ok: true,
      content: raw.subarray(0, maxReadBytes).toString("utf8"),
      truncated
    };
  } catch {
    return { ok: false, reason: `"${relativePath}" could not be read.` };
  }
}

export type WriteResult = { ok: true; path: string; /** Where the version before was copied, for a file outside the workspace. */ backup?: string } | { ok: false, reason: string };

function textHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function atomicWrite(absolutePath: string, content: string): void {
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  const temp = `${absolutePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, content, "utf8");
  renameSync(temp, absolutePath);
}

export function writeWorkspaceFile(relativePath: string, content: string): WriteResult {
  const target = resolveInWorkspace(relativePath);
  if (!target) return { ok: false, reason: "That path is outside the workspace." };

  if (typeof content !== "string") return { ok: false, reason: "There is nothing to write." };
  if (Buffer.byteLength(content, "utf8") > maxWriteBytes) {
    return { ok: false, reason: "That file is too large to write." };
  }

  try {
    ensureRoot();
    const beforeText = existsSync(target) ? readFileSync(target, "utf8") : null;
    atomicWrite(target, content);
    const afterText = readFileSync(target, "utf8");
    recordChange({
      kind: "write",
      path: target,
      beforeHash: beforeText === null ? null : textHash(beforeText),
      afterHash: textHash(afterText),
      beforeText,
      afterText
    });

    const root = path.resolve(workspaceRoot());
    return { ok: true, path: path.relative(root, target).split(path.sep).join("/") };
  } catch {
    return { ok: false, reason: `"${relativePath}" could not be written.` };
  }
}

/**
 * Read a file by an already-resolved absolute path.
 *
 * The containment decision was made by the caller - see machinePaths - so this
 * does no path checking of its own. Everything else about a read is unchanged:
 * the same size cap, the same binary detection, the same truncation notice, so
 * a file outside the workspace behaves exactly like one inside it.
 */
export function readFileAt(absolutePath: string, maxBytes = maxReadBytes): ReadResult {
  if (!existsSync(absolutePath)) return { ok: false, reason: `There is no file at "${absolutePath}".` };

  let info: ReturnType<typeof statSync>;
  try {
    info = statSync(absolutePath);
  } catch {
    return { ok: false, reason: `"${absolutePath}" could not be read.` };
  }

  if (info.isDirectory()) return { ok: false, reason: `"${absolutePath}" is a directory, not a file.` };

  try {
    const raw = readFileSync(absolutePath);
    const content = raw.subarray(0, maxBytes).toString("utf8");
    if (looksBinary(content)) {
      return { ok: false, reason: `"${absolutePath}" looks like a binary file, so it was not read.` };
    }
    return { ok: true, content, truncated: raw.byteLength > maxBytes };
  } catch {
    return { ok: false, reason: `"${absolutePath}" could not be read.` };
  }
}

/** Write to an already-resolved absolute path. Containment decided by the caller. */
export function writeFileAt(absolutePath: string, content: string): WriteResult {
  if (typeof content !== "string") return { ok: false, reason: "There was nothing to write." };
  if (Buffer.byteLength(content, "utf8") > maxWriteBytes) {
    return { ok: false, reason: `That is larger than the ${maxWriteBytes / 1000}KB write limit.` };
  }

  // Outside the workspace there is no undo, so the version there now is
  // copied first, and without a copy the file is not changed (fileBackups.ts).
  let backup: string | undefined;
  if (resolveInWorkspace(absolutePath) === null) {
    try {
      backup = backUpBeforeChange(absolutePath)?.copy;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: `A copy of ${absolutePath} as it is now could not be kept (${reason}), and it is not changed without one.` };
    }
  }

  try {
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    const beforeText = existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : null;
    atomicWrite(absolutePath, content);
    const afterText = readFileSync(absolutePath, "utf8");
    recordChange({
      kind: "write",
      path: absolutePath,
      beforeHash: beforeText === null ? null : textHash(beforeText),
      afterHash: textHash(afterText),
      beforeText,
      afterText
    });
    return { ok: true, path: absolutePath, ...(backup ? { backup } : {}) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `Could not write ${absolutePath}: ${reason}` };
  }
}

/**
 * Rename or move a file or folder, by already-resolved absolute paths. Nothing is written over:
 * whatever is at the destination stays, and the move does not happen.
 */
export function moveFileAt(from: string, to: string): { ok: true } | { ok: false; reason: string } {
  if (!existsSync(from)) return { ok: false, reason: `There is nothing at ${from}.` };
  if (path.resolve(from) === path.resolve(to)) return { ok: false, reason: "It is already there under that name." };
  // Renaming only the capitals of a name is the same file to Windows.
  if (existsSync(to) && path.resolve(from).toLowerCase() !== path.resolve(to).toLowerCase()) {
    return { ok: false, reason: `There is already something at ${to}, and it is not written over.` };
  }
  try {
    const folder = statSync(from).isDirectory();
    if (folder && path.resolve(to).toLowerCase().startsWith(`${path.resolve(from).toLowerCase()}${path.sep}`)) {
      return { ok: false, reason: "A folder cannot be moved inside itself." };
    }
    const hash = folder ? "folder" : textHash(readFileSync(from, "utf8"));
    mkdirSync(path.dirname(to), { recursive: true });
    renameSync(from, to);
    recordChange({ kind: "move", path: to, from, beforeHash: hash, afterHash: hash, beforeText: null, afterText: "" });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** A move goes back the way it came, if both ends are still as the move left them. */
function undoMove(record: ChangeRecord, relative: string, target: string): WorkspaceUndoResult {
  const from = typeof record.from === "string" ? resolveInWorkspace(record.from) : null;
  if (!from || !existsSync(target)) return { ok: false, status: 409, reason: `"${relative}" is missing, or where it was is outside the workspace. Nothing was undone.` };
  if (existsSync(from) && from.toLowerCase() !== target.toLowerCase()) {
    return { ok: false, status: 409, reason: `Something else is now where "${relative}" was. Nothing was undone.` };
  }
  try {
    mkdirSync(path.dirname(from), { recursive: true });
    renameSync(target, from);
    removeChangeRecord(record.id);
    return { ok: true, path: path.relative(path.resolve(workspaceRoot()), from).split(path.sep).join("/"), action: "restored" };
  } catch {
    return { ok: false, status: 500, reason: `Could not move "${relative}" back.` };
  }
}

export type WorkspaceUndoCandidate = { id: string; path: string; created: boolean };
export type WorkspaceUndoResult =
  | { ok: true; path: string; action: "deleted" | "restored" }
  | { ok: false; status: 400 | 404 | 409 | 500; reason: string };

function relativePathForChange(record: ChangeRecord): string | null {
  if (typeof record.path !== "string" || !path.isAbsolute(record.path)) return null;
  const root = path.resolve(workspaceRoot());
  const absolute = path.resolve(record.path);
  const relative = path.relative(root, absolute);
  if (!relative || relative === "." || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  const portable = relative.split(path.sep).join("/");
  const resolved = resolveInWorkspace(portable);
  if (!resolved || path.resolve(resolved) !== absolute) return null;
  return portable;
}

/** The newest journal entry that is still lexically and physically in this workspace. */
export function latestWorkspaceUndo(): WorkspaceUndoCandidate | null {
  const records = readChangeJournal();
  for (const record of [...records].reverse()) {
    const relative = relativePathForChange(record);
    if (!relative || typeof record.id !== "string" || typeof record.afterHash !== "string") continue;
    return { id: record.id, path: relative, created: record.beforeHash === null };
  }
  return null;
}

/** Undo one explicit workspace journal entry, refusing stale or out-of-scope paths. */
export function undoWorkspaceChange(id: unknown): WorkspaceUndoResult {
  if (typeof id !== "string" || !id.trim()) {
    return { ok: false, status: 400, reason: "A change id is required." };
  }

  const record = readChangeJournal().find((entry) => entry.id === id);
  if (!record) return { ok: false, status: 404, reason: "That change is no longer available to undo." };

  const relative = relativePathForChange(record);
  if (!relative) return { ok: false, status: 404, reason: "That change is outside this workspace." };
  const target = resolveInWorkspace(relative);
  if (record.kind === "move" && target) return undoMove(record, relative, target);
  if (!target || !existsSync(target)) {
    return { ok: false, status: 409, reason: `"${relative}" is missing or no longer inside the workspace. Nothing was undone.` };
  }

  let currentText: string;
  try {
    if (statSync(target).isDirectory()) {
      return { ok: false, status: 409, reason: `"${relative}" is not a file. Nothing was undone.` };
    }
    currentText = readFileSync(target, "utf8");
  } catch {
    return { ok: false, status: 409, reason: `"${relative}" could not be verified. Nothing was undone.` };
  }

  if (textHash(currentText) !== record.afterHash) {
    return { ok: false, status: 409, reason: `"${relative}" changed after this action. Nothing was undone.` };
  }

  const created = record.beforeHash === null;
  if (created ? record.beforeText !== null : typeof record.beforeText !== "string" || textHash(record.beforeText) !== record.beforeHash) {
    return { ok: false, status: 409, reason: `The saved history for "${relative}" is incomplete. Nothing was undone.` };
  }

  let changed = false;
  try {
    if (created) unlinkSync(target);
    else atomicWrite(target, record.beforeText as string);
    changed = true;
    if (!removeChangeRecord(record.id)) throw new Error("The history entry was already removed.");
    return { ok: true, path: relative, action: created ? "deleted" : "restored" };
  } catch {
    if (changed) {
      try {
        atomicWrite(target, currentText);
      } catch {
        // The failure response below is still truthful if rollback also fails.
      }
    }
    return { ok: false, status: 500, reason: `Could not safely finish undoing "${relative}".` };
  }
}

/**
 * Skipped when walking a real project.
 *
 * A node_modules folder is tens of thousands of files nobody asked about, and
 * walking into one exhausts the entry cap before reaching any of the source
 * the assistant was pointed at - a listing of a project that shows only its
 * dependencies is worse than no listing, because it looks like an answer.
 */
const uninterestingDirectories = new Set([
  "node_modules", ".git", ".next", "dist", "build", "out",
  "coverage", ".cache", "venv", ".venv", "__pycache__", "target"
]);

/**
 * List a directory by an already-resolved absolute path.
 *
 * Containment was decided by the caller - see machinePaths - so this walks
 * whatever it is given. Depth-limited and capped for the same reason the
 * workspace walk is: a listing is for orienting in a project, not for
 * enumerating a disk.
 */
export function listDirectoryAt(absolutePath: string, maxDepth = 3): WorkspaceEntry[] | null {
  if (!existsSync(absolutePath)) return null;

  const found: WorkspaceEntry[] = [];
  const root = path.resolve(absolutePath);

  const walk = (directory: string, depth: number) => {
    if (found.length >= maxWalkedEntries || depth > maxDepth) return;

    let entries: string[];
    try {
      entries = readdirSync(directory);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (found.length >= maxWalkedEntries) return;
      if (uninterestingDirectories.has(entry)) continue;

      const full = path.join(directory, entry);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(full);
      } catch {
        continue;
      }

      const relative = path.relative(root, full).split(path.sep).join("/");
      if (info.isDirectory()) {
        found.push({ path: relative, bytes: 0, directory: true, modifiedAt: info.mtimeMs });
        walk(full, depth + 1);
      } else {
        found.push({ path: relative, bytes: info.size, directory: false, modifiedAt: info.mtimeMs });
      }
    }
  };

  walk(root, 0);
  // Newest first: in a project someone is working on, what changed recently is
  // almost always what they mean.
  return found.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

// ---- the Files workspace ---------------------------------------------------
//
// listWorkspace walks the whole tree and keeps the newest 200, which answers
// "what did TRHAI just build" and nothing else: with seventy-odd projects in
// the workspace, a folder view built on it would silently miss most of them.
// These read one folder at a time, as it is opened, so nothing is left out
// without saying so.

export type DirectoryEntry = {
  name: string;
  /** Relative to the workspace root, with forward slashes. */
  path: string;
  directory: boolean;
  bytes: number;
  modifiedAt: number;
  /** How many entries a folder holds, when it could be read. */
  items?: number;
};

/** More than this in one folder is cut, and said to be. */
export const maxDirectoryEntries = 1_000;

/** Folders skipped by name search, as search_files skips them: dependencies and build output. */
const searchSkippedFolders = new Set(["node_modules", ".git", "dist", ".next", "build", "coverage", ".cache"]);

/** An absolute path inside the workspace, as the workspace-relative path the API speaks. */
export function workspaceRelative(full: string): string {
  return path.relative(path.resolve(workspaceRoot()), full).split(path.sep).join("/");
}

/**
 * One folder's contents, folders first, then by name as a person sorts them
 * ("item2" before "item10"). "missing" and "not-a-folder" are answers, not
 * errors; null is a path outside the workspace, refused.
 */
export function listDirectory(subdirectory = "."):
  | { kind: "ok"; entries: DirectoryEntry[]; truncated: boolean }
  | { kind: "missing" } | { kind: "not-a-folder" } | null {
  const target = resolveInWorkspace(subdirectory);
  if (!target) return null;
  ensureRoot();

  let names: string[];
  try {
    if (!statSync(target).isDirectory()) return { kind: "not-a-folder" };
    names = readdirSync(target);
  } catch {
    return { kind: "missing" };
  }

  const entries: DirectoryEntry[] = [];
  for (const name of names) {
    if (entries.length >= maxDirectoryEntries) break;
    const full = path.join(target, name);
    const relative = workspaceRelative(full);
    // A link that leads out of the workspace is not listed: its size and date
    // are facts about somewhere this app does not show.
    if (!resolveInWorkspace(relative)) continue;
    let info: ReturnType<typeof statSync>;
    try {
      info = statSync(full);
    } catch {
      continue;
    }
    const entry: DirectoryEntry = { name, path: relative, directory: info.isDirectory(), bytes: info.isDirectory() ? 0 : info.size, modifiedAt: info.mtimeMs };
    if (entry.directory) {
      try {
        entry.items = readdirSync(full).length;
      } catch {
        // Unreadable: the folder is still listed, without a count.
      }
    }
    entries.push(entry);
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  entries.sort((a, b) => Number(b.directory) - Number(a.directory) || collator.compare(a.name, b.name));
  return { kind: "ok", entries, truncated: names.length > entries.length && entries.length >= maxDirectoryEntries };
}

/** Files and folders whose name contains `query`, anywhere under `subdirectory`; newest first. */
export function findByName(subdirectory: string, query: string, limit = 100): { entries: DirectoryEntry[]; truncated: boolean } | null {
  const target = resolveInWorkspace(subdirectory);
  if (!target) return null;
  ensureRoot();
  const needle = query.trim().toLowerCase();
  if (!needle) return { entries: [], truncated: false };

  const found: DirectoryEntry[] = [];
  let walked = 0;
  let truncated = false;
  const walk = (directory: string) => {
    if (truncated) return;
    let names: string[];
    try {
      names = readdirSync(directory);
    } catch {
      return;
    }
    for (const name of names) {
      if (truncated) return;
      if (walked >= maxWalkedEntries) {
        truncated = true;
        return;
      }
      walked += 1;
      const full = path.join(directory, name);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (name.toLowerCase().includes(needle)) {
        found.push({ name, path: workspaceRelative(full), directory: info.isDirectory(), bytes: info.isDirectory() ? 0 : info.size, modifiedAt: info.mtimeMs });
        if (found.length >= limit) {
          truncated = true;
          return;
        }
      }
      if (info.isDirectory() && !searchSkippedFolders.has(name) && resolveInWorkspace(workspaceRelative(full))) walk(full);
    }
  };
  walk(target);
  return { entries: found.sort((a, b) => b.modifiedAt - a.modifiedAt), truncated };
}

/**
 * Media a page may show from the workspace: pictures, sound, video. Nothing a
 * browser would run - no HTML, no SVG, which can carry script - so serving one
 * can never execute anything in the API's own origin.
 */
const mediaTypes: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".bmp": "image/bmp", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4"
};

export function mediaTypeOf(relativePath: string): string | null {
  return mediaTypes[path.extname(relativePath).toLowerCase()] ?? null;
}

/** The file behind a media preview, or why there is none. */
export function workspaceMedia(relativePath: string):
  | { ok: true; absolutePath: string; contentType: string }
  | { ok: false; status: 400 | 404 | 415; reason: string } {
  const target = resolveInWorkspace(relativePath);
  if (!target) return { ok: false, status: 400, reason: "That path is outside the workspace." };
  const contentType = mediaTypeOf(relativePath);
  if (!contentType) return { ok: false, status: 415, reason: "Only pictures, sound and video are shown this way." };
  try {
    if (!statSync(target).isFile()) return { ok: false, status: 404, reason: "There is no file there." };
  } catch {
    return { ok: false, status: 404, reason: "There is no file there." };
  }
  return { ok: true, absolutePath: target, contentType };
}

/**
 * When anything inside a folder last changed: the newest file's time, not the
 * folder's own, which only moves when an entry is added or removed directly in
 * it - a rebuilt app rewrites its files in place and the folder never notices.
 * Dependencies and build output are skipped, and the walk is bounded.
 */
export function newestChange(subdirectory: string, maxEntries = 500): number | null {
  const target = resolveInWorkspace(subdirectory);
  if (!target) return null;
  let newest: number | null = null;
  let seen = 0;
  const walk = (directory: string) => {
    let names: string[];
    try {
      names = readdirSync(directory);
    } catch {
      return;
    }
    for (const name of names) {
      if (seen >= maxEntries) return;
      seen += 1;
      const full = path.join(directory, name);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (info.isDirectory()) {
        if (!searchSkippedFolders.has(name)) walk(full);
      } else if (newest === null || info.mtimeMs > newest) {
        newest = info.mtimeMs;
      }
    }
  };
  walk(target);
  return newest;
}

/** A workspace file's size and when it last changed, or null if it cannot be read. */
export function fileFacts(relativePath: string): { bytes: number; modifiedAt: number } | null {
  const target = resolveInWorkspace(relativePath);
  if (!target) return null;
  try {
    const info = statSync(target);
    return info.isFile() ? { bytes: info.size, modifiedAt: info.mtimeMs } : null;
  } catch {
    return null;
  }
}
