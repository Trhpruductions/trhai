import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildInfoNow, getBuildInfo, readGitInfo, type RunGit } from "../src/services/buildInfo.js";

// This repo is always a real git checkout in dev and in CI, so the git
// fields are expected to resolve — a null here would mean the lookup broke,
// not that git is unavailable. The one place null is the correct answer is a
// packaged build with no .git directory at all, which nothing here runs from.

test("build info reports the versions of all three workspaces", () => {
  const info = getBuildInfo();

  assert.match(info.apiVersion, /^\d+\.\d+\.\d+$/);
  assert.match(info.webVersion, /^\d+\.\d+\.\d+$/);
  assert.match(info.desktopVersion, /^\d+\.\d+\.\d+$/);
});

test("the interface version is the web app people use, not the client it replaced", () => {
  const trhaiWeb = JSON.parse(readFileSync(new URL("../../trhai-web/package.json", import.meta.url), "utf8")) as { version: string };
  assert.equal(getBuildInfo().webVersion, trhaiWeb.version);
});

test("build info reports the real commit this process is running from", async () => {
  const info = await buildInfoNow();

  assert.match(info.gitCommit ?? "", /^[0-9a-f]{40}$/, "expected a full 40-character commit hash");
  assert.match(info.gitCommitShort ?? "", /^[0-9a-f]{7,}$/, "expected a short commit hash");
  assert.ok(info.gitBranch, "expected a branch name");
  assert.ok(info.gitCommitDate, "expected a commit date");
  assert.equal(typeof info.gitDirty, "boolean", "a real checkout can always answer whether it is dirty");
});

test("environment defaults to development, not silently to production", () => {
  // A blank NODE_ENV must never read as "production" — that is the one
  // direction a wrong default here would actually be dangerous.
  const info = getBuildInfo();
  assert.equal(info.environment, process.env.NODE_ENV?.trim() || "development");
});

test("serverStartedAt is a real, parseable timestamp", () => {
  const info = getBuildInfo();
  assert.ok(!Number.isNaN(new Date(info.serverStartedAt).getTime()));
});

// The 0.1.14 release check (2026-12-08): five git commands run one after another, synchronously, on
// every /v1/build-info held the whole API; after an update, on a busy PC, a request from the window
// got no answer. Git is now never started for an installed copy, and read without blocking in a checkout.

test("an installed copy (no .git beside it) never starts git: every git field is null", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "build-info-installed-"));
  let started = 0;
  const run: RunGit = async () => { started += 1; return "x"; };
  const info = await readGitInfo(root, run);
  assert.equal(started, 0);
  assert.deepEqual(info, { gitCommit: null, gitCommitShort: null, gitBranch: null, gitCommitDate: null, gitDirty: null });
});

test("a checkout's git is read all at once, and the API keeps answering while git is slow", async () => {
  for (const kind of ["directory", "file"] as const) { // a checkout, and a worktree (its .git is a file)
    const root = mkdtempSync(path.join(tmpdir(), "build-info-checkout-"));
    if (kind === "directory") mkdirSync(path.join(root, ".git")); else writeFileSync(path.join(root, ".git"), "gitdir: elsewhere");
    let running = 0, most = 0;
    const answers: Record<string, string> = { "rev-parse HEAD": "a".repeat(40), "rev-parse --short HEAD": "aaaaaaa", "rev-parse --abbrev-ref HEAD": "master", "log -1 --format=%cI": "2026-12-08T00:00:00Z", "status --porcelain": "" };
    const run: RunGit = async (args) => {
      running += 1; most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 150));
      running -= 1;
      return answers[args.join(" ")] ?? null;
    };
    let answeredMeanwhile = false;
    setImmediate(() => { answeredMeanwhile = true; });
    const started = Date.now();
    const info = await readGitInfo(root, run);
    assert.equal(answeredMeanwhile, true, "other work ran while git was being read");
    assert.equal(most, 5, `${kind}: all five read at once, not one after another`);
    assert.ok(Date.now() - started < 600, `${kind}: as slow as one git command, not five`);
    assert.deepEqual(info, { gitCommit: "a".repeat(40), gitCommitShort: "aaaaaaa", gitBranch: "master", gitCommitDate: "2026-12-08T00:00:00Z", gitDirty: false });
  }
});

test("a failed git command is a null field, and status that cannot be read is not 'clean'", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "build-info-broken-"));
  mkdirSync(path.join(root, ".git"));
  const info = await readGitInfo(root, async () => null);
  assert.equal(info.gitCommit, null);
  assert.equal(info.gitDirty, null);
});
