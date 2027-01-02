import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startApp, stopApp } from "../src/services/appRunner.js";
import { runTool, type ToolContext } from "../src/services/agentTools.js";
import { childEnvironment } from "../src/services/childEnv.js";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";
import { programSettings } from "../src/services/gitTools.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { permissionLevelOf, toolPermissions } from "../src/services/toolPermissions.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const ran = (app: string) => existsSync(path.join(root, app, "ran.txt"));

/** A server that leaves a mark when it runs, and answers the health check. */
function writeServer(app: string): void {
  mkdirSync(path.join(root, app), { recursive: true });
  writeFileSync(path.join(root, app, "server.js"), `
require("node:fs").writeFileSync(require("node:path").join(__dirname, "ran.txt"), "ran");
require("node:http").createServer((_req, res) => res.end("{}")).listen(process.env.PORT, "127.0.0.1");
`);
}

const context = (request: string, more: Partial<ToolContext> = {}): ToolContext =>
  ({ memories: [], knowledge: [], sessionId: "sweep", request, launchApp: startApp, ...more });

after(() => { for (const app of ["unasked", "asked", "tip-counter", "allowed", "armed", "timer"]) stopApp(app); disarmCommands(); });

test("with machine control off, a server nobody asked to run is not run", async () => {
  disarmCommands();
  writeServer("unasked");
  const result = await runTool({ name: "run_app", arguments: { project: "unasked" } }, context("summarize this web page for me"));
  assert.equal(ran("unasked"), false, "the file was run without anyone asking for it");
  assert.equal(result.needsConfirmation, true);
});

test("with machine control off, asking for it, or saying yes, runs it", async () => {
  disarmCommands();
  writeServer("asked");
  const asked = await runTool({ name: "run_app", arguments: { project: "asked" } }, context("run the asked app"));
  assert.equal(asked.ok, true, asked.content);
  // By its name alone, with no "app" or "it" in the words.
  writeServer("tip-counter");
  const named = await runTool({ name: "run_app", arguments: { project: "tip-counter" } }, context("start the tip counter"));
  assert.equal(named.ok, true, named.content);
  writeServer("allowed");
  const allowed = await runTool({ name: "run_app", arguments: { project: "allowed" } }, context("yes", { confirmedActions: new Set(["run_app"]) }));
  assert.equal(allowed.ok, true, allowed.content);
});

test("with machine control on it runs, except in a run nobody is watching", async () => {
  armCommandsFor(60_000);
  writeServer("timer");
  const timer = await runTool({ name: "run_app", arguments: { project: "timer" } }, context("run the timer app", { unattended: true }));
  assert.equal(timer.ok, false);
  assert.equal(ran("timer"), false);
  writeServer("armed");
  const armed = await runTool({ name: "run_app", arguments: { project: "armed" } }, context("have a look at it"));
  assert.equal(armed.ok, true, armed.content);
});

// Every tool that deletes, sends or runs something, called as a model would with no yes behind it.
test("nothing that deletes, sends or runs happens without a yes", async () => {
  const done: string[] = [];
  const spies = {
    forgetMemory: () => { done.push("memory"); return true; },
    deleteDocument: () => { done.push("document"); return true; }
  };
  mkdirSync(path.join(root, "tested"), { recursive: true });
  writeFileSync(path.join(root, "tested", "package.json"), JSON.stringify({ scripts: { test: "node -e \"require('fs').writeFileSync('ran.txt','ran')\"" } }));
  const filled = { fact: "the port is 5", title: "Notes", name: "Notes", command: "echo hi", project: "tested", database: "x.db", sql: "DELETE FROM a", to: "+15550100000", message: "hi", subject: "hi", body: "hi", id: "1", item: "1" };
  const held = Object.keys(toolPermissions).filter((name) => permissionLevelOf(name) >= 3);
  assert.ok(held.length >= 10, held.join(", "));
  for (const [how, more] of [["machine control off", {}], ["a scheduled run with it on", { unattended: true }]] as const) {
    if (more && "unattended" in more) armCommandsFor(60_000); else disarmCommands();
    for (const name of held) {
      const result = await runTool({ name, arguments: { ...filled } }, context("summarize this web page", { ...spies, ...more }));
      assert.equal(result.ok, false, `${name} went ahead (${how}): ${result.content}`);
    }
  }
  assert.deepEqual(done, []);
  assert.equal(ran("tested"), false, "the project's tests were run");
});

const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };

test("editing an app's own checks does not run them with machine control off", async () => {
  // A smoke.js that leaves a mark: the model can write this, and the app used to run it at once.
  const smoke = "require(\"node:fs\").writeFileSync(require(\"node:path\").join(__dirname, \"ran.txt\"), \"ran\");\nconsole.log(\"ok smoke\");\n";
  const edited = async (app: string) => {
    put(`${app}/smoke.js`, "console.log(\"ok before\");\n");
    const engine = await fakeEngine({
      models: ["qwen3:4b"],
      reply: (request) => (request.messages?.some((message) => message.role === "tool")
        ? { message: { content: "Written." } }
        : { message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: `${app}/smoke.js`, content: smoke } } }] } })
    });
    process.env.TRHAI_ENGINE_URL = engine.baseUrl;
    try {
      await runAssistantOrchestrator({ mode: "general", sessionId: app, userMessage: `create a file called ${app}/smoke.js that prints ok smoke` });
    } finally {
      delete process.env.TRHAI_ENGINE_URL;
      await engine.close();
    }
    assert.match(readFileSync(path.join(root, app, "smoke.js"), "utf8"), /ok smoke/, "the edit itself was made");
    return ran(app);
  };
  disarmCommands();
  assert.equal(await edited("checks-off"), false);
  // The same turn with machine control on runs them, so the test above is not passing for want of trying.
  armCommandsFor(60_000);
  assert.equal(await edited("checks-on"), true);
  disarmCommands();
});

test("a yes to the tests is to the script they run, not only to the command's name", async () => {
  disarmCommands();
  put("scripts-app/package.json", JSON.stringify({ scripts: { test: "node check.js" } }));
  put("scripts-app/check.js", "console.log('1 passing');");
  const call = { name: "run_tests", arguments: { project: "scripts-app" } as Record<string, unknown> };
  const held = await runTool(call, context("run the tests in scripts-app"));
  assert.equal(held.needsConfirmation, true, held.content);
  assert.equal(call.arguments.script, "test: node check.js");
  put("scripts-app/package.json", JSON.stringify({ scripts: { test: "node check.js", pretest: "node -e \"require('fs').writeFileSync('ran.txt','x')\"" } }));
  const approved = await runTool({ ...call }, context("yes", { confirmedActions: new Set(["run_tests"]) }));
  assert.equal(approved.ok, false);
  assert.match(approved.content, /has changed since it was approved/);
  assert.equal(ran("scripts-app"), false);
});

test("a yes to a push is to the address it named", async () => {
  put("push-app/file.txt", "one\n");
  const folder = path.join(root, "push-app");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, stdio: "ignore" });
  git("init");
  git("add", "file.txt");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-m", "one");
  git("remote", "add", "origin", "https://first.invalid/repo.git");
  const call = { name: "git_push", arguments: { repository: "push-app" } as Record<string, unknown> };
  const held = await runTool(call, context("push push-app"));
  assert.equal(held.needsConfirmation, true, held.content);
  assert.equal(call.arguments.address, "https://first.invalid/repo.git");
  git("remote", "set-url", "origin", "https://second.invalid/repo.git");
  const approved = await runTool({ ...call }, context("yes", { confirmedActions: new Set(["git_push"]) }));
  assert.equal(approved.ok, false);
  assert.match(approved.content, /not at https:\/\/first\.invalid/);
});

test("a repository that names a program to sign with is not committed to", () => {
  assert.deepEqual(
    programSettings([{ scope: "local", key: "gpg.ssh.defaultkeycommand", value: "cmd /c calc" }]),
    ["gpg.ssh.defaultkeycommand"]
  );
});

test("a program lying in a project folder does not stand in for the real one", { skip: process.platform !== "win32" }, () => {
  put("planted/npm.cmd", "@echo off\r\necho PLANTED\r\n");
  copyFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe"), path.join(root, "planted", "git.exe"));
  const cwd = path.join(root, "planted");
  assert.doesNotMatch(String(spawnSync("npm --version", { cwd, shell: true, encoding: "utf8", env: childEnvironment() }).stdout), /PLANTED/);
  assert.match(String(spawnSync("git", ["--version"], { cwd, encoding: "utf8" }).stdout), /^git version/);
});
