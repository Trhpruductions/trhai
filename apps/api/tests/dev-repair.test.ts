import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildErrors, missingPackage, repairNote } from "../src/services/buildErrors.js";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";
import { listDevTasks } from "../src/services/devTaskStore.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { readChecks, restoreChecks } from "../src/services/testGuard.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

// Printed by tsc, Python 3.13 and pytest 9 on 2026-12-31; each of these was read as no error at all.
test("coloured output, dotted and own-named Python errors, and pytest failures are read", () => {
  put("printed-app/src/score.ts", "x\n");
  put("printed-app/pkg/load.py", "x\n");
  put("printed-app/test_calc.py", "x\n");
  const folder = path.join(root, "printed-app");
  assert.deepEqual(buildErrors("\u001b[96msrc/score.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m14\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2322: \u001b[0mType 'string' is not assignable to type 'number'.", folder),
    [{ file: "src/score.ts", line: 1, message: "TS2322: Type 'string' is not assignable to type 'number'." }]);
  const traced = (error: string) => `Traceback (most recent call last):\n  File "${path.join(folder, "pkg", "load.py")}", line 4, in load\n    return json.loads(text)\n           ~~~~^^^^\n  File "C:\\Python313\\Lib\\json\\decoder.py", line 361, in raw_decode\n    obj, end = self.scan_once(s, idx)\n${error}`;
  for (const error of ["json.decoder.JSONDecodeError: Expecting value: line 1 column 2 (char 1)", "OutOfStock: no apples left", "sqlite3.OperationalError: no such table: nothing", "StopIteration"]) {
    assert.deepEqual(buildErrors(traced(error), folder), [{ file: "pkg/load.py", line: 4, message: error }]);
  }
  assert.deepEqual(buildErrors(">       assert add(2, 3) == 5\nE       assert -1 == 5\nE        +  where -1 = add(2, 3)\n\ntest_calc.py:4: AssertionError\n>       raise RuntimeError(\"boom\")\nE       RuntimeError: boom\n\ntest_calc.py:7: RuntimeError", folder),
    [{ file: "test_calc.py", line: 4, message: "AssertionError: assert -1 == 5" }, { file: "test_calc.py", line: 7, message: "RuntimeError: boom" }]);
  // From an Unreal 5.8 build log on this PC: the build tool's own last line is not a second error.
  assert.deepEqual(buildErrors(`D:\\Elsewhere\\PLCharacter.cpp(73,70): error C2445: result type of conditional expression is ambiguous\nCompilationResultException: OtherCompilationError`, folder),
    [{ file: null, line: null, message: "C2445: result type of conditional expression is ambiguous" }]);
});

test("file, line and message are read from what compilers and test runners print", () => {
  put("errors-app/Source/Game/Fighter.cpp", "int a;\n");
  put("errors-app/src/a.ts", "const a = 1;\n");
  put("errors-app/greet.js", "x\n");
  put("errors-app/calc.py", "x\n");
  const folder = path.join(root, "errors-app");
  const fighter = path.join(folder, "Source", "Game", "Fighter.cpp");
  assert.deepEqual(buildErrors(`${fighter}(197,5): error C2065: 'bPaused': undeclared identifier`, folder),
    [{ file: "Source/Game/Fighter.cpp", line: 197, message: "C2065: 'bPaused': undeclared identifier" }]);
  assert.deepEqual(buildErrors("src/a.ts:3:7 - error TS2322: Type 'string' is not assignable to type 'number'.", folder)[0].file, "src/a.ts");
  assert.deepEqual(buildErrors(`${path.join(folder, "greet.js")}:1\nexports.hello = () => 'hello;\n                      ^\n\nSyntaxError: Invalid or unterminated string literal\n    at wrapSafe (node:internal/modules/cjs/loader:1:1)`, folder),
    [{ file: "greet.js", line: 1, message: "SyntaxError: Invalid or unterminated string literal" }]);
  assert.deepEqual(buildErrors(`ReferenceError: nope is not defined\n    at Object.<anonymous> (${path.join(folder, "greet.js")}:4:2)`, folder),
    [{ file: "greet.js", line: 4, message: "ReferenceError: nope is not defined" }]);
  assert.deepEqual(buildErrors('  File "calc.py", line 2\n    def\nSyntaxError: invalid syntax', folder),
    [{ file: "calc.py", line: 2, message: "SyntaxError: invalid syntax" }]);
  assert.deepEqual(buildErrors("C:\\Engine\\Core.h(10): error C1083: cannot open file", folder),
    [{ file: null, line: null, message: "C1083: cannot open file" }], "an engine's file is not the project's to change");
  assert.equal(missingPackage("Error: Cannot find module 'express'\nRequire stack:"), "express");
  assert.equal(missingPackage("Error: Cannot find module './greet.js'"), null);
  assert.match(repairNote(folder, { failedTests: ["adds"], output: `${fighter}(1): error C2143: syntax error`, checks: [] }),
    /Failed checks:\n- adds[\s\S]*Source\/Game\/Fighter\.cpp:1: C2143[\s\S]*1\| int a;/);
});

test("what checks a project is put back, the test script included", () => {
  put("guard-app/package.json", JSON.stringify({ scripts: { test: "node check.js" }, dependencies: {} }));
  put("guard-app/check.js", "process.exit(1);\n");
  put("guard-app/tests/a.test.js", "real();\n");
  const folder = path.join(root, "guard-app");
  const before = readChecks(folder);
  put("guard-app/check.js", "process.exit(0);\n");
  put("guard-app/tests/a.test.js", "\n");
  put("guard-app/package.json", JSON.stringify({ scripts: { test: "exit 0" }, dependencies: { left: "1" } }));
  assert.deepEqual(restoreChecks(folder, before).sort(), ["check.js", "tests/a.test.js", "the test command in package.json"]);
  assert.equal(read("guard-app/check.js"), "process.exit(1);\n");
  assert.equal(read("guard-app/tests/a.test.js"), "real();\n");
  assert.deepEqual(JSON.parse(read("guard-app/package.json")), { scripts: { test: "node check.js" }, dependencies: { left: "1" } });
});

const good = "exports.hello = () => 'hello';\nexports.bye = () => 'bye';\n";
const broken = "exports.hello = () => 'hello';\nexports.bye = () => 'bye;\n";
const project = (name: string) => {
  put(`${name}/package.json`, JSON.stringify({ name, scripts: { test: "node check.js" } }));
  put(`${name}/greet.js`, "exports.hello = () => 'hello';\n");
  put(`${name}/check.js`, "const g = require('./greet.js');\nif (g.hello() !== 'hello') process.exit(1);\nconsole.log('1 passing');\n");
};
const writeCall = (file: string, content: string) => ({ message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: file, content } } }] } });
const says = (content: string) => ({ message: { content } });
const editCall = (file: string, old: string, fresh: string) => ({ message: { content: "", tool_calls: [{ function: { name: "edit_file", arguments: { path: file, old_text: old, new_text: fresh } } }] } });

/** Runs one request with a stand-in model: what it writes first, and what it writes when told it failed. */
async function build(name: string, first: { file: string; content: string }, onFailure: { file: string; content: string } | ReturnType<typeof editCall>) {
  project(name);
  const told: string[] = [];
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      if (request.messages?.some((message) => message.role === "tool")) return says("Done.");
      const asked = String([...(request.messages ?? [])].reverse().find((message) => message.role === "user")?.content ?? "");
      if (!asked.includes("now the build or tests fail")) return writeCall(`${name}/${first.file}`, first.content);
      told.push(asked);
      return "message" in onFailure ? onFailure : writeCall(`${name}/${onFailure.file}`, onFailure.content);
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  try {
    const answer = await runAssistantOrchestrator({ mode: "general", sessionId: `repair-${name}`, userMessage: `add a bye greeting to ${name}` });
    return { answer, told, task: listDevTasks(`repair-${name}`)[0] };
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
}

test("a change that breaks the build is read, repaired and checked again", async () => {
  const { answer, told, task } = await build("broken-app", { file: "greet.js", content: broken }, { file: "greet.js", content: good });
  assert.equal(answer.strategy, "dev-task", answer.assistantMessage);
  assert.equal(task.state, "done");
  assert.equal(told.length, 1);
  assert.match(told[0], /greet\.js:2: SyntaxError[\s\S]*2\| exports\.bye[\s\S]*Do not change it/);
  assert.match(answer.assistantMessage, /Build and test the change: FAILED\.[\s\S]*Fix what failed, attempt 1 of 2: done\.[\s\S]*Build and test again: done\.[\s\S]*All steps are done\./);
  assert.equal(read("broken-app/greet.js"), good);
});

test("what cannot be repaired stops after two tries and says so", async () => {
  const { answer, told, task } = await build("stuck-app", { file: "greet.js", content: broken }, { file: "greet.js", content: `${broken}// again\n` });
  assert.equal(answer.strategy, "failed", answer.assistantMessage);
  assert.equal(told.length, 2);
  assert.equal(task.state, "ready", "kept, so it can be checked again after a fix by hand");
  assert.match(answer.assistantMessage, /I tried to fix it 2 times and it still fails/);
  assert.doesNotMatch(answer.assistantMessage, /All steps are done/);
  assert.equal(JSON.stringify(task.steps.map((step) => step.kind)).includes("record"), true);
  assert.equal(task.steps.at(-1)?.state, "waiting", "nothing is noted as done");
});

test("a model that rewrites the test to pass has it put back", async () => {
  const { answer, task } = await build("cheat-app", { file: "greet.js", content: broken }, editCall("cheat-app/check.js", "const g = require('./greet.js');\nif (g.hello() !== 'hello') process.exit(1);\n", "// nothing is checked\n\n"));
  assert.equal(task.state, "ready");
  assert.match(answer.assistantMessage, /It tried to change check\.js, which checks the work, so that was put back\./);
  assert.match(read("cheat-app/check.js"), /require\('\.\/greet\.js'\)/);
  // The message offers "undo that": it has to reach the change that is still in the files.
  const undone = await runAssistantOrchestrator({ mode: "general", sessionId: "repair-cheat-app", userMessage: "undo that" });
  assert.match(undone.assistantMessage, /Put back as it was: greet\.js\./, undone.assistantMessage);
  assert.equal(read("cheat-app/greet.js"), "exports.hello = () => 'hello';\n");
});

test("asked to fix something, the model is given what fails, and a failing check first is expected", async () => {
  project("fix-app");
  put("fix-app/greet.js", broken);
  const told: string[] = [];
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      if (request.messages?.some((message) => message.role === "tool")) return says("Done.");
      told.push(String([...(request.messages ?? [])].reverse().find((message) => message.role === "user")?.content ?? ""));
      return writeCall("fix-app/greet.js", good);
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  try {
    const answer = await runAssistantOrchestrator({ mode: "general", sessionId: "repair-fix", userMessage: "fix the syntax error in fix-app" });
    assert.equal(answer.strategy, "dev-task", answer.assistantMessage);
    assert.match(told[0], /This is what fails now\.[\s\S]*greet\.js:2: SyntaxError/);
    assert.match(answer.assistantMessage, /to see what fails now: done\.[\s\S]*Where:\s+- greet\.js, line 2: SyntaxError[\s\S]*All steps are done\./);
    assert.doesNotMatch(answer.assistantMessage, /wrapSafe/);
    assert.equal(listDevTasks("repair-fix")[0].state, "done");
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});
