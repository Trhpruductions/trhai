import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  approveDevTask, createDevTask, eraseDevTasks, finishDevStep, getDevTask, listDevTasks, maxDevTasks, maxStepTries,
  nextDevStep, openDevTask, reloadDevTasksFromDisk, startDevStep, stopDevTask
} from "../src/services/devTaskStore.js";
import { devTaskFeedFolder } from "../src/services/devTaskFeed.js";

const steps = [{ kind: "look" as const, title: "Look at the project" }, { kind: "build" as const, title: "Build it" }, { kind: "test" as const, title: "Run its tests" }];
const make = (key: string) => createDevTask(key, { goal: "check my game", project: "Fighter", steps });

test("nothing runs before the yes, and steps run in order, one at a time", () => {
  const task = make("order");
  assert.equal(task.state, "waiting-for-yes");
  assert.equal(startDevStep("order", task.id, 1), null);
  approveDevTask("order", task.id);
  assert.equal(startDevStep("order", task.id, 2), null, "not the next one");
  assert.ok(startDevStep("order", task.id, 1));
  assert.equal(startDevStep("order", task.id, 1), null, "already running");
  assert.equal(finishDevStep("order", task.id, 2, { ok: true, result: "" }), null, "a step that was not started cannot be finished");
  finishDevStep("order", task.id, 1, { ok: true, result: "An Unreal project" });
  assert.equal(nextDevStep(getDevTask("order", task.id)!)?.id, 2);
});

test("a task is done only when every step is", () => {
  const task = make("done");
  approveDevTask("done", task.id);
  for (const step of steps.keys()) {
    assert.equal(getDevTask("done", task.id)!.state, "ready");
    startDevStep("done", task.id, step + 1);
    finishDevStep("done", task.id, step + 1, { ok: true, result: "fine" });
  }
  assert.equal(getDevTask("done", task.id)!.state, "done");
  assert.equal(openDevTask("done"), null);
});

test("a step that keeps failing ends the task and is never called done", () => {
  const task = make("fail");
  approveDevTask("fail", task.id);
  for (let attempt = 1; attempt <= maxStepTries; attempt += 1) {
    assert.ok(startDevStep("fail", task.id, 1), `try ${attempt}`);
    finishDevStep("fail", task.id, 1, { ok: false, result: "the code did not compile" });
  }
  const after = getDevTask("fail", task.id)!;
  assert.equal(after.state, "failed");
  assert.equal(after.steps[0].state, "failed");
  assert.equal(startDevStep("fail", task.id, 1), null);
});

test("closing part-way: finished steps are kept, the one that was running is interrupted and can run again", () => {
  const task = make("restart");
  approveDevTask("restart", task.id);
  startDevStep("restart", task.id, 1);
  finishDevStep("restart", task.id, 1, { ok: true, result: "looked" });
  startDevStep("restart", task.id, 2);
  reloadDevTasksFromDisk();
  const again = openDevTask("restart")!;
  assert.deepEqual(again.steps.map((step) => step.state), ["done", "interrupted", "waiting"]);
  assert.equal(again.steps[0].result, "looked");
  assert.ok(startDevStep("restart", again.id, 2));
  assert.equal(getDevTask("restart", again.id)!.steps[1].tries, 2);
});

test("stopped stays stopped, one person's tasks are not another's, and erasing removes them", () => {
  const task = make("stop");
  approveDevTask("stop", task.id);
  startDevStep("stop", task.id, 1);
  stopDevTask("stop", task.id);
  finishDevStep("stop", task.id, 1, { ok: true, result: "finished anyway" });
  assert.equal(getDevTask("stop", task.id)!.state, "stopped");
  assert.equal(getDevTask("someone else", task.id), null);
  assert.equal(eraseDevTasks("stop"), 1);
  reloadDevTasksFromDisk();
  assert.deepEqual(listDevTasks("stop"), []);
});

test("the oldest finished tasks give way; an open one is kept", () => {
  const open = make("many");
  for (let i = 0; i < maxDevTasks + 5; i += 1) stopDevTask("many", make("many").id);
  assert.equal(listDevTasks("many").length, maxDevTasks);
  assert.ok(getDevTask("many", open.id));
});

// The work board reads a short copy from the workspace, which is there only once the board asks for it.
test("a copy of the tasks is kept for the work board, only when its folder is there, and erasure empties it", () => {
  const feed = path.join(devTaskFeedFolder(), "dev-tasks.json");
  make("unasked");
  assert.equal(existsSync(feed), false, "nothing is written for someone with no board");
  mkdirSync(devTaskFeedFolder(), { recursive: true });
  const task = make("watched");
  approveDevTask("watched", task.id);
  startDevStep("watched", task.id, 1);
  const during = JSON.parse(readFileSync(feed, "utf8")).tasks.find((shown: { goal: string; steps: { state: string }[] }) => shown.steps[0].state === "running");
  assert.equal(during.goal, "check my game", "a step is shown while it runs");
  finishDevStep("watched", task.id, 1, { ok: true, result: "one\ntwo\nthree\nfour\nfive", files: ["Fighter/a.cpp"] });
  const after = JSON.parse(readFileSync(feed, "utf8")).tasks[0].steps[0];
  assert.deepEqual([after.state, after.files, after.result], ["done", ["Fighter/a.cpp"], "one\ntwo\nthree\nfour"]);
  eraseDevTasks("watched");
  eraseDevTasks("unasked");
  assert.doesNotMatch(readFileSync(feed, "utf8"), /"project": "Fighter"[\s\S]*one\\ntwo/);
});
