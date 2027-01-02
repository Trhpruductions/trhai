import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { childEnvironment } from "./childEnv.js";
import { loopbackPreload } from "./appRunner.js";
import { killTree } from "./buildVerification.js";
import { lowerPriority } from "./politeProcess.js";
import { testUnreal, unrealProject } from "./unrealProject.js";

// Running a project's own tests and saying what they found.
//
// "run its tests" had only run_command to reach for, which is offered only
// while machine access is on, and which says what the exit code was - not
// how many tests passed, or which failed. This finds the project's own test
// command, runs it, and reads the runner's own summary, so the answer is
// "12 passed, 2 failed: <the two>", not "exit code 1".
//
// What runs is whatever the project's test script says, and a script can do
// anything a shell can. So run_tests is level 3: the call is held and the
// person is shown the command and the folder before it runs (the gate in
// agentTools.ts puts the command into the held call, and the handler refuses
// if the project's test command has changed since). Machine access on is the
// same authorisation it is for run_command; a scheduled run never runs one.
// Around it, the same fences as an app the assistant starts: inside the
// workspace only, AETHQORIN's own secrets left out of the environment, and
// any server a node program starts listening on this PC only, not the
// network around it (loopbackOnly.cjs).

export type TestCommand = {
  /** What the person is shown, and what an approval is checked against: "npm test", "node --test", "python -m pytest -q". */
  label: string;
  kind: "npm" | "node-test" | "pytest" | "unreal";
};

export type TestCounts = { passed: number; failed: number; skipped: number; total: number | null };

export type TestRun =
  | { ran: false; reason: string }
  | {
    ran: true; exitCode: number | null; timedOut: boolean; counts: TestCounts | null; failures: string[]; tail: string[]; seconds: number;
    /** A build that failed before any test could run, in words. */
    problem?: string;
    /** The end of what it printed, long enough to hold the error itself; `tail` is what is shown. */
    output?: string;
    /** Only part of the check could be run, in words. Such a run is not a built or tested project. */
    partial?: string;
  };

/** npm's own placeholder for a project with no tests: it fails by design, and is not a test command. */
const npmPlaceholder = /no test specified/i;

const skippedDirs = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage", ".venv", "venv", "__pycache__"]);

/** Whether a folder holds, within two levels, a file a test runner would pick up. */
function hasFiles(dir: string, match: RegExp, depth = 2): boolean {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (skippedDirs.has(entry)) continue;
    const full = path.join(dir, entry);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      if (depth > 0 && hasFiles(full, match, depth - 1)) return true;
    } else if (match.test(entry)) {
      return true;
    }
  }
  return false;
}

/**
 * The project's own test command, or why there is none. In order: the
 * package.json "test" script (what the project's author said to run); node's
 * built-in runner when there are *.test.js files and no script; pytest when
 * there is Python test configuration or test_*.py files.
 */
export function detectTestCommand(dir: string): { ok: true; command: TestCommand } | { ok: false; reason: string } {
  // An Unreal project is built and then tested; with no tests, building it is still worth asking for.
  const unreal = unrealProject(dir);
  if (unreal) {
    if (unreal.tests.length > 0) return { ok: true, command: { label: "Unreal build, then its automation tests", kind: "unreal" } };
    if (unreal.editorTarget) return { ok: true, command: { label: "Unreal build (it has no automation tests)", kind: "unreal" } };
  }
  const pkgPath = path.join(dir, "package.json");
  if (existsSync(pkgPath)) {
    let script: unknown = null;
    try {
      script = (JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, unknown> }).scripts?.test;
    } catch {
      return { ok: false, reason: "its package.json could not be read as JSON" };
    }
    if (typeof script === "string" && script.trim() && !npmPlaceholder.test(script)) {
      return { ok: true, command: { label: "npm test", kind: "npm" } };
    }
  }
  if (hasFiles(dir, /\.test\.(?:js|mjs|cjs)$/)) return { ok: true, command: { label: "node --test", kind: "node-test" } };
  const pythonConfig = ["pytest.ini", "conftest.py", "tox.ini"].some((name) => existsSync(path.join(dir, name)))
    || (existsSync(path.join(dir, "pyproject.toml")) && /\[tool\.pytest/.test(readFileSync(path.join(dir, "pyproject.toml"), "utf8")));
  if (pythonConfig || hasFiles(dir, /^test_.+\.py$|_test\.py$/)) return { ok: true, command: { label: "python -m pytest -q", kind: "pytest" } };
  return {
    ok: false,
    reason: "it has no tests to run: no \"test\" script in package.json, no *.test.js files, and no pytest tests"
  };
}

const ansi = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

const count = (text: string, pattern: RegExp): number | null => {
  const found = pattern.exec(text);
  return found ? Number(found[1]) : null;
};

/**
 * What `npm test` runs in this folder, in package.json's own words, its pre and post scripts
 * included. A yes is to these: the command's name stays the same when they are rewritten.
 */
export function testScripts(dir: string): string {
  try {
    const scripts = (JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }).scripts ?? {};
    return ["pretest", "test", "posttest"].filter((name) => typeof scripts[name] === "string").map((name) => `${name}: ${scripts[name] as string}`).join("; ");
  } catch {
    return "";
  }
}

/**
 * The runner's own summary, read back: node's test runner (spec and TAP),
 * Jest, Vitest, Mocha, pytest, and the ok/FAIL lines of a built app's
 * smoke.js. Null when none of them said anything countable.
 */
export function parseTestCounts(raw: string): TestCounts | null {
  const output = raw.replace(ansi, "").replace(/\r/g, "");

  // node --test, spec reporter: "ℹ pass 12" / TAP: "# pass 12".
  const nodePass = count(output, /^(?:ℹ|#) pass (\d+)$/m);
  const nodeFail = count(output, /^(?:ℹ|#) fail (\d+)$/m);
  if (nodePass !== null && nodeFail !== null) {
    return {
      passed: nodePass, failed: nodeFail,
      skipped: (count(output, /^(?:ℹ|#) skipped (\d+)$/m) ?? 0) + (count(output, /^(?:ℹ|#) todo (\d+)$/m) ?? 0),
      total: count(output, /^(?:ℹ|#) tests (\d+)$/m)
    };
  }

  // Jest: "Tests:       1 failed, 2 skipped, 5 passed, 8 total".
  const jest = /^Tests:\s+(.+)$/m.exec(output);
  if (jest && /\btotal\b/.test(jest[1])) {
    return {
      passed: count(jest[1], /(\d+) passed/) ?? 0, failed: count(jest[1], /(\d+) failed/) ?? 0,
      skipped: (count(jest[1], /(\d+) skipped/) ?? 0) + (count(jest[1], /(\d+) todo/) ?? 0), total: count(jest[1], /(\d+) total/)
    };
  }

  // Vitest: " Tests  1 failed | 4 passed (5)".
  const vitest = /^\s*Tests\s+(.+\(\d+\))\s*$/m.exec(output);
  if (vitest) {
    return {
      passed: count(vitest[1], /(\d+) passed/) ?? 0, failed: count(vitest[1], /(\d+) failed/) ?? 0,
      skipped: (count(vitest[1], /(\d+) skipped/) ?? 0) + (count(vitest[1], /(\d+) todo/) ?? 0), total: count(vitest[1], /\((\d+)\)/)
    };
  }

  // pytest: "==== 3 passed, 1 failed, 2 skipped in 0.12s ====" (or the -q form without the rules).
  const pytest = /^=*\s*((?:\d+ (?:passed|failed|errors?|skipped|xfailed|xpassed|deselected|warnings?)(?:, )?)+)\s+in [\d.]+s/m.exec(output);
  if (pytest) {
    const passed = count(pytest[1], /(\d+) passed/) ?? 0;
    const failed = (count(pytest[1], /(\d+) failed/) ?? 0) + (count(pytest[1], /(\d+) errors?/) ?? 0);
    const skipped = (count(pytest[1], /(\d+) skipped/) ?? 0) + (count(pytest[1], /(\d+) xfailed/) ?? 0);
    return { passed, failed, skipped, total: passed + failed + skipped };
  }

  // Mocha: "  5 passing (20ms)", "  1 failing", "  2 pending".
  const mochaPass = count(output, /^\s*(\d+) passing\b/m);
  if (mochaPass !== null) {
    const failed = count(output, /^\s*(\d+) failing\b/m) ?? 0;
    const skipped = count(output, /^\s*(\d+) pending\b/m) ?? 0;
    return { passed: mochaPass, failed, skipped, total: mochaPass + failed + skipped };
  }

  // A built app's smoke.js: one "ok ..." or "FAIL ..." line per check.
  const lines = output.split("\n").map((line) => line.trim());
  const ok = lines.filter((line) => /^ok\b/.test(line)).length;
  const fail = lines.filter((line) => /^FAIL\b/.test(line)).length;
  if (ok + fail > 0) return { passed: ok, failed: fail, skipped: 0, total: ok + fail };
  return null;
}

/** The names of the tests that failed, as the runner printed them, first ten. */
export function failedTestNames(raw: string): string[] {
  const output = raw.replace(ansi, "").replace(/\r/g, "");
  const names: string[] = [];
  const add = (name: string) => {
    const clean = name.trim().replace(/\s+\(\d+(?:\.\d+)?m?s\)$/, "");
    if (clean && !names.includes(clean)) names.push(clean);
  };
  for (const line of output.split("\n")) {
    let found: RegExpExecArray | null;
    // node spec: "✖ name (1.2ms)"; not the "✖ failing tests:" heading, not a file-level line.
    if ((found = /^\s*✖\s+(.+)$/.exec(line)) && !/^failing tests:?$/.test(found[1].trim()) && !/\.(?:[cm]?[jt]s)(?:\s+\(|$)/.test(found[1])) add(found[1]);
    // TAP: "not ok 3 - name".
    else if ((found = /^\s*not ok \d+ - (.+?)(?:\s+#.*)?$/.exec(line))) add(found[1]);
    // pytest: "FAILED tests/test_x.py::test_name - AssertionError".
    else if ((found = /^FAILED (\S+)/.exec(line))) add(found[1]);
    // Jest: "  ● Suite › name".
    else if ((found = /^\s*●\s+(.+)$/.exec(line)) && !/Console$/.test(found[1])) add(found[1]);
    // smoke.js: "FAIL health responds 200".
    else if ((found = /^\s*FAIL\s+(.+)$/.exec(line))) add(found[1]);
  }
  return names.slice(0, 10);
}

const testTimeoutMs = Number(process.env.TRHAI_TEST_TIMEOUT_MS ?? 10 * 60_000);
const keptOutput = 200_000;

/** Runs the project's test command in `dir` and reads what it found. */
export async function runProjectTests(dir: string, command: TestCommand, timeoutMs = testTimeoutMs): Promise<TestRun> {
  if (command.kind === "unreal") return runUnrealProject(dir);
  const port = 4800 + Math.floor(Math.random() * 500);
  const preload = `--require ${JSON.stringify(loopbackPreload)}`;
  const env: NodeJS.ProcessEnv = {
    ...childEnvironment(),
    // Once, not watching: Vitest and Jest watch for changes unless told this is CI.
    CI: "1", NO_COLOR: "1", FORCE_COLOR: "0",
    // A built app's smoke test starts its server on PORT; a free-ish one, not 3000.
    PORT: String(port), SMOKE_PORT: String(port),
    NODE_OPTIONS: [process.env.NODE_OPTIONS, preload].filter(Boolean).join(" ")
  };
  // Set by node's own test runner for the processes it starts. Inherited, the
  // project's `node --test` reports to that parent instead of printing its
  // results, and there is nothing to read.
  delete env.NODE_TEST_CONTEXT;

  const started = Date.now();
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = command.kind === "npm"
        // npm is a .cmd on Windows, which Node will only start through a shell. The command is
        // this fixed string; nothing the model or the project wrote is put into it.
        ? spawn("npm test", { cwd: dir, env, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" })
        : command.kind === "node-test"
          ? spawn(process.execPath, ["--test"], { cwd: dir, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" })
          : spawn("python", ["-m", "pytest", "-q"], { cwd: dir, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
      // A project's tests can use every core: below normal, so the PC stays usable (politeProcess.ts).
      lowerPriority(child.pid);
    } catch (error) {
      resolve({ ran: false, reason: error instanceof Error ? error.message : "the test command could not be started" });
      return;
    }

    let output = "";
    const take = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > keptOutput) output = output.slice(-keptOutput);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);

    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);

    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({
        ran: false,
        reason: error.code === "ENOENT" && command.kind === "pytest"
          ? "Python is not installed on this PC (or not on its PATH), so pytest could not run"
          : error.message
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const clean = output.replace(ansi, "").replace(/\r/g, "");
      const tail = clean.split("\n").map((line) => line.trimEnd()).filter((line) => line.trim()).slice(-12);
      resolve({
        ran: true, exitCode: code, timedOut,
        counts: parseTestCounts(clean), failures: failedTestNames(clean), tail, output: clean.slice(-8000),
        seconds: Math.round((Date.now() - started) / 100) / 10
      });
    });
  });
}

/** An Unreal build and test run, in the shape every other test run is reported in. */
async function runUnrealProject(dir: string): Promise<TestRun> {
  const started = Date.now();
  const result = await testUnreal(dir);
  if (!result.ran) return result;
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  if (!result.built) {
    return { ran: true, exitCode: 1, timedOut: false, counts: null, failures: [], tail: result.lines, seconds, problem: result.problem };
  }
  const total = result.passed.length + result.failed.length;
  const failed = result.failed.length > 0 || result.errors.length > 0 || result.timedOut;
  return {
    ran: true, exitCode: failed ? 1 : 0, timedOut: result.timedOut,
    counts: total > 0 ? { passed: result.passed.length, failed: result.failed.length, skipped: 0, total } : null,
    failures: result.failed, tail: result.errors, seconds, ...(result.partial ? { partial: result.partial } : {})
  };
}

/** What the person is told, from the run itself: counts and names, not just an exit code. */
export function describeTestRun(project: string, command: TestCommand, run: TestRun): { ok: boolean; content: string } {
  if (!run.ran) return { ok: false, content: `The tests in ${project} could not be run: ${run.reason}.` };
  const where = `\`${command.label}\` in ${project}, ${run.seconds}s`;
  if (run.problem) {
    return { ok: true, content: [`The build of ${project} FAILED: ${run.problem} (${where}).`, ...run.tail].join("\n") };
  }
  if (run.partial) return { ok: true, content: `${run.partial} (${project}, ${run.seconds}s)` };
  if (command.kind === "unreal" && run.exitCode === 0 && !run.counts) {
    return { ok: true, content: `${project} built without errors (${where}). It has no automation tests.` };
  }
  const { counts } = run;
  const countWords = counts
    ? [`${counts.passed} passed`, `${counts.failed} failed`, ...(counts.skipped ? [`${counts.skipped} skipped`] : [])].join(", ")
      + (counts.total !== null ? ` (${counts.total} in all)` : "")
    : null;
  const failures = run.failures.length > 0 ? `\nFailed:\n${run.failures.map((name) => `- ${name}`).join("\n")}` : "";
  const tail = `\nLast lines:\n${run.tail.join("\n")}`;

  if (run.timedOut) {
    const limit = command.kind === "unreal" ? "their time limit" : `${Math.round(testTimeoutMs / 60_000)} minutes`;
    return { ok: false, content: `The tests did not finish within ${limit} and were stopped (${where}).${countWords ? ` So far: ${countWords}.` : ""}${failures}${tail}` };
  }
  const passedAll = run.exitCode === 0 && (!counts || counts.failed === 0);
  if (passedAll) {
    return { ok: true, content: countWords ? `All tests passed: ${countWords} (${where}).` : `The tests passed: the command finished with no failures, but printed no count (${where}).${tail}` };
  }
  if (counts && counts.failed > 0) return { ok: true, content: `Tests FAILED: ${countWords} (${where}).${failures}${tail}` };
  return { ok: true, content: `The test command failed with exit code ${run.exitCode}${countWords ? ` after ${countWords}` : ", before reporting any tests"} (${where}).${failures}${tail}` };
}

/**
 * Whether a request asks for a project's tests to be run, so run_tests is
 * offered: "run the tests", "re-run its test suite", "do the tests pass?",
 * "check the calculator's tests", "run its smoke test". Not "write tests for
 * it", which is writing, and not a test of something else ("test my mic").
 */
export function asksToRunTests(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (/\b(?:write|add|create|generate|make)\b[^.?!]*\btests?\b/.test(text) && !/\b(?:run|re-?run)\b/.test(text)) return false;
  return /\b(?:run|re-?run|execute|kick off|start)\b[^.?!]{0,40}\b(?:tests?|test suite|specs?|smoke ?tests?|pytest|unit tests?)\b/.test(text)
    || /\b(?:do|does|are|is) (?:the |all |its |my |their |all the )?(?:tests?|test suite|specs?)\b[^.?!]{0,20}\b(?:pass|passing|green|work|broken|fail(?:ing)?)\b/.test(text)
    || /\bcheck\b[^.?!]{0,40}\b(?:tests?|test suite)\b/.test(text)
    || /\b(?:npm test|node --test|pytest)\b/.test(text);
}

/**
 * Whether a request asks for something besides running tests: a change to make,
 * or a file to read or explain.
 *
 * Seen live in 0.1.20, on the owner's own game: "open catfight-game ... Add a
 * pause ... Add a test for it, run the tests, and tell me what you changed" ran
 * the tests, answered "22 passed" and dropped everything else. Running tests is
 * only the whole answer when it is the whole request.
 */
export function asksForMoreThanTests(message: string): boolean {
  // Names with a separator in them are projects and files, not orders: "build-tool", "notes_app".
  const text = (message ?? "").toLowerCase().replace(/\b[\w]+(?:[-_.][\w]+)+\b/g, " ").replace(/\bmake sure\b/g, " ");
  return /\b(?:add|fix|implement|change|edit|update|create|build|make|write|refactor|remove|delete|rename|improve|install|finish|solve|repair|sort\s+(?:it|that|this|them)?\s*out|wire|hook\s+up|set\s+up|replace|patch|debug|upgrade|convert|move|read|explain|summari[sz]e)\b/.test(text);
}
