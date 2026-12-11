import test from "node:test";
import assert from "node:assert/strict";
import { dayOfUpdate, gameLine, share, type GameCard } from "../src/lib/projects";

const game: GameCard = {
  folder: "games/moon-miner", game: "Moon Miner", engine: "godot", genre: "", pitch: "", phase: "design", stepsDone: 4, stepsTotal: 21,
  phases: [], next: null, decisions: [], updated: "2026-12-10T12:00:00.000Z"
};

test("a share is a whole percent, kept between 0 and 100, and never divides by nothing", () => {
  assert.equal(share(0, 21), 0);
  assert.equal(share(21, 21), 100);
  assert.equal(share(4, 21), 19);
  assert.equal(share(5, 0), 0);
  assert.equal(share(30, 21), 100);
  assert.equal(share(-2, 21), 0);
  assert.equal(share(Number.NaN, 21), 0);
});

test("the line for a game says the phase and the steps done, in words", () => {
  assert.equal(gameLine(game), "Moon Miner is in the design phase: 4 of 21 steps done.");
  assert.equal(gameLine({ ...game, stepsDone: 1, stepsTotal: 1 }), "Moon Miner is in the design phase: 1 of 1 step done.");
});

test("the day of an update is read from the stamp, or empty when there is none", () => {
  assert.equal(dayOfUpdate("2026-12-10T12:00:00.000Z"), "2026-12-10");
  assert.equal(dayOfUpdate(""), "");
  assert.equal(dayOfUpdate("yesterday"), "");
});
