import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The tests used to leave every throwaway folder they made in the temp folder: 145,000 of them
// on the PC this is built on. These hold the two things that stop it (tests/setup/isolate-state.ts
// and dataRoot in src/services/dataDirectory.ts).

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const setup = "./tests/setup/isolate-state.ts";

/** Runs a line of code in a process of its own and gives back what it printed. */
function run(code: string, flags: string[], env: NodeJS.ProcessEnv): string {
  const done = spawnSync(process.execPath, ["--import", "tsx", ...flags, "--input-type=module", "-e", code], {
    cwd: apiRoot,
    env,
    encoding: "utf8",
    timeout: 120_000
  });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
}

test("the temp folder the tests see is this run's own", () => {
  assert.match(path.basename(tmpdir()), /^trhai-t-/);
  assert.equal(process.env.TEMP, tmpdir());
});

test("a process that loads the set-up takes its temp folder away when it ends, with what was put in it", () => {
  const made = run(
    [
      'import { mkdtempSync, writeFileSync } from "node:fs";',
      'import { tmpdir } from "node:os";',
      'import path from "node:path";',
      'const folder = mkdtempSync(path.join(tmpdir(), "left-behind-"));',
      'writeFileSync(path.join(folder, "a-file.txt"), "x");',
      "console.log(JSON.stringify({ temp: tmpdir(), folder }));"
    ].join("\n"),
    ["--import", setup],
    process.env
  );
  const { temp, folder } = JSON.parse(made) as { temp: string; folder: string };

  // Its folder was inside this one's, and its own throwaway folder inside that.
  assert.equal(path.dirname(temp), tmpdir());
  assert.match(path.basename(temp), /^trhai-t-/);
  assert.equal(path.dirname(folder), temp);

  assert.equal(existsSync(folder), false, "the folder a test made is still there");
  assert.equal(existsSync(temp), false, "the run's temp folder is still there");
});

test("what is written as the process ends is taken away too: the removal comes last", () => {
  // The activity record is saved by an "exit" listener added long after the set-up's. Removed
  // before it, the folder was written back: eighteen test files left theirs that way.
  const made = run(
    [
      'import { mkdirSync, writeFileSync } from "node:fs";',
      'import { tmpdir } from "node:os";',
      'import path from "node:path";',
      "const temp = tmpdir();",
      'process.on("exit", () => {',
      '  mkdirSync(path.join(temp, "saved-late"), { recursive: true });',
      '  writeFileSync(path.join(temp, "saved-late", "a-file.txt"), "x");',
      "});",
      "await new Promise((done) => setTimeout(done, 10));",
      "console.log(temp);"
    ].join("\n"),
    ["--import", setup],
    process.env
  );

  assert.match(path.basename(made), /^trhai-t-/);
  assert.equal(existsSync(made), false, "the run's temp folder was put back as the process ended");
});

test("a changed TEMP does not change what is removed: only the folder the set-up made", () => {
  const keep = mkdtempSync(path.join(tmpdir(), "not-the-run-folder-"));
  const made = run(
    [
      'import { tmpdir } from "node:os";',
      "const temp = tmpdir();",
      `process.env.TEMP = process.env.TMP = process.env.TMPDIR = ${JSON.stringify(keep)};`,
      "console.log(temp);"
    ].join("\n"),
    ["--import", setup],
    process.env
  );

  assert.equal(existsSync(made), false, "the run's temp folder is still there");
  assert.equal(existsSync(keep), true, "a folder the set-up did not make was removed");
});

test("a test's data folder goes when its process does, without the set-up file too", () => {
  // Without the set-up: one test file run on its own. NODE_TEST_CONTEXT is what the runner sets.
  const made = run(
    [
      'import { mkdirSync, writeFileSync } from "node:fs";',
      'import path from "node:path";',
      'import { dataRoot } from "./src/services/dataDirectory.ts";',
      "const root = dataRoot();",
      "// Saved as the process ends, the way the activity record is.",
      'process.on("exit", () => {',
      "  mkdirSync(root, { recursive: true });",
      '  writeFileSync(path.join(root, "saved-late.json"), "{}");',
      "});",
      "await new Promise((done) => setTimeout(done, 10));",
      "console.log(root);"
    ].join("\n"),
    [],
    { ...process.env, NODE_TEST_CONTEXT: "child-v8" }
  );

  assert.equal(path.dirname(made), tmpdir());
  assert.match(path.basename(made), /^trhai-test-data-/);
  assert.equal(existsSync(made), false, "the data folder is still there");
});
