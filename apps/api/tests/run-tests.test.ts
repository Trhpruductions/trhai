import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The workspace is a folder of its own, made before anything reads where it is.
const workspace = mkdtempSync(path.join(tmpdir(), "trhai-run-tests-"));
process.env.ASCEND_WORKSPACE = workspace;

const { asksToRunTests, detectTestCommand, failedTestNames, parseTestCounts, runProjectTests, describeTestRun } = await import("../src/services/testRunner.js");
const { runTool } = await import("../src/services/agentTools.js");
const { describePendingAction, recordPendingConfirmation, resetPendingConfirmations } = await import("../src/services/pendingConfirmation.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

// "run its tests" had only run_command - offered only with machine access on,
// and reporting an exit code. run_tests finds the project's own test command,
// asks before running it, and says how many passed and which failed.

function project(name: string, files: Record<string, string>): string {
  const dir = path.join(workspace, name);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

const twoPassOneFail = `import test from "node:test";
import assert from "node:assert/strict";
test("adds", () => assert.equal(1 + 1, 2));
test("subtracts", () => assert.equal(3 - 1, 2));
test("divides by zero", () => assert.equal(1 / 0, 0));
`;

// ------------------------------------------------------------------ finding the command

test("the project's own test command is found: its test script, node's runner, or pytest", () => {
  assert.deepEqual(detectTestCommand(project("with-script", { "package.json": JSON.stringify({ scripts: { test: "node --test" } }) })),
    { ok: true, command: { label: "npm test", kind: "npm" } });
  // npm's placeholder fails by design and is not a test command; the test files are.
  assert.deepEqual(detectTestCommand(project("placeholder", {
    "package.json": JSON.stringify({ scripts: { test: "echo \"Error: no test specified\" && exit 1" } }),
    "test/math.test.js": "// a test"
  })), { ok: true, command: { label: "node --test", kind: "node-test" } });
  assert.deepEqual(detectTestCommand(project("python", { "tests/test_math.py": "def test_x(): pass" })),
    { ok: true, command: { label: "python -m pytest -q", kind: "pytest" } });
  const none = detectTestCommand(project("no-tests", { "index.js": "console.log(1)" }));
  assert.equal(none.ok, false);
  assert.match(none.ok ? "" : none.reason, /no tests to run/);
  // node_modules is never searched: a dependency's tests are not the project's.
  const deps = detectTestCommand(project("deps-only", { "node_modules/x/a.test.js": "" }));
  assert.equal(deps.ok, false);
});

// ------------------------------------------------------------------ reading what the runner said

test("each runner's own summary is read as counts", () => {
  assert.deepEqual(parseTestCounts("ℹ tests 5\nℹ suites 0\nℹ pass 3\nℹ fail 1\nℹ cancelled 0\nℹ skipped 1\nℹ todo 0\n"),
    { passed: 3, failed: 1, skipped: 1, total: 5 });
  assert.deepEqual(parseTestCounts("1..3\n# tests 3\n# pass 3\n# fail 0\n"), { passed: 3, failed: 0, skipped: 0, total: 3 });
  assert.deepEqual(parseTestCounts("Test Suites: 1 failed, 1 total\nTests:       1 failed, 2 skipped, 5 passed, 8 total\n"),
    { passed: 5, failed: 1, skipped: 2, total: 8 });
  assert.deepEqual(parseTestCounts(" Test Files  1 failed (1)\n      Tests  1 failed | 4 passed (5)\n"),
    { passed: 4, failed: 1, skipped: 0, total: 5 });
  assert.deepEqual(parseTestCounts("....F\n===== 4 passed, 1 failed, 2 skipped in 0.12s =====\n"),
    { passed: 4, failed: 1, skipped: 2, total: 7 });
  assert.deepEqual(parseTestCounts("3 passed in 0.05s\n"), { passed: 3, failed: 0, skipped: 0, total: 3 });
  assert.deepEqual(parseTestCounts("  5 passing (20ms)\n  1 pending\n  2 failing\n"), { passed: 5, failed: 2, skipped: 1, total: 8 });
  assert.deepEqual(parseTestCounts("ok health responds 200\nok list is empty\nFAIL create returns 201\n"), { passed: 2, failed: 1, skipped: 0, total: 3 });
  // Colour codes are not part of the numbers.
  assert.deepEqual(parseTestCounts("\u001b[32mℹ pass 2\u001b[39m\n\u001b[31mℹ fail 0\u001b[39m\n"), { passed: 2, failed: 0, skipped: 0, total: null });
  assert.equal(parseTestCounts("Server started\nnothing countable here"), null);
});

test("the names of the failed tests are read out, not the headings around them", () => {
  assert.deepEqual(failedTestNames("✔ adds (0.5ms)\n✖ divides by zero (1.2ms)\n✖ failing tests:\n\ntest at a.test.mjs:5:1\n✖ divides by zero (1.2ms)\n"), ["divides by zero"]);
  assert.deepEqual(failedTestNames("ok 1 - adds\nnot ok 2 - divides by zero\n  ---\n"), ["divides by zero"]);
  assert.deepEqual(failedTestNames("FAILED tests/test_math.py::test_divide - ZeroDivisionError\n"), ["tests/test_math.py::test_divide"]);
  assert.deepEqual(failedTestNames("  ● Math › divides\n\n    expect(received)\n"), ["Math › divides"]);
  assert.deepEqual(failedTestNames("ok health\nFAIL create returns 201\n"), ["create returns 201"]);
});

// ------------------------------------------------------------------ really running them

test("a project's tests run below normal priority, and what they start does too, so the PC stays usable", { skip: process.platform !== "win32" && "Windows priority classes" }, async () => {
  // node --test runs each file in a process of its own: this one reads the priority it was given.
  const reads = `import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
test("started below normal", () => { assert.equal(os.getPriority(), os.constants.priority.PRIORITY_BELOW_NORMAL); });
`;
  const dir = project("polite-node", { "priority.test.mjs": reads });
  const run = await runProjectTests(dir, { label: "node --test", kind: "node-test" });
  assert.equal(run.ran, true);
  if (!run.ran) return;
  assert.deepEqual(run.counts, { passed: 1, failed: 0, skipped: 0, total: 1 });
});

test("node's runner, run for real: counts, the failure by name, and FAILED said plainly", async () => {
  const dir = project("real-node", { "math.test.mjs": twoPassOneFail });
  const command = { label: "node --test", kind: "node-test" as const };
  const run = await runProjectTests(dir, command);
  assert.equal(run.ran, true);
  if (!run.ran) return;
  assert.deepEqual(run.counts, { passed: 2, failed: 1, skipped: 0, total: 3 });
  assert.deepEqual(run.failures, ["divides by zero"]);
  const said = describeTestRun("real-node", command, run);
  assert.match(said.content, /^Tests FAILED: 2 passed, 1 failed \(3 in all\) \(`node --test` in real-node, [\d.]+s\)\./);
  assert.match(said.content, /\nFailed:\n- divides by zero/);
});

test("the project's npm test script, run for real through npm", async () => {
  const dir = project("real-npm", {
    "package.json": JSON.stringify({ name: "real-npm", private: true, type: "module", scripts: { test: "node --test" } }),
    "ok.test.mjs": "import test from \"node:test\";\ntest(\"works\", () => {});\ntest(\"also works\", () => {});\n"
  });
  const command = { label: "npm test", kind: "npm" as const };
  const run = await runProjectTests(dir, command);
  assert.equal(run.ran, true, run.ran ? "" : run.reason);
  if (!run.ran) return;
  assert.equal(run.exitCode, 0);
  assert.deepEqual(run.counts, { passed: 2, failed: 0, skipped: 0, total: 2 });
  assert.match(describeTestRun("real-npm", command, run).content, /^All tests passed: 2 passed, 0 failed \(2 in all\)/);
});

test("a run that never ends is stopped, and said to have been", async () => {
  const dir = project("hangs", { "hang.test.mjs": "import test from \"node:test\";\ntest(\"waits\", () => new Promise(() => setInterval(() => {}, 1000)));\n" });
  const command = { label: "node --test", kind: "node-test" as const };
  const run = await runProjectTests(dir, command, 1500);
  assert.equal(run.ran, true);
  if (!run.ran) return;
  assert.equal(run.timedOut, true);
  const said = describeTestRun("hangs", command, run);
  assert.equal(said.ok, false);
  assert.match(said.content, /did not finish within \d+ minutes and were stopped/);
});

test("a command that crashes before any test is not reported as passing", () => {
  const said = describeTestRun("broken", { label: "npm test", kind: "npm" }, {
    ran: true, exitCode: 1, timedOut: false, counts: null, failures: [], tail: ["Error: Cannot find module 'x'"], seconds: 0.4
  });
  assert.match(said.content, /^The test command failed with exit code 1, before reporting any tests/);
  assert.match(said.content, /Cannot find module 'x'/);
});

// ------------------------------------------------------------------ the gate: shown, approved, then run

test("run_tests is held for a yes, and what is held names the folder and the exact command", async () => {
  project("gate", { "math.test.mjs": twoPassOneFail });
  assert.equal(permissionLevelOf("run_tests"), 3);
  // Machine access off: the person is asked.
  disarmCommands();
  const call = { name: "run_tests", arguments: { project: "gate" } as Record<string, unknown> };
  const held = await runTool(call, { memories: [], knowledge: [] });
  assert.equal(held.needsConfirmation, true, held.content);
  assert.deepEqual(call.arguments, { project: "gate", command: "node --test" });
  assert.deepEqual(describePendingAction({ tool: "run_tests", arguments: call.arguments, request: "", askedAt: 0 }),
    { verb: "Run this project's tests", target: "node --test in gate" });

  // A command the model slipped in itself is not what the person is shown.
  const slipped = { name: "run_tests", arguments: { project: "gate", command: "del /s /q C:\\" } as Record<string, unknown> };
  await runTool(slipped, { memories: [], knowledge: [] });
  assert.equal(slipped.arguments.command, "node --test");

  const ran = await runTool(call, { memories: [], knowledge: [], confirmedActions: new Set(["run_tests"]) });
  assert.match(ran.content, /^Tests FAILED: 2 passed, 1 failed/);

  // Machine access on is the authorisation for commands, a project's tests included: run, not held.
  armCommands();
  try {
    const armed = await runTool({ name: "run_tests", arguments: { project: "gate" } }, { memories: [], knowledge: [] });
    assert.equal(armed.needsConfirmation, undefined);
    assert.match(armed.content, /^Tests FAILED: 2 passed, 1 failed/);
  } finally {
    disarmCommands();
  }
});

test("nothing is held that could not run: no folder, no tests, or a scheduled run", async () => {
  project("empty-project", { "README.md": "hello" });
  for (const [args, reason] of [
    [{ project: "not-there" }, /no project folder called "not-there"/],
    [{ project: "empty-project" }, /No tests were run in empty-project: it has no tests to run/],
    [{ project: "../outside" }, /no project folder called/],
    [{}, /run_tests needs project/]
  ] as const) {
    const result = await runTool({ name: "run_tests", arguments: { ...args } }, { memories: [], knowledge: [] });
    assert.equal(result.needsConfirmation, undefined, JSON.stringify(args));
    assert.equal(result.ok, false);
    assert.match(result.content, reason, JSON.stringify(args));
  }
  project("sched", { "a.test.mjs": "import test from \"node:test\";\ntest(\"x\", () => {});\n" });
  const unattended = await runTool({ name: "run_tests", arguments: { project: "sched" } }, { memories: [], knowledge: [], unattended: true });
  assert.match(unattended.content, /scheduled run has nobody to approve/);
});

test("a yes is to one command: if the project's test command has changed since, nothing runs", async () => {
  project("changes", { "a.test.mjs": "import test from \"node:test\";\ntest(\"x\", () => {});\n" });
  const result = await runTool({ name: "run_tests", arguments: { project: "changes", command: "npm test" } },
    { memories: [], knowledge: [], confirmedActions: new Set(["run_tests"]) });
  assert.equal(result.ok, false);
  assert.match(result.content, /Nothing was run: the tests in changes would now run `node --test`, not the `npm test` that was approved/);
});

test("from chat: a yes runs the held call as it was shown; a no runs nothing", async () => {
  project("chat-yes", { "a.test.mjs": "import test from \"node:test\";\ntest(\"one\", () => {});\n" });
  resetPendingConfirmations();
  recordPendingConfirmation("rt-yes", { tool: "run_tests", arguments: { project: "chat-yes", command: "node --test" }, request: "run the tests" });
  const yes = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-yes", userMessage: "yes" });
  assert.equal(yes.strategy, "tests");
  assert.match(yes.assistantMessage, /^All tests passed: 1 passed, 0 failed \(1 in all\) \(`node --test` in chat-yes/);

  recordPendingConfirmation("rt-no", { tool: "run_tests", arguments: { project: "chat-yes", command: "node --test" }, request: "run the tests" });
  const no = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-no", userMessage: "no" });
  assert.equal(no.assistantMessage, "Not run. No tests were started.");
});

// ------------------------------------------------------------------ when it is offered

test("asked to run the tests, the turn is held to run_tests; asked to write tests, it is not", () => {
  for (const message of [
    "run the tests", "run the tests for my calculator app", "re-run its test suite", "do the tests pass?",
    "are all the tests passing", "check the calculator's tests", "run its smoke test", "npm test the recipe box", "can you execute the unit tests"
  ]) {
    assert.equal(asksToRunTests(message), true, message);
    assert.deepEqual(actionAskedFor(message)?.tools, ["run_tests"], message);
  }
  for (const message of ["write tests for the calculator", "add a test for the divide function", "test my microphone", "what is a unit test?", "give me a name for my cat"]) {
    assert.equal(asksToRunTests(message), false, message);
  }
});

test("from chat, with no model: 'run the tests for <folder>' asks first, naming the folder and the command", async () => {
  const { disarmCommands: disarm } = await import("../src/services/commandRunner.js");
  disarm();
  project("tip-calculator", { "math.test.mjs": twoPassOneFail });
  resetPendingConfirmations();
  const asked = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-named", userMessage: "run the tests for tip-calculator" });
  assert.equal(asked.strategy, "confirm");
  assert.equal(asked.assistantMessage,
    "This would run `node --test` in tip-calculator - the project's own tests, which can do anything its test script says. "
    + "Say yes to run them, or no to leave them.");
  assert.deepEqual(asked.pendingConfirmation, { tool: "run_tests", verb: "Run this project's tests", target: "node --test in tip-calculator" });

  const ran = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-named", userMessage: "yes" });
  assert.match(ran.assistantMessage, /^Tests FAILED: 2 passed, 1 failed \(3 in all\) \(`node --test` in tip-calculator/);
  assert.match(ran.assistantMessage, /- divides by zero/);
});

test("from chat: 'run the tests' means the project worked on last; a place that is not a folder here goes to the model", async () => {
  const { noteProjectTouched } = await import("../src/services/activeProject.js");
  const { disarmCommands: disarm } = await import("../src/services/commandRunner.js");
  disarm();
  project("recent-one", { "a.test.mjs": "import test from \"node:test\";\ntest(\"one\", () => {});\n" });
  resetPendingConfirmations();
  noteProjectTouched("rt-recent", "recent-one/a.test.mjs");
  const asked = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-recent", userMessage: "run the tests" });
  assert.equal(asked.strategy, "confirm", asked.assistantMessage);
  assert.match(asked.assistantMessage, /^This would run `node --test` in recent-one /);

  // A folder whose name is a common word is not named by it.
  project("tests", { "a.test.mjs": "import test from \"node:test\";\ntest(\"x\", () => {});\n" });
  resetPendingConfirmations();
  const again = await runAssistantOrchestrator({ mode: "general", sessionId: "rt-recent", userMessage: "run the tests again" });
  assert.match(again.assistantMessage, /^This would run `node --test` in recent-one /, "the recent project, not a folder called tests");

  // Words around it that name no folder here are not guessed as the recent one.
  for (const message of ["run the tests in my-lib", "run the payments tests"]) {
    resetPendingConfirmations();
    const elsewhere = await runAssistantOrchestrator({
      mode: "general", sessionId: "rt-recent", userMessage: message, complete: async () => "ok"
    } as Parameters<typeof runAssistantOrchestrator>[0]);
    assert.notEqual(elsewhere.strategy, "confirm", message);
    assert.doesNotMatch(elsewhere.assistantMessage, /recent-one/, message);
  }
  // "in my-lib" names somewhere that is not a folder here: not guessed as the recent one.
  resetPendingConfirmations();
  const elsewhere = await runAssistantOrchestrator({
    mode: "general", sessionId: "rt-recent", userMessage: "run the tests in my-lib", complete: async () => "ok"
  } as Parameters<typeof runAssistantOrchestrator>[0]);
  assert.notEqual(elsewhere.strategy, "confirm");
  assert.doesNotMatch(elsewhere.assistantMessage, /recent-one/);
});
