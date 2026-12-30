import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-scheduled-code-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.TRHAI_UNREAL_ROOT = path.join(workspace, "..", "no-engine");
process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";

const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { useUnrealRunner } = await import("../src/services/unrealProject.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

// The scheduler says a scheduled run never gets command access, "even if machine control happens
// to be switched on": nobody is watching it. The shortcuts that need no model have to keep that too.

function project(name: string, files: Record<string, string>): string {
  const dir = path.join(workspace, name);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

const ran = path.join(workspace, "it-ran.txt");
project("notes-app", {
  "package.json": JSON.stringify({ scripts: { test: "node mark.js" } }),
  "mark.js": `require("fs").writeFileSync(${JSON.stringify(ran)}, "ran")`
});
project("Fighter", { "Fighter.uproject": '{ "EngineAssociation": "5.8" }', "Source/FighterEditor.Target.cs": "" });

const scheduled = (userMessage: string, sessionId: string) =>
  runAssistantOrchestrator({ unattended: true, mode: "general", userMessage, sessionId });

test("a scheduled run does not run a project's code, even with machine access on", async () => {
  armCommands();
  let started = 0;
  const restore = useUnrealRunner({
    async run() { started += 1; return { code: 0, output: "", timedOut: false }; },
    open() { started += 1; return { pid: 1, exited: () => true, stop: () => {} }; }
  });
  try {
    for (const [asked, session] of [["run the tests for notes-app", "s1"], ["build Fighter", "s2"], ["open Fighter", "s3"]]) {
      const reply = await scheduled(asked, `schedule:${session}`);
      assert.match(reply.assistantMessage, /scheduled run|Nothing was (?:run|started)/i, asked);
      assert.equal(reply.pendingConfirmation, undefined, asked);
    }
    assert.equal(existsSync(ran), false, "the project's test script did not run");
    assert.equal(started, 0, "nothing of Unreal was started");
  } finally {
    restore();
    disarmCommands();
  }
});

test("a scheduled check of a build says it cannot, and is not recorded as done", async () => {
  const { stepSucceeded } = await import("../src/services/workPlan.js");
  const asked = ["Check the build", "check the build for notes-app", "Run the tests.", "rebuild my game"];
  for (const [index, userMessage] of asked.entries()) {
    const reply = await scheduled(userMessage, `schedule:c${index}`);
    assert.match(reply.assistantMessage, /^A scheduled run cannot build, test or open a project/, userMessage);
    assert.equal(stepSucceeded(reply), false, userMessage);
  }
  // Ordinary scheduled questions are still asked.
  for (const [index, userMessage] of ["Check the build log and summarise it", "What should I build next?"].entries()) {
    const reply = await scheduled(userMessage, `schedule:o${index}`);
    assert.doesNotMatch(reply.assistantMessage, /^A scheduled run cannot/, userMessage);
  }
});

