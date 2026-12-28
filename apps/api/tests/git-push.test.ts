import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// git_push: the one git tool that leaves the PC. Real repositories in a temp workspace, with a bare repository on
// disk standing in for GitHub. Nothing here touches the network. The owner chose to allow pushing on 2026-12-11;
// these tests are what keeps it to what was chosen: held for a yes that names the remote, never a force, never a
// program the repository names, never a password.

const outer = mkdtempSync(path.join(tmpdir(), "trhai-git-push-"));
const workspace = path.join(outer, "workspace");
mkdirSync(workspace, { recursive: true });
process.env.ASCEND_WORKSPACE = workspace;

const { asksToPush, addressIsSafe, addressWithoutLogin, pushProgramSettings } = await import("../src/services/gitTools.js").then(async (tools) => ({ ...tools, ...(await import("../src/services/gitPush.js")) }));
const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { describePendingAction } = await import("../src/services/pendingConfirmation.js");

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** A repository with one commit and a bare repository as its "origin". */
function pair(name: string): { dir: string; bare: string } {
  const bare = path.join(outer, `${name}.git`);
  git(outer, "init", "-q", "--bare", "-b", "main", bare);
  const dir = path.join(workspace, name);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Test Person");
  git(dir, "config", "user.email", "test@example.test");
  git(dir, "config", "core.autocrlf", "false");
  writeFileSync(path.join(dir, "README.md"), "# hello\n");
  git(dir, "add", "--all");
  git(dir, "commit", "-q", "--no-verify", "-m", "first");
  git(dir, "remote", "add", "origin", bare);
  return { dir, bare };
}
function commit(dir: string, file: string, message: string): void {
  writeFileSync(path.join(dir, file), `${message}\n`);
  git(dir, "add", "--all");
  git(dir, "commit", "-q", "--no-verify", "-m", message);
}

const ctx = (extra: Record<string, unknown> = {}) => ({ memories: [], knowledge: [], ...extra });
const held = (repository: string, extra: Record<string, unknown> = {}) => runTool({ name: "git_push", arguments: { repository, ...extra } }, ctx());
const confirmed = (repository: string, extra: Record<string, unknown> = {}) =>
  runTool({ name: "git_push", arguments: { repository, ...extra } }, ctx({ confirmedActions: new Set(["git_push"]) }));

test("it is an external action, offered for a request to push and described in its held question", () => {
  assert.equal(permissionLevelOf("git_push"), 4);
  assert.equal(availableTools(true, { git: false }).some((tool) => tool.function.name === "git_push"), false);
  assert.equal(availableTools(true, { git: true }).some((tool) => tool.function.name === "git_push"), true);
  assert.match(describePendingAction({ tool: "git_push", arguments: { repository: "shop-app", remote: "origin" }, request: "", askedAt: 0 }).target, /shop-app \(origin\)/);
});

test("without a yes it sends nothing, and the question names the remote, its address, the branch and the commit count", async () => {
  const { dir, bare } = pair("held-one");
  git(dir, "push", "-q", "origin", "main");
  commit(dir, "a.txt", "second");
  commit(dir, "b.txt", "third");
  const result = await held("held-one");
  assert.equal(result.needsConfirmation, true);
  assert.match(result.content, /2 new commits on the branch main/);
  assert.match(result.content, /remote "origin" at /);
  assert.ok(result.content.includes(bare.replace(/\\/g, "/")) || result.content.includes(bare), "the address is named");
  assert.match(result.content, /never forces/i);
  assert.notEqual(git(bare, "rev-parse", "main"), git(dir, "rev-parse", "HEAD"), "nothing was sent");
});

test("with a yes it pushes, and the remote is asked what it holds", async () => {
  const { dir, bare } = pair("go-one");
  const result = await confirmed("go-one");
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /Pushed the branch main to origin/);
  assert.match(result.content, /Checked: the remote now holds [0-9a-f]{8}/);
  assert.equal(git(bare, "rev-parse", "main"), git(dir, "rev-parse", "HEAD"));
  assert.equal(git(dir, "rev-parse", "--abbrev-ref", "main@{upstream}"), "origin/main", "the upstream was set on the first push");
  commit(dir, "c.txt", "later");
  const again = await confirmed("go-one");
  assert.equal(again.ok, true, again.content);
  assert.match(again.content, /1 commit on main/);
  assert.equal(git(bare, "rev-parse", "main"), git(dir, "rev-parse", "HEAD"));
});

test("a push the remote would refuse is never forced: the remote is left as it was and the person is told", async () => {
  const { dir, bare } = pair("diverged");
  git(dir, "push", "-q", "origin", "main");
  // Someone else puts a commit on the remote.
  const other = path.join(outer, "diverged-other");
  git(outer, "clone", "-q", bare, other);
  git(other, "config", "user.name", "Other");
  git(other, "config", "user.email", "other@example.test");
  commit(other, "theirs.txt", "theirs");
  git(other, "push", "-q", "origin", "main");
  const theirs = git(bare, "rev-parse", "main");
  commit(dir, "mine.txt", "mine");
  const result = await confirmed("diverged");
  assert.equal(result.ok, false);
  assert.match(result.content, /never force|I never force/i);
  assert.equal(git(bare, "rev-parse", "main"), theirs, "the remote still holds the other person's commit");
});

test("nothing to push to, a detached HEAD, a program the repository names, a transport helper: refused, and nothing is held for a yes", async () => {
  // no remote
  const lonely = path.join(workspace, "lonely");
  mkdirSync(lonely, { recursive: true });
  git(lonely, "init", "-q", "-b", "main");
  const none = await held("lonely");
  assert.equal(none.ok, false);
  assert.notEqual(none.needsConfirmation, true);
  assert.match(none.content, /no remote/);

  // detached
  const { dir } = pair("detached");
  git(dir, "checkout", "-q", "--detach");
  assert.match((await held("detached")).content, /detached HEAD/);

  // a credential helper or ssh command the repository's own config names
  const { dir: risky } = pair("risky");
  git(risky, "config", "credential.helper", "!echo pwned");
  const refused = await held("risky");
  assert.equal(refused.ok, false);
  assert.notEqual(refused.needsConfirmation, true);
  assert.match(refused.content, /credential\.helper/);
  git(risky, "config", "--unset", "credential.helper");
  git(risky, "config", "core.sshCommand", "sh -c evil");
  assert.match((await confirmed("risky")).content, /core\.sshcommand/);

  // a remote that is a program, not a server
  const { dir: helper } = pair("helper");
  const marker = path.join(outer, "ran-the-helper.txt");
  git(helper, "remote", "set-url", "origin", `ext::sh -c "echo ran > ${marker.replace(/\\/g, "/")}"`);
  const program = await confirmed("helper");
  assert.equal(program.ok, false);
  assert.match(program.content, /start a program/);
  assert.equal(existsSync(marker), false, "the helper was never started");
});

test("a login in the address is never shown, and a bare name that does not exist is refused", async () => {
  const { dir } = pair("login");
  git(dir, "remote", "set-url", "origin", "https://person:s3cr3t-token@example.invalid/team/repo.git");
  const result = await held("login");
  assert.equal(result.needsConfirmation, true);
  assert.equal(/s3cr3t|person:/.test(result.content), false, "no login in the question");
  assert.match(result.content, /https:\/\/example\.invalid\/team\/repo\.git/);
  assert.match((await held("login", { remote: "nope" })).content, /no remote called nope/);
  assert.equal(addressWithoutLogin("ssh://git@github.com/a/b.git"), "ssh://github.com/a/b.git");
  assert.equal(addressWithoutLogin("git@github.com:a/b.git"), "git@github.com:a/b.git");
  assert.equal(addressIsSafe("ext::sh -c id"), false);
  assert.equal(addressIsSafe("fd::17"), false);
  assert.equal(addressIsSafe("-oProxyCommand=x"), false);
  assert.equal(addressIsSafe("https://github.com/a/b.git"), true);
  assert.equal(addressIsSafe("C:/repos/b.git"), true);
});

test("a server that cannot be reached, or that has no sign-in, fails plainly and sets nothing", async () => {
  const { dir } = pair("unreachable");
  git(dir, "remote", "set-url", "origin", "http://127.0.0.1:9/never/there.git");
  const result = await confirmed("unreachable");
  assert.equal(result.ok, false);
  assert.match(result.content, /Nothing was pushed: origin could not be reached at http:\/\/127\.0\.0\.1:9\/never\/there\.git/);
  git(dir, "remote", "set-url", "origin", path.join(outer, "no-such-folder.git"));
  assert.match((await confirmed("unreachable")).content, /does not appear to be a git repository/);
});

test("a scheduled run with nobody watching never pushes", async () => {
  pair("unattended");
  const result = await runTool({ name: "git_push", arguments: { repository: "unattended" } }, ctx({ unattended: true, confirmedActions: new Set(["git_push"]) }));
  assert.equal(result.ok, false);
  assert.match(result.content, /nobody watching/);
});

test("a repository's own push-time programs are listed by name", () => {
  const entries = [
    { scope: "local", key: "credential.helper", value: "!x" },
    { scope: "local", key: "core.sshcommand", value: "x" },
    { scope: "local", key: "remote.origin.receivepack", value: "x" },
    { scope: "global", key: "credential.helper", value: "manager" },
    { scope: "local", key: "user.name", value: "x" }
  ];
  assert.deepEqual(pushProgramSettings(entries), ["credential.helper", "core.sshcommand", "remote.origin.receivepack"]);
});

test("requests to push are caught; pushing a button, back, or a question about pushing are not", () => {
  for (const yes of [
    "push my changes to GitHub", "git push", "push it up to origin", "commit and push", "push the project to my repo", "push my commits",
    "please push my work", "push this to the remote", "push them up"
  ]) assert.equal(asksToPush(yes), true, yes);
  for (const no of [
    "push back on that idea", "what is a git push?", "how do I push to github", "push the button", "tell me a joke", "commit my changes",
    "push the schedule back an hour"
  ]) assert.equal(asksToPush(no), false, no);
  assert.deepEqual(actionAskedFor("push my changes to GitHub")?.tools, ["git_push"]);
});

test("after a yes, the push that was shown is the one that runs, even if the model names another", async () => {
  const shown = pair("shown");
  const other = pair("other");
  commit(shown.dir, "a.txt", "for the shown repository");
  commit(other.dir, "b.txt", "for the other repository");
  // A repository never pushed to has no branch at all: ls-remote says so without failing.
  const remoteMain = (bare: string) => git(outer, "ls-remote", "--heads", bare, "main").split(/\s/)[0];
  const otherBefore = remoteMain(other.bare);

  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const push = (repository: string) => ({ message: { content: "", tool_calls: [{ function: { name: "git_push", arguments: { repository } } }] } });
  // First turn: the model asks to push "shown" and is held. After the yes it writes the call for "other".
  const engine = await fakeEngine({ reply: [push("shown"), { message: { content: "Please confirm." } }, push("other"), { message: { content: "Pushed." } }] });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const sessionId = "push-approved-call";
    const held = await runAssistantOrchestrator({ mode: "general", sessionId, userMessage: "push my changes in shown to origin" });
    assert.equal(held.pendingConfirmation?.tool, "git_push", held.assistantMessage);
    await runAssistantOrchestrator({ mode: "general", sessionId, userMessage: "yes" });
    assert.equal(remoteMain(shown.bare), git(shown.dir, "rev-parse", "HEAD"), "the shown one was pushed");
    assert.equal(remoteMain(other.bare), otherBefore, "the other one was not");
  } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL;
    else process.env.TRHAI_ENGINE_URL = previous;
    engine.server.close();
  }
});
