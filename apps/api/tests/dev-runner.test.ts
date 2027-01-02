import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { approveDevTask, createDevTask, getDevTask, reloadDevTasksFromDisk } from "../src/services/devTaskStore.js";
import { devTaskReport, runDevTask, runNextDevStep } from "../src/services/devRunner.js";
import { workspaceRoot } from "../src/services/workspace.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const steps = [{ kind: "look" as const, title: "Look at the project" }, { kind: "test" as const, title: "Build and test it" }, { kind: "record" as const, title: "Note the result" }];
const project = (name: string, exit: number) => {
  put(`${name}/package.json`, JSON.stringify({ name, scripts: { test: "node check.js" } }));
  put(`${name}/check.js`, `console.log(${exit === 0 ? '"1 passing"' : '"1 failing"'}); process.exit(${exit});`);
};
const task = (key: string, name: string) => {
  const made = createDevTask(key, { goal: "check it", project: name, steps });
  approveDevTask(key, made.id);
  return made.id;
};

test("every step runs, is checked, and the result is noted in the project", async () => {
  project("good-app", 0);
  const id = task("good", "good-app");
  const after = await runDevTask("good", id);
  assert.equal(after?.state, "done", devTaskReport(after!));
  assert.match(readFileSync(path.join(root, "good-app/aethqorin-project.json"), "utf8"), /check it/);
  assert.match(devTaskReport(after!), /All steps are done\./);
});

test("a failing test stops the task there: not done, and nothing noted as done", async () => {
  project("bad-app", 1);
  const id = task("bad", "bad-app");
  const after = await runDevTask("bad", id);
  assert.deepEqual(after?.steps.map((step) => step.state), ["done", "failed", "waiting"]);
  assert.equal(after?.state, "ready");
  assert.equal(after?.steps[1].tries, 1, "not tried again by itself");
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, "bad-app/aethqorin-project.json"), "utf8")).done, [], "nothing is listed as done");
  assert.match(devTaskReport(after!), /Build and test it: FAILED\./);

  // Mended, then carried on: from the failed step, not from the start.
  project("bad-app", 0);
  reloadDevTasksFromDisk();
  const mended = await runDevTask("bad", id);
  assert.equal(mended?.state, "done", devTaskReport(mended!));
  assert.equal(mended?.steps[0].tries, 1);
});

test("nothing runs without the yes, or outside the workspace", async () => {
  project("waiting-app", 0);
  const made = createDevTask("yes", { goal: "check it", project: "waiting-app", steps });
  assert.equal(await runNextDevStep("yes", made.id), null);
  assert.equal(getDevTask("yes", made.id)?.steps[0].tries, 0);
  const id = task("outside", "..");
  const after = await runDevTask("outside", id);
  assert.match(after?.steps[0].result ?? "", /There is no folder called \.\./);
});

test("Stop pauses a task between steps, and running it again carries on from there", async () => {
  project("paused-app", 0);
  const id = task("paused", "paused-app");
  const stop = new AbortController();
  // Stop pressed while the first step runs: that step ends, and the next is not started.
  const halted = await runDevTask("paused", id, { cancel: stop.signal, onStep: () => stop.abort() });
  assert.deepEqual(halted?.steps.map((step) => step.state), ["done", "waiting", "waiting"]);
  assert.equal(halted?.state, "ready");
  reloadDevTasksFromDisk();
  const after = await runDevTask("paused", id);
  assert.equal(after?.state, "done", devTaskReport(after!));
  assert.equal(after?.steps[0].tries, 1, "what was done is not done again");
});

test("a project whose package is not installed is said so, and nothing is installed without a yes", async () => {
  put("bare-app/package.json", JSON.stringify({ name: "bare-app", dependencies: { "no-such-package-zz": "1.0.0" }, scripts: { test: "node check.js" } }));
  put("bare-app/check.js", 'require("no-such-package-zz");');
  const id = task("bare", "bare-app");
  const after = await runDevTask("bare", id);
  assert.match(after?.steps[1].result ?? "", /A package it needs, no-such-package-zz, is not installed\. I do not install packages without your yes\./);
  assert.notEqual(after?.state, "done");
  assert.equal(existsSync(path.join(root, "bare-app/node_modules")), false);
});
