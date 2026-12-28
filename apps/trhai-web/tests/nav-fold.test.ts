import test from "node:test";
import assert from "node:assert/strict";
import { arrowTarget, itemFolded, toggleFolded } from "../src/lib/navFold.js";

test("folding toggles, and the current page or a badge stays in view", () => {
  assert.deepEqual(toggleFolded([], "Work"), ["Work"]);
  assert.deepEqual(toggleFolded(["Work"], "Work"), []);
  assert.deepEqual([itemFolded(true, false, false), itemFolded(true, true, false), itemFolded(true, false, true), itemFolded(false, false, false)], [true, false, false, false]);
});

test("the arrow keys move through the list and wrap, and other keys are left alone", () => {
  assert.deepEqual([arrowTarget("ArrowDown", 0, 3), arrowTarget("ArrowDown", 2, 3), arrowTarget("ArrowUp", 0, 3)], [1, 0, 2]);
  assert.deepEqual([arrowTarget("Home", 2, 3), arrowTarget("End", 0, 3), arrowTarget("ArrowDown", -1, 3)], [0, 2, 0]);
  assert.deepEqual([arrowTarget("Enter", 1, 3), arrowTarget("ArrowDown", 0, 0)], [null, null]);
});
