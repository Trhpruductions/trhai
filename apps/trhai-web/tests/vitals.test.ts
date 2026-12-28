import test from "node:test";
import assert from "node:assert/strict";
import { levelWord, loadLevel, temperatureLevel } from "../src/lib/vitals.js";

test("a reading that could not be taken has no level, and zero is a real reading", () => {
  for (const missing of [null, undefined, Number.NaN]) {
    assert.equal(loadLevel(missing), null);
    assert.equal(temperatureLevel(missing), null);
  }
  assert.equal(loadLevel(0), "normal");
});

test("high and very high are told apart, in words as well", () => {
  assert.deepEqual([loadLevel(0.84), loadLevel(0.85), loadLevel(0.95)], ["normal", "high", "critical"]);
  assert.deepEqual([temperatureLevel(79), temperatureLevel(80), temperatureLevel(87)], ["normal", "high", "critical"]);
  assert.deepEqual([levelWord("normal"), levelWord("high"), levelWord("critical"), levelWord(null)], ["", "High", "Very high", ""]);
});
