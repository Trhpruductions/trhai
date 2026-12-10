import test from "node:test";
import assert from "node:assert/strict";
import { sceneWanted, type SceneInput } from "../src/lib/sceneRules.js";

// The scene must open for real work and stay out of the way of an ordinary chat answer.

const base: SceneInput = { enabled: true, minimizedTurn: null, turn: 3, state: "idle", steps: 0, speaking: false };

test("a turn with no tool never opens it, however long the model thinks", () => {
  assert.equal(sceneWanted({ ...base, state: "thinking" }), false);
  assert.equal(sceneWanted({ ...base, state: "success" }), false);
  assert.equal(sceneWanted({ ...base, state: "idle", speaking: true }), false);
});

test("it opens when a tool starts and stays through the rest of the turn", () => {
  assert.equal(sceneWanted({ ...base, state: "executing", steps: 1 }), true);
  assert.equal(sceneWanted({ ...base, state: "thinking", steps: 1 }), true, "between two tools");
  assert.equal(sceneWanted({ ...base, state: "success", steps: 2 }), true, "while the reply lands");
});

test("it stays while the reply is read aloud, then closes", () => {
  assert.equal(sceneWanted({ ...base, state: "idle", steps: 2, speaking: true }), true);
  assert.equal(sceneWanted({ ...base, state: "idle", steps: 2, speaking: false }), false);
});

test("an error closes it, so the failure is seen where it is shown", () => {
  assert.equal(sceneWanted({ ...base, state: "error", steps: 1 }), false);
});

test("minimizing holds it shut for that turn only", () => {
  assert.equal(sceneWanted({ ...base, state: "executing", steps: 1, minimizedTurn: 3 }), false);
  assert.equal(sceneWanted({ ...base, state: "executing", steps: 1, minimizedTurn: 2 }), true, "an earlier turn's minimize does not carry over");
});

test("turned off in the setting, it never opens", () => {
  assert.equal(sceneWanted({ ...base, enabled: false, state: "executing", steps: 1 }), false);
});
