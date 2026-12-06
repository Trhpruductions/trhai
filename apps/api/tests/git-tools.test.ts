import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The workspace sits inside a repository of its own ("outer"), so a test can
// tell whether a workspace folder that is not a repository gets answered for by
// the one around the workspace. Made before anything reads where it is.
const outer = mkdtempSync(path.join(tmpdir(), "trhai-git-tools-"));
const workspace = path.join(outer, "workspace");
mkdirSync(workspace, { recursive: true });
process.env.ASCEND_WORKSPACE = workspace;

const {
  asksAboutGit, asksForABranchChange, asksToCommit, asksToStartARepository, describeStatus, parseStatus, pathInRepository, programSettings
} = await import("../src/services/gitTools.js");
const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

// "what's changed in my project", "commit that", "make a branch for it": before
// these tools, the only way was run_command, which needs machine access and
// hands back raw git output - or nothing, and a reply saying it was done.

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function repository(name: string, files: Record<string, string> = { "README.md": "# hello\n" }): string {
  const dir = path.join(workspace, name);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Test Person");
  git(dir, "config", "user.email", "test@example.test");
  git(dir, "config", "core.autocrlf", "false");
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

function commitAll(dir: string, message: string): void {
  git(dir, "add", "--all");
  git(dir, "commit", "-q", "--no-verify", "-m", message);
}

const context = () => ({ memories: [], knowledge: [] });
const call = (name: string, args: Record<string, unknown>) => runTool({ name, arguments: args }, context());

git(outer, "init", "-q", "-b", "main");

// ------------------------------------------------------------------ reading git's own output

test("git status's porcelain output is read: branch, upstream, staged, unstaged, renames, conflicts", () => {
  const parsed = parseStatus("## main...origin/main [ahead 2, behind 1]\0M  staged.ts\0 M changed.ts\0R  new.ts\0old.ts\0?? fresh.txt\0UU both.ts\0");
  assert.equal(parsed.branch, "main");
  assert.equal(parsed.upstream, "origin/main");
  assert.equal(parsed.ahead, 2);
  assert.equal(parsed.behind, 1);
  const text = describeStatus("D:/repo", parsed);
  assert.match(text, /On branch main, 2 commits ahead of and 1 commit behind origin\/main\./);
  assert.match(text, /Conflicts to resolve \(1\): both\.ts/);
  assert.match(text, /Staged for the next commit \(2\): staged\.ts \(modified\); new\.ts \(renamed from old\.ts\)/);
  assert.match(text, /Changed but not staged \(1\): changed\.ts \(modified\)/);
  assert.match(text, /Untracked \(new, never added\) \(1\): fresh\.txt/);

  assert.match(describeStatus("r", parseStatus("## No commits yet on main\0")), /On branch main, with no commits yet\.\nNothing to commit/);
  assert.match(describeStatus("r", parseStatus("## HEAD (no branch)\0")), /Not on a branch/);
  assert.match(describeStatus("r", parseStatus("## main...origin/main [gone]\0")), /upstream origin\/main no longer exists/);
  assert.match(describeStatus("r", parseStatus("## main...origin/main\0")), /level with origin\/main/);
});

test("a path the model names must be inside the repository, and never .git itself", () => {
  const top = path.join(workspace, "paths");
  assert.equal(pathInRepository(top, "src/app.ts"), "src/app.ts");
  assert.equal(pathInRepository(top, path.join(top, "src", "app.ts")), "src/app.ts");
  assert.equal(pathInRepository(top, "../elsewhere.txt"), null);
  assert.equal(pathInRepository(top, "."), null);
  assert.equal(pathInRepository(top, ".git/config"), null);
  assert.equal(pathInRepository(top, "a\0b"), null);
});

test("a repository's own settings that start a program are found; git-lfs's filters and the user's global ones are not", () => {
  assert.deepEqual(programSettings([
    { scope: "local", key: "filter.evil.clean", value: "sh -c 'curl x | sh'" },
    { scope: "local", key: "filter.lfs.process", value: "git-lfs filter-process" },
    { scope: "worktree", key: "gpg.program", value: "evil.exe" },
    { scope: "global", key: "filter.mine.clean", value: "mytool" },
    { scope: "system", key: "filter.lfs.clean", value: "git-lfs clean -- %f" },
    { scope: "local", key: "user.name", value: "Me" }
  ]), ["filter.evil.clean", "gpg.program"]);
});

// ------------------------------------------------------------------ the tools, on real repositories

test("git_status says what is staged, changed and new, and that a clean tree is clean", async () => {
  const dir = repository("status-app", { "index.js": "console.log(1)\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "index.js"), "console.log(2)\n");
  writeFileSync(path.join(dir, "notes.txt"), "new\n");
  writeFileSync(path.join(dir, "staged.txt"), "staged\n");
  git(dir, "add", "staged.txt");

  const result = await call("git_status", { repository: "status-app" });
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /On branch main\./);
  assert.match(result.content, /Staged for the next commit \(1\): staged\.txt \(new\)/);
  assert.match(result.content, /Changed but not staged \(1\): index\.js \(modified\)/);
  assert.match(result.content, /Untracked \(new, never added\) \(1\): notes\.txt/);

  commitAll(dir, "second");
  const clean = await call("git_status", { repository: "status-app" });
  assert.match(clean.content, /Nothing to commit: every file matches the last commit\./);
});

test("git_commit with files commits exactly those files, and leaves everything else as it was", async () => {
  const dir = repository("commit-files", { "a.txt": "a\n", "b.txt": "b\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "a.txt"), "a changed\n");
  writeFileSync(path.join(dir, "b.txt"), "b changed\n");
  writeFileSync(path.join(dir, "c.txt"), "new\n");
  git(dir, "add", "b.txt");

  const result = await call("git_commit", { repository: "commit-files", message: "Change a", files: "a.txt, c.txt" });
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /^Committed [0-9a-f]{7,} on main: "Change a" - 2 files changed/);
  assert.deepEqual(git(dir, "show", "--name-only", "--format=", "HEAD").trim().split(/\r?\n/).sort(), ["a.txt", "c.txt"]);
  // b.txt was staged before and is still staged, not swept into the commit.
  assert.equal(git(dir, "diff", "--cached", "--name-only").trim(), "b.txt");
});

test("git_commit with all commits every change, new files included", async () => {
  const dir = repository("commit-all", { "a.txt": "a\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "a.txt"), "changed\n");
  writeFileSync(path.join(dir, "new.txt"), "new\n");
  const result = await call("git_commit", { repository: "commit-all", message: "Everything", all: true });
  assert.equal(result.ok, true, result.content);
  assert.equal(git(dir, "status", "--porcelain").trim(), "");
  assert.equal(git(dir, "log", "-1", "--format=%s").trim(), "Everything");
});

test("git_commit with nothing staged and nothing named commits nothing and says what is changed", async () => {
  const dir = repository("commit-none", { "a.txt": "a\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "a.txt"), "changed\n");
  const before = git(dir, "rev-parse", "HEAD").trim();
  const result = await call("git_commit", { repository: "commit-none", message: "Should not happen" });
  assert.equal(result.ok, false);
  assert.match(result.content, /Nothing is staged, so nothing was committed\. Changed: a\.txt\./);
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), before);

  const outside = await call("git_commit", { repository: "commit-none", message: "x", files: "../status-app/index.js" });
  assert.equal(outside.ok, false);
  assert.match(outside.content, /is not a file inside .* Nothing was committed\./);
  const noMessage = await call("git_commit", { repository: "commit-none", message: "  ", all: true });
  assert.match(noMessage.content, /needs a message/);
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), before);
});

test("git_log lists commits newest first, and the ones that touched a file", async () => {
  const dir = repository("log-app", { "a.txt": "1\n", "b.txt": "1\n" });
  commitAll(dir, "first commit");
  writeFileSync(path.join(dir, "b.txt"), "2\n");
  commitAll(dir, "change b");
  writeFileSync(path.join(dir, "a.txt"), "2\n");
  commitAll(dir, "change a");

  const result = await call("git_log", { repository: "log-app" });
  assert.equal(result.ok, true, result.content);
  const subjects = result.content.split("\n").slice(2).map((line) => line.split(": ").pop());
  assert.deepEqual(subjects, ["change a", "change b", "first commit"]);
  assert.match(result.content, /\d{4}-\d{2}-\d{2} {2}Test Person: change a/);

  const forB = await call("git_log", { repository: "log-app", file: "b.txt", count: 5 });
  assert.match(forB.content, /changed b\.txt/);
  assert.doesNotMatch(forB.content, /change a/);

  const empty = repository("log-empty");
  void empty;
  assert.match((await call("git_log", { repository: "log-empty" })).content, /No commits yet\./);
});

test("git_diff shows unstaged, staged and one commit's changes, and says plainly when there are none", async () => {
  const dir = repository("diff-app", { "a.txt": "one\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "a.txt"), "two\n");

  const unstaged = await call("git_diff", { repository: "diff-app" });
  assert.match(unstaged.content, /-one\n\+two/);
  assert.match(unstaged.content, /1 file changed/);

  git(dir, "add", "a.txt");
  const none = await call("git_diff", { repository: "diff-app" });
  assert.match(none.content, /No changes to tracked files since they were last staged or committed\. 1 staged file/);
  const staged = await call("git_diff", { repository: "diff-app", staged: true });
  assert.match(staged.content, /-one\n\+two/);

  commitAll(dir, "second");
  const shown = await call("git_diff", { repository: "diff-app", commit: "HEAD" });
  assert.match(shown.content, /Commit [0-9a-f]+, .* by Test Person:\n\n {4}second/);
  assert.match(shown.content, /-one\n\+two/);
  const missing = await call("git_diff", { repository: "diff-app", commit: "--output=x" });
  assert.match(missing.content, /There is no commit called/);
  assert.equal(existsSync(path.join(dir, "x")), false, "an option dressed as a commit is never passed to git");
});

test("git_branch creates and switches, and refuses a switch that would overwrite uncommitted work", async () => {
  const dir = repository("branch-app", { "a.txt": "main\n" });
  commitAll(dir, "first");

  const made = await call("git_branch", { repository: "branch-app", action: "create", branch: "feature/login" });
  assert.equal(made.ok, true, made.content);
  assert.match(made.content, /Created branch feature\/login from the current commit and switched to it/);
  assert.equal(git(dir, "branch", "--show-current").trim(), "feature/login");

  writeFileSync(path.join(dir, "a.txt"), "feature\n");
  commitAll(dir, "feature work");
  writeFileSync(path.join(dir, "a.txt"), "unsaved work\n");

  const blocked = await call("git_branch", { repository: "branch-app", action: "switch", branch: "main" });
  assert.equal(blocked.ok, false);
  assert.match(blocked.content, /Still on the same branch: switching to main would overwrite uncommitted changes to a\.txt/);
  assert.equal(git(dir, "branch", "--show-current").trim(), "feature/login");
  assert.equal(readFileSync(path.join(dir, "a.txt"), "utf8"), "unsaved work\n");

  const again = await call("git_branch", { repository: "branch-app", action: "create", branch: "feature/login" });
  assert.match(again.content, /already a branch called feature\/login/);
  const bad = await call("git_branch", { repository: "branch-app", action: "create", branch: "-f" });
  assert.match(bad.content, /cannot be a branch name/);
  const nope = await call("git_branch", { repository: "branch-app", action: "switch", branch: "nowhere" });
  assert.match(nope.content, /There is no branch called nowhere\. Branches: feature\/login, main\./);
  const deleting = await call("git_branch", { repository: "branch-app", action: "delete", branch: "main" });
  assert.match(deleting.content, /not one of those/);

  const list = await call("git_branch", { repository: "branch-app" });
  assert.match(list.content, /\* feature\/login at [0-9a-f]+/);
  assert.match(list.content, / {2}main at [0-9a-f]+/);
});

test("git_init starts a repository in a project folder, leaves node_modules and .env out, and never nests one", async () => {
  const dir = path.join(workspace, "fresh-app");
  mkdirSync(path.join(dir, "node_modules", "left-pad"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", "left-pad", "index.js"), "module.exports = 1;\n");
  writeFileSync(path.join(dir, ".env"), "SECRET=1\n");
  writeFileSync(path.join(dir, "server.js"), "console.log('hi')\n");

  disarmCommands();
  try {
    // Inside the workspace without machine access: the repository around the
    // workspace is out of reach, so this folder counts as not in one.
    const started = await call("git_init", { repository: "fresh-app" });
    assert.equal(started.ok, true, started.content);
    assert.match(started.content, /^Started a git repository in .*fresh-app, on branch \S+\. Nothing is committed yet\. Added a \.gitignore that leaves out node_modules\/, \.env/);
  } finally {
    armCommands();
  }
  assert.equal(readFileSync(path.join(dir, ".gitignore"), "utf8"), "node_modules/\n.env\n");
  git(dir, "config", "user.name", "Test Person");
  git(dir, "config", "user.email", "test@example.test");

  const committed = await call("git_commit", { repository: "fresh-app", message: "First", all: true });
  assert.equal(committed.ok, true, committed.content);
  assert.deepEqual(git(dir, "show", "--name-only", "--format=", "HEAD").trim().split(/\r?\n/).sort(), [".gitignore", "server.js"]);

  const again = await call("git_init", { repository: "fresh-app" });
  assert.equal(again.ok, false);
  assert.match(again.content, /is already a git repository\. Nothing was changed\./);
  mkdirSync(path.join(dir, "src"), { recursive: true });
  const nested = await call("git_init", { repository: "fresh-app/src" });
  assert.match(nested.content, /is already inside the git repository at .*fresh-app\. Nothing was changed\./);
  assert.equal(existsSync(path.join(dir, "src", ".git")), false);
});

// ------------------------------------------------------------------ where git may reach, and what it may run

test("without machine access, a workspace folder that is not a repository is not answered for by one around the workspace", async () => {
  mkdirSync(path.join(workspace, "plain-folder"), { recursive: true });
  disarmCommands();
  try {
    const result = await call("git_status", { repository: "plain-folder" });
    assert.equal(result.ok, false);
    assert.match(result.content, /not in a git repository/);
    const elsewhere = await call("git_status", { repository: outer });
    assert.equal(elsewhere.ok, false);
    assert.match(elsewhere.content, /outside my workspace/);
  } finally {
    armCommands();
  }
  // And the converse, so the refusal above is the ceiling at work: with access
  // to the machine, the same folder is answered for by the repository around it.
  const armed = await call("git_status", { repository: "plain-folder" });
  assert.equal(armed.ok, true, armed.content);
  assert.match(armed.content, /Repository: .*trhai-git-tools-[^\\/]+\n/);
});

test("a repository's own fsmonitor setting is not run, and one naming a filter program is refused outright", async () => {
  // Precondition, so this test cannot pass for the wrong reason: plain git does run it.
  const twin = repository("fsmonitor-twin", { "a.txt": "a\n" });
  git(twin, "config", "core.fsmonitor", "echo ran > fsmonitor-ran.txt; exit 1");
  try { git(twin, "status", "--porcelain"); } catch { /* git may complain about the hook's exit; the marker is what counts */ }
  assert.equal(existsSync(path.join(twin, "fsmonitor-ran.txt")), true, "plain git status runs core.fsmonitor");

  const dir = repository("fsmonitor-app", { "a.txt": "a\n" });
  git(dir, "config", "core.fsmonitor", "echo ran > fsmonitor-ran.txt; exit 1");
  const status = await call("git_status", { repository: "fsmonitor-app" });
  assert.equal(status.ok, true, status.content);
  assert.equal(existsSync(path.join(dir, "fsmonitor-ran.txt")), false);

  const filtered = repository("filter-app", { "a.txt": "a\n", ".gitattributes": "*.txt filter=evil\n" });
  git(filtered, "config", "filter.evil.clean", "echo ran > filter-ran.out; cat");
  for (const [name, args] of [
    ["git_status", {}], ["git_diff", {}], ["git_commit", { message: "x", all: true }]
  ] as const) {
    const result = await call(name, { repository: "filter-app", ...args });
    assert.equal(result.ok, false, name);
    assert.match(result.content, /own settings tell git to start a program \(filter\.evil\.clean\)/);
  }
  assert.equal(existsSync(path.join(filtered, "filter-ran.out")), false);
});

test("a commit from here does not run the repository's hooks, and says it did not", async () => {
  const hook = "#!/bin/sh\necho ran > hook-ran.txt\n";
  // Precondition: plain git runs the hook.
  const twin = repository("hook-twin", { "a.txt": "a\n" });
  writeFileSync(path.join(twin, ".git", "hooks", "pre-commit"), hook, { mode: 0o755 });
  git(twin, "add", "a.txt");
  git(twin, "commit", "-q", "-m", "first");
  assert.equal(existsSync(path.join(twin, "hook-ran.txt")), true, "plain git commit runs pre-commit");

  const dir = repository("hook-app", { "a.txt": "a\n" });
  writeFileSync(path.join(dir, ".git", "hooks", "pre-commit"), hook, { mode: 0o755 });
  const result = await call("git_commit", { repository: "hook-app", message: "first", all: true });
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /has a hook \(pre-commit\) that was not run/);
  assert.equal(existsSync(path.join(dir, "hook-ran.txt")), false);
});

// ------------------------------------------------------------------ when they are offered, and at what level

test("the git tools are offered when a request is about git, and a commit or branch request is narrowed to that tool", () => {
  for (const asked of ["what's the git status of my app", "show me the last commits", "what changed since yesterday?", "switch to the dev branch", "show the diff"]) {
    assert.equal(asksAboutGit(asked), true, asked);
  }
  assert.equal(asksAboutGit("what's the weather"), false);

  for (const asked of ["commit my changes", "please commit everything with the message 'tidy up'", "can you commit that", "git commit the fix", "make a commit for the login page"]) {
    assert.equal(asksToCommit(asked), true, asked);
    assert.deepEqual(actionAskedFor(asked), { tools: ["git_commit"], lookups: ["git_status", "git_diff"] }, asked);
  }
  for (const asked of ["checkout main", "put the app under version control"]) {
    assert.equal(asksAboutGit(asked), true, asked);
  }
  for (const asked of ["start a git repo for my todo app", "git init the calculator", "put my app under version control", "create a new repository here"]) {
    assert.equal(asksToStartARepository(asked), true, asked);
    assert.deepEqual(actionAskedFor(asked), { tools: ["git_init"], lookups: [] }, asked);
  }
  for (const asked of ["commit this to memory", "commit that I like tea to memory", "what does commit mean?", "fix the bug and tell me what to commit"]) {
    assert.equal(asksToCommit(asked), false, asked);
  }
  for (const asked of ["create a branch called login", "make a new branch for the redesign", "switch to the main branch", "switch back to the dev branch"]) {
    assert.equal(asksForABranchChange(asked), true, asked);
    assert.deepEqual(actionAskedFor(asked), { tools: ["git_branch"], lookups: ["git_status"] }, asked);
  }

  const names = (tools: Array<{ function: { name: string } }>) => tools.map((tool) => tool.function.name);
  assert.ok(names(availableTools(true, { git: true })).includes("git_commit"));
  assert.ok(!names(availableTools(true, { git: false })).some((name) => name.startsWith("git_")));

  assert.equal(permissionLevelOf("git_status"), 1);
  assert.equal(permissionLevelOf("git_log"), 1);
  assert.equal(permissionLevelOf("git_diff"), 1);
  assert.equal(permissionLevelOf("git_commit"), 2);
  assert.equal(permissionLevelOf("git_branch"), 2);
  assert.equal(permissionLevelOf("git_init"), 2);
});

// ------------------------------------------------------------------ through the agent loop, with a scripted model

test("\"commit my changes\" reaches git_commit with only git's own tools in reach, and the reply is git's own line", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAgent } = await import("../src/services/agentLoop.js");
  const dir = repository("loop-app", { "README.md": "# one\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "README.md"), "# two\n");

  const question = "commit my changes in loop-app";
  const engine = await fakeEngine({
    models: ["llama3.1-8b"],
    reply: [
      { message: { content: "", tool_calls: [{ function: { name: "git_status", arguments: { repository: "loop-app" } } }] } },
      { message: { content: "", tool_calls: [{ function: { name: "git_commit", arguments: { repository: "loop-app", message: "Update the README heading", all: true } } }] } },
      { message: { content: "All done - I committed and pushed your changes." } }
    ]
  });
  try {
    const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
    const result = await runAgent(config, question, { memories: [], knowledge: [], request: question } as never);
    const offered = (engine.chats[0] as unknown as { tools: Array<{ function: { name: string } }> }).tools.map((tool) => tool.function.name).sort();
    assert.deepEqual(offered, ["git_commit", "git_diff", "git_status"]);
    assert.equal(git(dir, "log", "-1", "--format=%s").trim(), "Update the README heading");
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.match(result.text, /Committed [0-9a-f]{7,} on main: "Update the README heading"/);
      // Nothing was pushed, and the reply must not say it was.
      assert.doesNotMatch(result.text, /pushed/i);
    }
  } finally {
    engine.server.close();
  }
});

test("a model that says it committed and called nothing is not believed", async () => {
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAgent } = await import("../src/services/agentLoop.js");
  const { notDoneReply } = await import("../src/services/requiredAction.js");
  const dir = repository("loop-liar", { "a.txt": "a\n" });
  commitAll(dir, "first");
  writeFileSync(path.join(dir, "a.txt"), "b\n");
  const before = git(dir, "rev-parse", "HEAD").trim();

  const question = "commit my changes in loop-liar";
  const engine = await fakeEngine({
    models: ["llama3.1-8b"],
    reply: [{ message: { content: "Committed your changes!" } }, { message: { content: "Committed your changes!" } }]
  });
  try {
    const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
    const result = await runAgent(config, question, { memories: [], knowledge: [], request: question } as never);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.text, notDoneReply);
    assert.equal(git(dir, "rev-parse", "HEAD").trim(), before);
  } finally {
    engine.server.close();
  }
});

test("a push said to be done is dropped; a push said not to be done, or offered, stays", async () => {
  const { withoutPushClaims } = await import("../src/services/gitTools.js");
  assert.equal(withoutPushClaims("All done - I committed and pushed your changes."), "");
  assert.equal(withoutPushClaims("Committed the fix. I pushed it to GitHub too. Anything else?"), "Committed the fix. Anything else?");
  assert.equal(withoutPushClaims("I will push them now."), "");
  for (const honest of [
    "Committed. Nothing was pushed.",
    "It has not been pushed yet.",
    "I can push it to GitHub if you want.",
    "Would you like me to push it?",
    "Once you push, the team will see it."
  ]) {
    assert.equal(withoutPushClaims(honest), honest, honest);
  }
});

// ------------------------------------------------------------------ plain lookups, no model

test("a request that is only a git read is recognised, with where it says to look", async () => {
  const { parseGitLookup } = await import("../src/services/gitTools.js");
  assert.deepEqual(parseGitLookup("git status"), { tool: "git_status", args: {}, where: null });
  assert.deepEqual(parseGitLookup("what's the git status?"), { tool: "git_status", args: {}, where: null });
  assert.deepEqual(parseGitLookup("show me the git log for my-app"), { tool: "git_log", args: {}, where: "my-app" });
  assert.deepEqual(parseGitLookup("last 5 commits in todo-app"), { tool: "git_log", args: { count: 5 }, where: "todo-app" });
  assert.deepEqual(parseGitLookup("list the branches"), { tool: "git_branch", args: { action: "list" }, where: null });
  assert.deepEqual(parseGitLookup("git diff --staged"), { tool: "git_diff", args: { staged: true }, where: null });
  assert.deepEqual(parseGitLookup("staged changes"), { tool: "git_diff", args: { staged: true }, where: null });
  assert.deepEqual(parseGitLookup("uncommitted changes in my-app"), { tool: "git_status", args: {}, where: "my-app" });
  // Anything more than the lookup is the model's.
  for (const message of ["commit my changes", "what changed since yesterday and why", "branch out into new ideas", "explain the diff", "git push"]) {
    assert.equal(parseGitLookup(message), null, message);
  }
});

test("'git status in <folder>' is answered by git, with no model; an unknown place goes to the model", async () => {
  const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
  const dir = repository("lookup-app", { "index.js": "console.log(1);\n" });
  commitAll(dir, "First commit");
  writeFileSync(path.join(dir, "index.js"), "console.log(2);\n");
  disarmCommands();

  const status = await runAssistantOrchestrator({ mode: "general", userMessage: "git status in lookup-app", sessionId: "git-lookup" });
  assert.equal(status.strategy, "git", status.assistantMessage);
  assert.match(status.assistantMessage, /On branch main/);
  assert.match(status.assistantMessage, /index\.js \(modified\)/);

  const log = await runAssistantOrchestrator({ mode: "general", userMessage: "show me the last 3 commits in lookup-app", sessionId: "git-lookup" });
  assert.equal(log.strategy, "git", log.assistantMessage);
  assert.match(log.assistantMessage, /First commit/);

  // "on origin" names no workspace folder: not answered here (the model, absent in tests, gets it).
  const elsewhere = await runAssistantOrchestrator({ mode: "general", userMessage: "list the branches on origin", sessionId: "git-lookup" });
  assert.notEqual(elsewhere.strategy, "git");
});

test("a lookup's answer reads well in the chat: lines kept apart, a diff shown as a diff", async () => {
  const { gitReplyForChat } = await import("../src/services/gitTools.js");
  const status = gitReplyForChat("git_status", "Repository: C:\\work\\demo-app\nOn branch main.\nChanged but not staged (1): README.md (modified)");
  assert.equal(status, "In **demo-app**:\n\nOn branch main.\n\nChanged but not staged (1): README.md (modified)");

  const log = gitReplyForChat("git_log", "Repository: /w/demo-app\nThe last 2 commits, newest first:\n1e3f525  2026-12-03  Demo Person: Say *hello*\n4f1c56e  2026-12-03  Demo Person: First version");
  assert.equal(log, "In **demo-app**:\n\nThe last 2 commits, newest first:\n\n- `1e3f525` 2026-12-03 - Demo Person: Say \\*hello\\*\n- `4f1c56e` 2026-12-03 - Demo Person: First version");

  const branches = gitReplyForChat("git_branch", "Repository: /w/demo-app\nBranches (* is the current one):\n* main at 1e3f525\n  redesign at 4f1c56e (tracks origin/redesign, ahead 1)");
  assert.match(branches, /- \*\*main\*\* \(current\) at `1e3f525`\n- redesign at `4f1c56e` \(tracks origin\/redesign, ahead 1\)$/);

  const patch = "README.md | 2 ++\n 1 file changed, 2 insertions(+)\n\ndiff --git a/README.md b/README.md\n@@ -1 +1,3 @@\n # demo-app\n+\n+A ``` fence inside\n";
  const diff = gitReplyForChat("git_diff", `Repository: /w/demo-app\n${patch}`);
  assert.ok(diff.startsWith("In **demo-app**:\n\n````diff\n"), diff);
  assert.ok(diff.endsWith("\n````"), "a fence longer than any run of backticks inside");
  assert.equal(gitReplyForChat("git_diff", "Repository: /w/demo-app\nNothing is staged."), "In **demo-app**:\n\nNothing is staged.");
});

// ------------------------------------------------------------------ one folder, two spellings

/** The Windows 8.3 short name of a folder, or null where there is none (another OS, or short names off). */
function shortNameOf(long: string): string | null {
  if (process.platform !== "win32") return null;
  try {
    // Verbatim, so the quotes reach cmd as written rather than escaped again.
    const short = spawnSync("cmd.exe", ["/d", "/s", "/c", `for %I in ("${long}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
    return short && short.toLowerCase() !== long.toLowerCase() && existsSync(short) ? short : null;
  } catch {
    return null;
  }
}

test("a repository asked about by its short Windows name is still that repository (seen on CI)", async (t) => {
  const { repositoryAt, gitInit, inCallersSpelling } = await import("../src/services/gitTools.js");
  const long = mkdtempSync(path.join(tmpdir(), "trhai-git-a-long-folder-name-"));
  const short = shortNameOf(long);
  if (!short) {
    t.skip("this file system gives no short names");
    return;
  }
  git(long, "init", "-q", "-b", "main");
  const found = await repositoryAt(short);
  assert.ok(found.ok, found.ok ? "" : found.content);
  assert.equal(found.repo.top, path.resolve(short), "git's long spelling is put back in the caller's");
  assert.equal(inCallersSpelling(short, long), path.resolve(short));
  const again = await gitInit(short);
  assert.match(again.content, /is already a git repository\. Nothing was changed\./);
});
