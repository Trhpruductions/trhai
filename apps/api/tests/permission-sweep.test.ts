import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startApp, stopApp } from "../src/services/appRunner.js";
import { runTool, type ToolContext } from "../src/services/agentTools.js";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";
import { permissionLevelOf, toolPermissions } from "../src/services/toolPermissions.js";
import { workspaceRoot } from "../src/services/workspace.js";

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
