import test from "node:test";
import assert from "node:assert/strict";
import { devTaskAsk, devTaskState, type ShownDevTask } from "../src/lib/devTasks.js";

const task = (over: Partial<ShownDevTask>): ShownDevTask => ({
  id: "1", goal: "add a score", project: "snake-game", state: "ready", updatedAt: "2027-01-02T00:00:00.000Z",
  steps: [{ id: 1, title: "Add a score", state: "waiting" }], ...over
});

test("a development task says where it stands and what can be said about it", () => {
  assert.deepEqual(devTaskState(task({ state: "waiting-for-yes" })), { words: "Waiting for your yes", tone: "warn" });
  assert.equal(devTaskAsk(task({ state: "waiting-for-yes" }))?.say, "yes");
  // Ready is not running: after a restart a step is left interrupted, and nothing is at work.
  assert.equal(devTaskState(task({})).words, "Not finished");
  assert.equal(devTaskAsk(task({}))?.say, "continue");
  const working = task({ steps: [{ id: 1, title: "Add a score", state: "running" }] });
  assert.equal(devTaskState(working).words, "Working");
  assert.equal(devTaskAsk(working), null);
  const done = task({ state: "done", steps: [{ id: 1, title: "Add a score", state: "done", files: ["snake-game/public/index.html"] }] });
  assert.equal(devTaskAsk(done)?.say, "undo the task");
  assert.equal(devTaskAsk({ ...done, undone: true }), null);
  assert.equal(devTaskState({ ...done, undone: true }).words, "Undone");
  // Nothing was changed, so there is nothing to take back.
  assert.equal(devTaskAsk(task({ state: "done" })), null);
});
