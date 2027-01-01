import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { childEnvironment } from "./childEnv.js";
import { isInsidePath } from "./machinePaths.js";

// Git, for the assistant: see what changed, read the history, commit, branch.
//
// Six tools and no more. Nothing here pulls, resets, rebases, cleans, stashes or
// deletes a branch: each of those can throw away work, and run_command - which
// the owner controls with the machine-access switch - is where they belong. What
// is here can always be undone with ordinary git: a commit can be amended or
// reverted, a branch switched back.
//
// The one that reaches another machine is git_push (gitPush.ts), added after the
// owner chose to allow it (2026-12-11). It is an external action, so it is held
// for a yes that names the remote and the branch; it never forces, never deletes
// a remote branch, never runs a program the repository names, and uses only the
// sign-in the person's own git already has: it never asks for, reads or passes
// a password.
//
// The part that needs care is that git runs programs a repository names. A
// repository's own settings (.git/config, which is not cloned but is copied
// with a zipped folder) can set core.fsmonitor, which `git status` runs; a
// clean filter, which `git add` and `git status` run; a pager; a diff driver.
// Hooks run on every commit. A model running `git status` in a folder that
// arrived from the internet should not be how a program in it gets started.
// So every call:
//   - overrides core.fsmonitor, core.pager and core.hooksPath on the command
//     line, where they beat anything the repository says;
//   - passes --no-ext-diff and --no-textconv to anything that diffs;
//   - and refuses outright a repository whose own settings name a filter or a
//     signing program, the two that cannot be switched off from outside
//     without breaking what they are for (git-lfs's own filters are allowed).
// The user's global and system settings are theirs and are left alone.

export type GitRun =
  | { ok: true; stdout: string; stderr: string }
  | { ok: false; stdout: string; stderr: string; code: number | null; missing?: boolean; timedOut?: boolean; tooLarge?: boolean };

/** An empty directory, so that core.hooksPath points at no hooks at all. */
let emptyHooks: string | undefined;
function noHooksDirectory(): string {
  emptyHooks ??= mkdtempSync(path.join(tmpdir(), "trhai-git-no-hooks-"));
  return emptyHooks.replace(/\\/g, "/");
}

/**
 * The environment git runs in: the service's, without its secrets and without
 * any GIT_* variable that would point git somewhere other than the folder it
 * was started in (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE...).
 */
function gitEnvironment(ceiling?: string): NodeJS.ProcessEnv {
  const env = childEnvironment();
  for (const name of Object.keys(env)) {
    if (/^GIT_/i.test(name)) delete env[name];
  }
  env.GIT_TERMINAL_PROMPT = "0";
  // A read must not take the index lock out from under the user's own git.
  env.GIT_OPTIONAL_LOCKS = "0";
  // Git's messages in English, which is what the errors below are read from.
  env.LC_ALL = "C";
  env.LANGUAGE = "C";
  if (ceiling) env.GIT_CEILING_DIRECTORIES = ceiling;
  return env;
}

const maxOutput = 16 * 1024 * 1024;

export function runGit(
  cwd: string,
  args: string[],
  options: { ceiling?: string; timeoutMs?: number; env?: Record<string, string> } = {}
): Promise<GitRun> {
  const fullArgs = [
    "-c", "core.fsmonitor=false",
    "-c", `core.hooksPath=${noHooksDirectory()}`,
    "-c", "core.pager=cat",
    "-c", "color.ui=false",
    "-c", "core.quotepath=false",
    "--no-pager",
    ...args
  ];
  return new Promise((resolve) => {
    execFile("git", fullArgs, {
      cwd,
      env: { ...gitEnvironment(options.ceiling), ...(options.env ?? {}) },
      timeout: options.timeoutMs ?? 60_000,
      maxBuffer: maxOutput,
      windowsHide: true,
      encoding: "utf8"
    }, (error, stdout, stderr) => {
      if (!error) {
        resolve({ ok: true, stdout, stderr });
        return;
      }
      const failure = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null; code?: unknown };
      resolve({
        ok: false,
        stdout: stdout ?? "",
        stderr: stderr ?? "",
        code: typeof failure.code === "number" ? failure.code : null,
        missing: failure.code === "ENOENT",
        timedOut: failure.killed === true && failure.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
        tooLarge: failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
      });
    });
  });
}

/** What git said, for a reply: its own error lines, without the hints. */
export function gitSaid(run: GitRun): string {
  const text = `${run.stderr}\n${run.stdout}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^hint:/i.test(line) && !/^warning: in the working copy of/i.test(line))
    .join(" ")
    .replace(/^(?:fatal|error):\s*/i, "");
  return text.length > 400 ? `${text.slice(0, 400)}...` : text || "no reason given";
}

export function failureText(run: GitRun & { ok: false }): string {
  if (run.missing) return "Git is not installed on this PC (or not on the PATH), so nothing was run.";
  if (run.timedOut) return "Git did not answer within a minute and was stopped.";
  if (run.tooLarge) return "Git's answer was too large to read (over 16 MB). Ask about one file.";
  return `Git said: ${gitSaid(run)}`;
}

export type Repository = { top: string; gitDir: string };

/**
 * A path git reported, spelled the way the caller spelled the folder it asked about.
 *
 * Git answers with the long, real form of a path; the caller may hold the same
 * folder under another spelling - a Windows 8.3 short name (C:\Users\RUNNER~1),
 * a junction, a different case. Compared as text the two never match: on CI a
 * workspace folder that was itself the repository was reported as "inside the
 * repository at" itself, and as "not in a repository of its own" because the
 * long spelling was not inside the short-spelled workspace. Re-expressed from
 * the caller's folder, both checks compare like with like.
 */
export function inCallersSpelling(dir: string, reported: string): string {
  try {
    return path.resolve(dir, path.relative(realpathSync.native(dir), realpathSync.native(reported)));
  } catch {
    return path.resolve(reported);
  }
}

/**
 * The repository a folder is in, if it is in one.
 *
 * `ceiling` stops git looking above a folder: without access to the rest of
 * the disk, a workspace folder that is not a repository must not be answered
 * for by a repository its parent happens to be in.
 */
export async function repositoryAt(dir: string, ceiling?: string): Promise<{ ok: true; repo: Repository } | { ok: false; content: string }> {
  try {
    if (!statSync(dir).isDirectory()) return { ok: false, content: `${dir} is a file, not a folder.` };
  } catch {
    return { ok: false, content: `There is no folder at ${dir}.` };
  }
  const run = await runGit(dir, ["rev-parse", "--show-toplevel", "--absolute-git-dir"], { ceiling });
  if (!run.ok) {
    if (run.missing || run.timedOut) return { ok: false, content: failureText(run) };
    if (/not a git repository/i.test(run.stderr)) {
      return { ok: false, content: `${dir} is not in a git repository, so there is nothing for git to show or record there.` };
    }
    if (/dubious ownership/i.test(run.stderr)) {
      return { ok: false, content: `Git will not work in ${dir}: the folder belongs to another Windows user, and git refuses such folders until they are marked safe. Nothing was run.` };
    }
    return { ok: false, content: failureText(run) };
  }
  const [top, gitDir] = run.stdout.split(/\r?\n/).map((line) => line.trim());
  if (!top) {
    // A bare repository, or the inside of a .git folder: no working tree to talk about.
    return { ok: false, content: `${dir} is inside a repository's own .git folder, not its files.` };
  }
  return { ok: true, repo: { top: inCallersSpelling(dir, top), gitDir: inCallersSpelling(dir, gitDir) } };
}

export type ConfigEntry = { scope: string; key: string; value: string };

export async function readConfig(top: string): Promise<ConfigEntry[]> {
  const run = await runGit(top, ["config", "--list", "--show-scope", "--includes", "-z"]);
  if (!run.ok) return [];
  const fields = run.stdout.split("\0");
  const entries: ConfigEntry[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const scope = fields[index];
    const pair = fields[index + 1];
    const newline = pair.indexOf("\n");
    entries.push({
      scope,
      key: (newline === -1 ? pair : pair.slice(0, newline)).toLowerCase(),
      value: newline === -1 ? "" : pair.slice(newline + 1)
    });
  }
  return entries;
}

const programSetting = /^(?:filter\.[^.]+\.(?:clean|smudge|process)|gpg\.(?:[^.]+\.)?(?:program|defaultkeycommand))$/;
const gitLfs = /^git-lfs (?:clean|smudge|filter-process)\b/;

/**
 * The settings in a repository's own config that would have git start a
 * program the repository chose. Empty when there are none.
 */
export function programSettings(entries: ConfigEntry[]): string[] {
  return entries
    .filter((entry) => (entry.scope === "local" || entry.scope === "worktree") && programSetting.test(entry.key))
    .filter((entry) => !(entry.key.startsWith("filter.") && gitLfs.test(entry.value.trim())))
    .map((entry) => entry.key);
}

/** Refuse a repository whose own settings name a program; null when it is fine. */
export async function refusalForProgramSettings(repo: Repository): Promise<string | null> {
  const named = programSettings(await readConfig(repo.top));
  if (named.length === 0) return null;
  return `Nothing was run: this repository's own settings tell git to start a program (${named.join(", ")}). `
    + "That is how a downloaded folder could run code the moment git looks at it, so I leave git in this one to you.";
}

/** The commit hooks this repository has, which a commit from here does not run. */
async function commitHooks(repo: Repository): Promise<string[]> {
  const entries = await readConfig(repo.top);
  const configured = entries.filter((entry) => entry.scope !== "command" && entry.key === "core.hookspath").pop()?.value;
  const dir = configured ? path.resolve(repo.top, configured) : path.join(repo.gitDir, "hooks");
  return ["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit"].filter((name) => existsSync(path.join(dir, name)));
}

/** A path the user named, as git wants it: relative to the repository, forward slashes, and inside it. */
export function pathInRepository(top: string, given: string): string | null {
  if (typeof given !== "string" || !given.trim() || given.includes("\0")) return null;
  const absolute = path.resolve(top, given.trim());
  if (absolute === path.resolve(top) || !isInsidePath(top, absolute)) return null;
  const relative = path.relative(top, absolute).split(path.sep).join("/");
  // .git itself is not a file of the project.
  if (/^\.git(?:\/|$)/i.test(relative)) return null;
  return relative;
}

// --- status -----------------------------------------------------------------

export type StatusEntry = { path: string; from?: string; index: string; tree: string };
export type ParsedStatus = {
  branch: string | null;
  detached: boolean;
  noCommits: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  upstreamGone: boolean;
  entries: StatusEntry[];
};

const unmerged = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** `git status --porcelain=v1 -b -z`, read. */
export function parseStatus(output: string): ParsedStatus {
  const fields = output.split("\0");
  const status: ParsedStatus = {
    branch: null, detached: false, noCommits: false, upstream: null, ahead: 0, behind: 0, upstreamGone: false, entries: []
  };
  let index = 0;
  if (fields[0]?.startsWith("## ")) {
    const header = fields[0].slice(3);
    index = 1;
    if (header.startsWith("No commits yet on ")) {
      status.noCommits = true;
      status.branch = header.slice("No commits yet on ".length).trim();
    } else if (header.startsWith("Initial commit on ")) {
      status.noCommits = true;
      status.branch = header.slice("Initial commit on ".length).trim();
    } else if (/^HEAD \(no branch\)/.test(header)) {
      status.detached = true;
    } else {
      const track = /\s\[([^\]]*)\]$/.exec(header);
      const names = track ? header.slice(0, track.index) : header;
      const split = names.indexOf("...");
      status.branch = split === -1 ? names.trim() : names.slice(0, split).trim();
      status.upstream = split === -1 ? null : names.slice(split + 3).trim();
      if (track) {
        status.upstreamGone = /\bgone\b/.test(track[1]);
        status.ahead = Number(/ahead (\d+)/.exec(track[1])?.[1] ?? 0);
        status.behind = Number(/behind (\d+)/.exec(track[1])?.[1] ?? 0);
      }
    }
  }
  for (; index < fields.length; index++) {
    const field = fields[index];
    if (field.length < 4) continue;
    const entry: StatusEntry = { index: field[0], tree: field[1], path: field.slice(3) };
    if (entry.index === "R" || entry.index === "C" || entry.tree === "R" || entry.tree === "C") {
      entry.from = fields[++index];
    }
    status.entries.push(entry);
  }
  return status;
}

const changeWords: Record<string, string> = {
  M: "modified", A: "new", D: "deleted", R: "renamed", C: "copied", T: "type changed"
};

function described(entry: StatusEntry, code: string): string {
  const word = changeWords[code] ?? "changed";
  if ((code === "R" || code === "C") && entry.from) return `${entry.path} (${word} from ${entry.from})`;
  return `${entry.path} (${word})`;
}

function listed(label: string, items: string[]): string | null {
  if (items.length === 0) return null;
  const shown = items.slice(0, 40);
  const more = items.length > shown.length ? `; and ${items.length - shown.length} more` : "";
  return `${label} (${items.length}): ${shown.join("; ")}${more}`;
}

export function branchLine(status: ParsedStatus): string {
  if (status.detached) return "Not on a branch (a detached HEAD: commits made now belong to no branch).";
  if (status.noCommits) return `On branch ${status.branch}, with no commits yet.`;
  if (!status.upstream) return `On branch ${status.branch}.`;
  if (status.upstreamGone) return `On branch ${status.branch}; its upstream ${status.upstream} no longer exists.`;
  if (!status.ahead && !status.behind) return `On branch ${status.branch}, level with ${status.upstream}.`;
  const parts = [
    status.ahead ? `${status.ahead} commit${status.ahead === 1 ? "" : "s"} ahead of` : "",
    status.behind ? `${status.behind} commit${status.behind === 1 ? "" : "s"} behind` : ""
  ].filter(Boolean);
  return `On branch ${status.branch}, ${parts.join(" and ")} ${status.upstream}.`;
}

export function describeStatus(top: string, status: ParsedStatus): string {
  const staged: string[] = [];
  const unstaged: string[] = [];
  const untracked: string[] = [];
  const conflicts: string[] = [];
  for (const entry of status.entries) {
    const pair = entry.index + entry.tree;
    if (pair === "??") untracked.push(entry.path);
    else if (unmerged.has(pair)) conflicts.push(entry.path);
    else {
      if (entry.index !== " ") staged.push(described(entry, entry.index));
      if (entry.tree !== " ") unstaged.push(described(entry, entry.tree));
    }
  }
  const lines = [`Repository: ${top}`, branchLine(status)];
  const groups = [
    listed("Conflicts to resolve", conflicts),
    listed("Staged for the next commit", staged),
    listed("Changed but not staged", unstaged),
    listed("Untracked (new, never added)", untracked)
  ].filter((line): line is string => line !== null);
  if (groups.length === 0) lines.push("Nothing to commit: every file matches the last commit.");
  else lines.push(...groups);
  return lines.join("\n");
}

export async function readStatus(repo: Repository): Promise<{ ok: true; status: ParsedStatus } | { ok: false; content: string }> {
  const run = await runGit(repo.top, ["status", "--porcelain=v1", "-b", "-z", "--untracked-files=all"]);
  if (!run.ok) return { ok: false, content: failureText(run) };
  return { ok: true, status: parseStatus(run.stdout) };
}

export async function gitStatus(repo: Repository): Promise<{ ok: boolean; content: string }> {
  const read = await readStatus(repo);
  if (!read.ok) return read;
  return { ok: true, content: describeStatus(repo.top, read.status) };
}

// --- log --------------------------------------------------------------------

export async function gitLog(repo: Repository, options: { count?: number; file?: string } = {}): Promise<{ ok: boolean; content: string }> {
  const count = Math.min(50, Math.max(1, Math.floor(Number(options.count) || 10)));
  let file: string | null = null;
  if (options.file) {
    file = pathInRepository(repo.top, options.file);
    if (!file) return { ok: false, content: `${options.file} is not a file inside ${repo.top}.` };
  }
  const args = ["--literal-pathspecs", "log", `-n${count}`, "--date=short", "--format=%h%x1f%ad%x1f%an%x1f%s%x1e"];
  if (file) args.push("--follow", "--", file);
  const run = await runGit(repo.top, args);
  if (!run.ok) {
    if (/does not have any commits yet|bad default revision/i.test(run.stderr)) {
      return { ok: true, content: `Repository: ${repo.top}\nNo commits yet.` };
    }
    return { ok: false, content: failureText(run) };
  }
  const commits = run.stdout.split("\x1e").map((record) => record.trim()).filter(Boolean).map((record) => {
    const [hash, date, author, subject] = record.split("\x1f");
    return `${hash}  ${date}  ${author}: ${subject}`;
  });
  if (commits.length === 0) {
    return { ok: true, content: `Repository: ${repo.top}\n${file ? `No commits have touched ${file}.` : "No commits yet."}` };
  }
  const heading = file
    ? `The last ${commits.length === 1 ? "commit" : `${commits.length} commits`} that changed ${file}, newest first:`
    : `The last ${commits.length === 1 ? "commit" : `${commits.length} commits`}, newest first:`;
  return { ok: true, content: [`Repository: ${repo.top}`, heading, ...commits].join("\n") };
}

// --- diff -------------------------------------------------------------------

const diffLimit = 12_000;

function clipped(text: string): string {
  if (text.length <= diffLimit) return text;
  const cut = text.lastIndexOf("\n", diffLimit);
  const kept = text.slice(0, cut > 0 ? cut : diffLimit);
  return `${kept}\n... (the rest is cut: ${text.length - kept.length} more characters. Ask about one file to see all of it.)`;
}

/** A commit the user named, checked to be one; null when it is not. */
async function commitNamed(repo: Repository, given: string): Promise<string | null> {
  const name = given.trim();
  if (!name || name.startsWith("-") || /[\s\0]/.test(name)) return null;
  const run = await runGit(repo.top, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${name}^{commit}`]);
  return run.ok ? run.stdout.trim() : null;
}

export async function gitDiff(
  repo: Repository,
  options: { staged?: boolean; file?: string; commit?: string } = {}
): Promise<{ ok: boolean; content: string }> {
  let file: string | null = null;
  if (options.file) {
    file = pathInRepository(repo.top, options.file);
    if (!file) return { ok: false, content: `${options.file} is not a file inside ${repo.top}.` };
  }
  const tail = file ? ["--", file] : [];
  const noPrograms = ["--no-ext-diff", "--no-textconv"];

  if (options.commit) {
    const sha = await commitNamed(repo, options.commit);
    if (!sha) return { ok: false, content: `There is no commit called "${options.commit}" in ${repo.top}.` };
    const run = await runGit(repo.top, [
      "--literal-pathspecs", "show", ...noPrograms, "--patch-with-stat", "--date=short",
      "--format=Commit %h, %ad, by %an:%n%n    %s%n", sha, ...tail
    ]);
    if (!run.ok) return { ok: false, content: failureText(run) };
    return { ok: true, content: `Repository: ${repo.top}\n${clipped(run.stdout.trimEnd())}` };
  }

  const run = await runGit(repo.top, [
    "--literal-pathspecs", "diff", ...noPrograms, ...(options.staged ? ["--cached"] : []), "--patch-with-stat", ...tail
  ]);
  if (!run.ok) return { ok: false, content: failureText(run) };
  if (run.stdout.trim()) return { ok: true, content: `Repository: ${repo.top}\n${clipped(run.stdout.trimEnd())}` };

  // Nothing in this diff: say what there is instead, so "no changes" is not
  // mistaken for "nothing to commit".
  const read = await readStatus(repo);
  const entries = read.ok ? read.status.entries : [];
  const stagedCount = entries.filter((entry) => entry.index !== " " && entry.index !== "?").length;
  const unstagedCount = entries.filter((entry) => entry.tree !== " " && entry.tree !== "?").length;
  const untrackedCount = entries.filter((entry) => entry.index === "?").length;
  const where = file ? ` in ${file}` : "";
  const notes: string[] = [];
  if (options.staged) {
    notes.push(`Nothing is staged${where}.`);
    if (unstagedCount) notes.push(`${unstagedCount} file${unstagedCount === 1 ? " has" : "s have"} changes that are not staged.`);
  } else {
    notes.push(`No changes to tracked files${where} since they were last staged or committed.`);
    if (stagedCount) notes.push(`${stagedCount} staged file${stagedCount === 1 ? "" : "s"} (the staged diff shows ${stagedCount === 1 ? "it" : "them"}).`);
  }
  if (untrackedCount && !file) notes.push(`${untrackedCount} untracked file${untrackedCount === 1 ? "" : "s"}, which a diff does not show.`);
  return { ok: true, content: `Repository: ${repo.top}\n${notes.join(" ")}` };
}

// --- commit -----------------------------------------------------------------

const identityMissing = /please tell me who you are|author identity unknown|unable to auto-detect email address|empty ident name/i;

export async function gitCommit(
  repo: Repository,
  options: { message: string; files?: string[]; all?: boolean }
): Promise<{ ok: boolean; content: string }> {
  const message = (options.message ?? "").trim();
  if (!message) return { ok: false, content: "git_commit needs a message saying what the commit is. Nothing was committed." };
  if (message.length > 5000) return { ok: false, content: "That commit message is over 5000 characters. Nothing was committed." };

  const files: string[] = [];
  for (const given of options.files ?? []) {
    const relative = pathInRepository(repo.top, given);
    if (!relative) return { ok: false, content: `${given} is not a file inside ${repo.top}. Nothing was committed.` };
    files.push(relative);
  }

  if (files.length > 0) {
    const add = await runGit(repo.top, ["--literal-pathspecs", "add", "--", ...files]);
    if (!add.ok) return { ok: false, content: `Nothing was committed. ${failureText(add)}` };
  } else if (options.all) {
    const add = await runGit(repo.top, ["add", "--all"]);
    if (!add.ok) return { ok: false, content: `Nothing was committed. ${failureText(add)}` };
  } else {
    // Only what is already staged. If that is nothing, say what is changed
    // rather than committing everything the user did not pick.
    const read = await readStatus(repo);
    if (!read.ok) return read;
    const staged = read.status.entries.filter((entry) => entry.index !== " " && entry.index !== "?");
    if (staged.length === 0) {
      const changed = read.status.entries.map((entry) => entry.path);
      if (changed.length === 0) return { ok: false, content: "Nothing to commit: every file matches the last commit." };
      const shown = changed.slice(0, 15).join(", ") + (changed.length > 15 ? `, and ${changed.length - 15} more` : "");
      return {
        ok: false,
        content: `Nothing is staged, so nothing was committed. Changed: ${shown}. Say which files to commit, or all of them.`
      };
    }
  }

  const args = ["--literal-pathspecs", "commit", "--no-verify", "-m", message];
  if (files.length > 0) args.push("--only", "--", ...files);
  const run = await runGit(repo.top, args);
  if (!run.ok) {
    if (identityMissing.test(run.stderr)) {
      return {
        ok: false,
        content: "Nothing was committed: git does not know your name and email yet, and every commit records them. "
          + "Set them once with git config --global user.name \"Your Name\" and git config --global user.email \"you@example.com\"."
      };
    }
    if (/nothing to commit|nothing added to commit|no changes added to commit/i.test(`${run.stdout}\n${run.stderr}`)) {
      return { ok: false, content: "Nothing to commit: those files have no changes." };
    }
    return { ok: false, content: `Nothing was committed. ${failureText(run)}` };
  }

  const [made, stat, branch, hooks] = await Promise.all([
    runGit(repo.top, ["log", "-1", "--format=%h%x1f%s"]),
    runGit(repo.top, ["show", "--shortstat", "--format=", "HEAD"]),
    runGit(repo.top, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
    commitHooks(repo)
  ]);
  const [hash, subject] = made.ok ? made.stdout.trim().split("\x1f") : ["", message.split(/\r?\n/)[0]];
  const where = branch.ok ? `on ${branch.stdout.trim()}` : "on a detached HEAD (no branch)";
  const summary = stat.ok && stat.stdout.trim() ? ` - ${stat.stdout.trim()}` : "";
  const lines = [`Committed ${hash} ${where}: "${subject}"${summary}.`];
  if (hooks.length) {
    lines.push(`This repository has ${hooks.length === 1 ? "a hook" : "hooks"} (${hooks.join(", ")}) that ${hooks.length === 1 ? "was" : "were"} not run: hooks can start any program, so they are left to you.`);
  }
  return { ok: true, content: lines.join("\n") };
}

// --- branch -----------------------------------------------------------------

async function validBranchName(repo: Repository, name: string): Promise<boolean> {
  if (!name || name.startsWith("-") || /[\s\0]/.test(name)) return false;
  const run = await runGit(repo.top, ["check-ref-format", "--branch", name]);
  return run.ok;
}

async function localBranches(repo: Repository): Promise<string[]> {
  const run = await runGit(repo.top, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  return run.ok ? run.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [];
}

export async function gitBranch(
  repo: Repository,
  options: { action?: string; name?: string; from?: string }
): Promise<{ ok: boolean; content: string }> {
  const action = (options.action ?? "list").trim().toLowerCase();
  const name = (options.name ?? "").trim();

  if (action === "list") {
    const run = await runGit(repo.top, [
      "for-each-ref", "--format=%(HEAD)%1f%(refname:short)%1f%(objectname:short)%1f%(upstream:short)%1f%(upstream:track)", "refs/heads"
    ]);
    if (!run.ok) return { ok: false, content: failureText(run) };
    const rows = run.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
      const [head, branch, hash, upstream, track] = line.split("\x1f");
      const tracking = upstream ? ` (tracks ${upstream}${track ? `, ${track.replace(/^\[|\]$/g, "")}` : ""})` : "";
      return `${head === "*" ? "* " : "  "}${branch} at ${hash}${tracking}`;
    });
    if (rows.length === 0) {
      const current = await runGit(repo.top, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
      return { ok: true, content: `Repository: ${repo.top}\nNo branches yet: there are no commits. The first commit starts ${current.ok ? current.stdout.trim() : "the first branch"}.` };
    }
    const detached = !rows.some((row) => row.startsWith("* "));
    return {
      ok: true,
      content: [`Repository: ${repo.top}`, `Branches (* is the current one${detached ? "; none is - HEAD is detached" : ""}):`, ...rows].join("\n")
    };
  }

  if (action === "create" || action === "switch") {
    if (!(await validBranchName(repo, name))) {
      return { ok: false, content: name ? `"${name}" cannot be a branch name.` : `git_branch ${action} needs the branch (its name).` };
    }
  }

  if (action === "create") {
    const existing = await localBranches(repo);
    if (existing.includes(name)) {
      return { ok: false, content: `There is already a branch called ${name}. Nothing was created; switch to it instead if that is the one.` };
    }
    const args = ["switch", "-c", name];
    let fromLabel = "the current commit";
    if (options.from?.trim()) {
      const sha = await commitNamed(repo, options.from);
      if (!sha) return { ok: false, content: `There is no commit or branch called "${options.from}" to start ${name} from. Nothing was created.` };
      args.push(sha);
      fromLabel = options.from.trim();
    }
    const run = await runGit(repo.top, args);
    if (!run.ok) return { ok: false, content: `Nothing was created. ${failureText(run)}` };
    return { ok: true, content: `Created branch ${name} from ${fromLabel} and switched to it. Uncommitted changes, if any, came along unchanged.` };
  }

  if (action === "switch") {
    const run = await runGit(repo.top, ["switch", name]);
    if (!run.ok) {
      if (/would be overwritten/i.test(run.stderr)) {
        const files = run.stderr.split(/\r?\n/).filter((line) => /^\s+\S/.test(line)).map((line) => line.trim()).slice(0, 10);
        return {
          ok: false,
          content: `Still on the same branch: switching to ${name} would overwrite uncommitted changes${files.length ? ` to ${files.join(", ")}` : ""}. Commit them first, and then switch.`
        };
      }
      if (/invalid reference|did not match any|not a branch/i.test(run.stderr)) {
        const existing = await localBranches(repo);
        return { ok: false, content: `There is no branch called ${name}.${existing.length ? ` Branches: ${existing.join(", ")}.` : ""}` };
      }
      return { ok: false, content: `Still on the same branch. ${failureText(run)}` };
    }
    if (/already on/i.test(run.stderr)) return { ok: true, content: `Already on ${name}.` };
    return { ok: true, content: `Switched to ${name}.` };
  }

  return {
    ok: false,
    content: `git_branch can list, create or switch branches; "${action}" is not one of those. Deleting or resetting a branch is not something these tools do.`
  };
}

// --- init -------------------------------------------------------------------

/** Folders and files that "commit everything" should never sweep up, when a new repository finds them. */
const neverCommitted = ["node_modules/", ".venv/", "venv/", "__pycache__/", ".env"];

/**
 * Start a repository in a folder that is not in one.
 *
 * A folder already inside a repository is left alone: a second repository
 * nested in the first is almost never what was meant, and the outer one stops
 * seeing those files. A new repository that finds node_modules or a .env gets a
 * .gitignore leaving them out, because the first "commit everything" would
 * otherwise record thousands of dependency files, or a file of secrets.
 */
export async function gitInit(dir: string, ceiling?: string): Promise<{ ok: boolean; content: string }> {
  try {
    if (!statSync(dir).isDirectory()) return { ok: false, content: `${dir} is a file, not a folder.` };
  } catch {
    return { ok: false, content: `There is no folder at ${dir}.` };
  }
  const existing = await runGit(dir, ["rev-parse", "--show-toplevel"], { ceiling });
  if (existing.ok) {
    const top = inCallersSpelling(dir, existing.stdout.trim());
    return {
      ok: false,
      content: top === path.resolve(dir)
        ? `${dir} is already a git repository. Nothing was changed.`
        : `${dir} is already inside the git repository at ${top}. Nothing was changed.`
    };
  }
  if (existing.missing || existing.timedOut) return { ok: false, content: failureText(existing) };

  const run = await runGit(dir, ["init", "-q"]);
  if (!run.ok) return { ok: false, content: `No repository was started. ${failureText(run)}` };

  const ignored: string[] = [];
  const ignoreFile = path.join(dir, ".gitignore");
  if (!existsSync(ignoreFile)) {
    ignored.push(...neverCommitted.filter((entry) => existsSync(path.join(dir, entry.replace(/\/$/, "")))));
    if (ignored.length) writeFileSync(ignoreFile, `${ignored.join("\n")}\n`);
  }
  const branch = await runGit(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const lines = [`Started a git repository in ${dir}${branch.ok ? `, on branch ${branch.stdout.trim()}` : ""}. Nothing is committed yet.`];
  if (ignored.length) lines.push(`Added a .gitignore that leaves out ${ignored.join(", ")}, so a commit of everything does not record them.`);
  return { ok: true, content: lines.join(" ") };
}

/** "start a git repo for my app", "git init", "put it under version control". */
export function asksToStartARepository(message: string): boolean {
  return /\bgit\s+init\b|\binit(?:iali[sz]e)?\s+(?:a\s+)?(?:new\s+)?(?:git\s+)?repo(?:sitory)?\b|\b(?:start|create|make|set\s*up|begin)\s+(?:a\s+)?(?:new\s+)?(?:git\s+)?repo(?:sitory)?\b|\bunder\s+(?:version\s+control|git)\b/i
    .test(message ?? "");
}

// --- what a reply may say about them --------------------------------------------

const pushWords = /\b(?:pushed|pushing|uploaded|synced|synchroni[sz]ed)\b|\bpush(?:ed)?\s+(?:it|them|that|this|the\s+\w+|your\s+\w+)?\s*(?:up\s+)?to\s+(?:origin|github|gitlab|bitbucket|the\s+remote|remote)\b|\b(?:i'll|i\s+will|i'm\s+going\s+to|let\s+me)\s+(?:now\s+|also\s+)?push\b/i;
const notAClaim = /\b(?:not|n't|never|no|nothing|can|could|shall|should|would|want|if|before|once)\b/i;

/**
 * The reply without its sentences saying the work was pushed.
 *
 * None of the git tools pushes, so after one of them a sentence saying the
 * changes were pushed is false. Seen with a scripted model shaped like the
 * real ones: "All done - I committed and pushed your changes." above git's own
 * "Committed a6c8339 on main". The commit line is true; the push never
 * happened, and someone who believes it leaves work only on this PC.
 * Saying it was not pushed, or offering to, is honest and stays.
 */
export function withoutPushClaims(text: string): string {
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) ?? [text];
  return sentences
    .filter((sentence) => !(pushWords.test(sentence) && !notAClaim.test(sentence)))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// --- when to offer them -------------------------------------------------------

/**
 * Whether a request is about git at all. Offered only then: six more tools in
 * front of a small model on every turn is five more wrong choices it can make.
 */
export function asksAboutGit(message: string): boolean {
  return /\bgit\b|\b(?:commit|commits|committed|committing|uncommitted)\b|\bbranch(?:es)?\b|\brepo(?:s|sitory|sitories)?\b|\bdiffs?\b|\bstaged\b|\bcheckout\b|\bversion\s+control\b|\bwhat(?:'s| has| have)? changed\b/i
    .test(message ?? "");
}

/** "commit my changes", "git commit everything", "make a commit": a commit is the thing asked for. */
export function asksToCommit(message: string): boolean {
  const text = (message ?? "").trim();
  // "commit this to memory", "commit that I like tea to memory": remembering, not git.
  if (/\bto\s+(?:your\s+|my\s+)?memory\b/i.test(text)) return false;
  return /^(?:(?:please|ok(?:ay)?|now|and|then)[\s,]+)*(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:git\s+)?commit\b/i.test(text)
    || /\b(?:make|create|do)\s+a\s+commit\b/i.test(text);
}

/**
 * "push my changes to GitHub", "git push", "push it up": a push is the thing asked for. Not "push back on that",
 * not "push the button", not a question about what pushing is.
 */
export function asksToPush(message: string): boolean {
  const text = message ?? "";
  if (/\bwhat\s+(?:is|does)\s+(?:a\s+)?(?:git\s+)?push\b|\bhow\s+(?:do|does|can)\b.*\bpush\b/i.test(text)) return false;
  return /\bgit\s+push\b/i.test(text)
    || /\bpush\s+(?:(?:it|them|that|this|my|the|our|all)\s+)?(?:[\w-]+\s+){0,3}?(?:to|up\s+to|onto)\s+(?:origin|github|gitlab|bitbucket|the\s+remote|my\s+remote|my\s+repo|the\s+repo)\b/i.test(text)
    || /\bpush\s+(?:my|the|our)\s+(?:[\w-]+\s+){0,2}?(?:commits?|changes|branch|code|work|project|repo(?:sitory)?)\b/i.test(text)
    || /\bpush\s+(?:it|them|that|this)\s+up\b/i.test(text)
    || /\b(?:commit|save)\s+(?:and|then)\s+push\b/i.test(text);
}

/** "create a branch called x", "switch to the dev branch". */
export function asksForABranchChange(message: string): boolean {
  const text = message ?? "";
  return /\b(?:create|make|start|open)\s+(?:a\s+)?(?:new\s+)?branch\b/i.test(text)
    || /\b(?:switch|change|move|go)\s+(?:back\s+)?(?:over\s+)?to\s+(?:the\s+)?(?:\S+\s+)?branch\b/i.test(text)
    || /\b(?:check\s?out|switch to)\s+(?:the\s+)?branch\b/i.test(text);
}

// --- plain lookups, answered without a model -------------------------------------

export type GitLookup = {
  tool: "git_status" | "git_log" | "git_branch" | "git_diff";
  args: Record<string, unknown>;
  /** The words after "in", "of", "for" or "on": where the request says to look, or null. */
  where: string | null;
};

const politeLead = /^(?:(?:please|ok(?:ay)?|hey|so)[\s,]+)*(?:(?:can|could|would) you\s+)?(?:please\s+)?/i;
const showLead = /^(?:show(?:\s+me)?|give\s+me|tell\s+me|list|run|what(?:'s|\s+is|\s+are))\s+/i;
const whereClause = /\s+(?:of|in|for|on)\s+(?:the\s+|my\s+)?(.+)$/i;

/**
 * "git status", "show me the git log for my-app", "list the branches in todo-app",
 * "git diff --staged": a request that is nothing but one of these reads, answered
 * by the tool itself rather than by a model choosing it. Anything worded
 * otherwise ("what changed since yesterday and why") is the model's.
 */
export function parseGitLookup(message: string): GitLookup | null {
  let text = (message ?? "").trim().replace(/[?.!]+$/, "").replace(politeLead, "").replace(showLead, "").replace(/^(?:the|my)\s+/i, "").trim();
  const clause = whereClause.exec(text);
  const where = clause ? clause[1].trim() : null;
  if (clause) text = text.slice(0, clause.index).trim();

  if (/^git\s+status$/i.test(text) || /^(?:git\s+)?(?:uncommitted|unstaged)\s+(?:changes|files)$/i.test(text)) {
    return { tool: "git_status", args: {}, where };
  }
  const commits = /^(?:git\s+log|git\s+history|commit\s+history|(?:last|latest|recent)\s+(\d{1,2})?\s*commits?)$/i.exec(text);
  if (commits) return { tool: "git_log", args: commits[1] ? { count: Number(commits[1]) } : {}, where };
  if (/^(?:git\s+)?branch(?:es)?$/i.test(text)) return { tool: "git_branch", args: { action: "list" }, where };
  const diff = /^(?:git\s+)?diff(\s+--(?:staged|cached))?$/i.exec(text);
  if (diff) return { tool: "git_diff", args: diff[1] ? { staged: true } : {}, where };
  if (/^staged\s+(?:changes|diff)$/i.test(text)) return { tool: "git_diff", args: { staged: true }, where };
  return null;
}

/** Markdown's own characters, shown as themselves. */
function plain(text: string): string {
  return text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
}

/** A fence no line of the text can close early. */
function fenced(text: string, language: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${text}\n${fence}`;
}

/**
 * A lookup's answer as the chat shows it. The tools' text is written for a
 * model to read, one fact a line; the chat's Markdown joins single lines into
 * one paragraph, and a diff's "# heading" and "+" lines became a heading and a
 * list when shown as they were (seen live). So: the repository by its folder's
 * name, each commit or branch a line of its own, and a diff as a diff.
 */
export function gitReplyForChat(tool: GitLookup["tool"], content: string): string {
  const lines = content.split("\n");
  const header = /^Repository: (.+)$/.exec(lines[0] ?? "");
  const rest = header ? lines.slice(1) : lines;
  const top = header ? `In **${plain(path.basename(header[1].trim()) || header[1].trim())}**:\n\n` : "";

  if (tool === "git_diff") {
    const body = rest.join("\n").trimEnd();
    // A diff (its stat lines and patch, or a commit shown in full) is shown as one; a note that there is none is a sentence.
    const isDiff = /^diff --git |^Commit [0-9a-f]+,|\|\s+\d+ [+-]*$/m.test(body);
    return isDiff ? `${top}${fenced(body, "diff")}` : `${top}${plain(body)}`;
  }

  const out: string[] = [];
  for (const line of rest) {
    if (!line.trim()) continue;
    const commit = /^([0-9a-f]{7,40})\s{2}(\d{4}-\d{2}-\d{2})\s{2}(.*)$/.exec(line);
    const branch = /^([* ]) (\S.*?) at ([0-9a-f]{7,40})(.*)$/.exec(line);
    if (tool === "git_log" && commit) out.push(`- \`${commit[1]}\` ${commit[2]} - ${plain(commit[3])}`);
    else if (tool === "git_branch" && branch) {
      out.push(`- ${branch[1] === "*" ? `**${plain(branch[2])}** (current)` : plain(branch[2])} at \`${branch[3]}\`${plain(branch[4])}`);
    } else out.push(plain(line));
  }
  // Sentences are paragraphs; the lines of a list stay together.
  const joined = out.reduce((text, line, index) => {
    if (index === 0) return line;
    const bothItems = line.startsWith("- ") && out[index - 1].startsWith("- ");
    return `${text}${bothItems ? "\n" : "\n\n"}${line}`;
  }, "");
  return `${top}${joined}`;
}
