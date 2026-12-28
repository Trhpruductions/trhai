import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// What build is actually running, read from the one place that cannot lie
// about it: git itself, and the package.json files already shipping with the
// code. Found live: three different installed copies of this app existed on
// one machine at once, under the same name, at wildly different ages and
// architectures — and there was no way to tell which one a running window
// actually was without opening a file browser and comparing timestamps. A bug
// report against "VEXORA" was meaningless without this.
//
// Never in the way of a request. Found in the 0.1.14 release check (2026-12-08): every
// /v1/build-info ran five `git` commands one after another with execFileSync, which holds the
// whole API until they end. Just after an update, on a busy PC, one such request took 73 s, and a
// request from the window got no answer at all. Now an installed copy - no .git beside it, so
// nothing for git to read - never starts git, and a checkout reads git in the background, all
// five at once, at most once a minute; a request is answered from what was last read.

export type BuildInfo = {
  apiVersion: string;
  webVersion: string;
  desktopVersion: string;
  /** "development" unless NODE_ENV says otherwise; this app has no other deploy target yet. */
  environment: string;
  /** Full commit hash, or null when this is not a git checkout (a packaged build with no .git). */
  gitCommit: string | null;
  gitCommitShort: string | null;
  gitBranch: string | null;
  /** ISO timestamp of the current commit, not of this request. */
  gitCommitDate: string | null;
  /** True when there are uncommitted changes; null when git status could not be read at all. */
  gitDirty: boolean | null;
  /** When this process itself started answering requests. */
  serverStartedAt: string;
};

export type GitInfo = Pick<BuildInfo, "gitCommit" | "gitCommitShort" | "gitBranch" | "gitCommitDate" | "gitDirty">;
/** Runs git with these arguments in a folder: its output, or null on any failure. Never throws. */
export type RunGit = (args: string[], cwd: string) => Promise<string | null>;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
/** apps/api/src/services -> repo root. */
const repoRoot = path.resolve(__dirname, "../../../..");

/** Git is read again at most this often; between reads a request gets what was last read. */
export const gitReadEveryMs = 60_000;

const noGit: GitInfo = { gitCommit: null, gitCommitShort: null, gitBranch: null, gitCommitDate: null, gitDirty: null };

function readVersion(relativePackageJsonPath: string): string {
  try {
    const raw = readFileSync(path.join(repoRoot, relativePackageJsonPath), "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : fallbackVersion();
  } catch {
    return fallbackVersion();
  }
}

/** An installed copy has no package.json to read; the shell passes its own version. */
function fallbackVersion(): string {
  return process.env.TRHAI_VERSION?.trim() || "unknown";
}

/**
 * git, without holding the API while it runs. stderr is dropped: an installed copy is not a
 * checkout, and git's "fatal: not a git repository" was written into the app's log five times at
 * every start.
 */
const runGit: RunGit = (args, cwd) =>
  new Promise((resolve) => {
    execFile("git", args, { cwd, encoding: "utf8", timeout: 3000, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : String(stdout).trim());
    });
  });

/**
 * The commit a folder is at. A folder with no .git (a directory in a checkout, a file in a
 * worktree) is not a checkout: git is not started, and every field is null.
 */
export async function readGitInfo(root: string, run: RunGit = runGit): Promise<GitInfo> {
  if (!existsSync(path.join(root, ".git"))) return noGit;
  const [gitCommit, gitCommitShort, gitBranch, gitCommitDate, gitStatus] = await Promise.all([
    run(["rev-parse", "HEAD"], root),
    run(["rev-parse", "--short", "HEAD"], root),
    run(["rev-parse", "--abbrev-ref", "HEAD"], root),
    run(["log", "-1", "--format=%cI"], root),
    run(["status", "--porcelain"], root)
  ]);
  return { gitCommit, gitCommitShort, gitBranch, gitCommitDate, gitDirty: gitStatus === null ? null : gitStatus.length > 0 };
}

const serverStartedAt = new Date().toISOString();
// The versions cannot change while this process runs: an update restarts it.
const versions = {
  apiVersion: readVersion("apps/api/package.json"),
  // The interface people use: trhai-web. This read apps/web, the Vite client
  // it replaced, so Settings > About showed that one's version instead.
  webVersion: readVersion("apps/trhai-web/package.json"),
  desktopVersion: readVersion("apps/desktop/package.json")
};

let gitInfo: GitInfo = noGit;
let gitReadAt = 0;
let gitReading: Promise<GitInfo> | null = null;

function refreshGit(): Promise<GitInfo> {
  if (!gitReading) {
    gitReading = readGitInfo(repoRoot).then((read) => {
      gitInfo = read;
      gitReadAt = Date.now();
      gitReading = null;
      return read;
    });
  }
  return gitReading;
}

function assemble(): BuildInfo {
  return { ...versions, environment: process.env.NODE_ENV?.trim() || "development", ...gitInfo, serverStartedAt };
}

/**
 * The build, at once: what git said when last read (null fields until the first read has ended).
 * Starts a fresh read in the background when the last one is over a minute old. For a caller that
 * only needs the versions, such as the update check.
 */
export function getBuildInfo(): BuildInfo {
  if (Date.now() - gitReadAt > gitReadEveryMs) void refreshGit();
  return assemble();
}

/** The build, waiting for git only when it has never been read (the first request after start); never blocks the API. */
export async function buildInfoNow(): Promise<BuildInfo> {
  if (gitReadAt === 0) await refreshGit();
  else if (Date.now() - gitReadAt > gitReadEveryMs) void refreshGit();
  return assemble();
}

// Read once at start, so the first window's request finds it ready.
void refreshGit();
