import test from "node:test";
import assert from "node:assert/strict";
import { rankMatch, score, searchNote } from "../src/lib/palette.js";

test("the start beats a word, a word beats the middle, and the words in any order still match", () => {
  assert.deepEqual([score("Voice settings", "voice"), score("Voice settings", "set"), score("Voice settings", "oice"), score("Voice settings", "settings voice")], [4, 3, 2, 1]);
  assert.equal(score("Voice settings", "settings memory"), 0);
  assert.equal(score("anything", ""), 1);
});

test("a title counts for more than the line under it, and the words may be split between them", () => {
  assert.ok(rankMatch("Voice", "", "voice") > rankMatch("Settings", "voice", "voice"));
  assert.equal(rankMatch("Moon Miner", "Unreal game", "moon unreal"), 1);
  assert.equal(rankMatch("Moon Miner", "Unreal game", "moon godot"), 0);
});

test("it says when it is still looking or could not look", () => {
  assert.equal(searchNote(true, true, 2), "Reading what is saved…");
  assert.equal(searchNote(false, true, 2), "Searching files and conversations…");
  assert.equal(searchNote(false, false, 1), "1 list could not be read, so results may be missing.");
  assert.equal(searchNote(false, false, 0), "");
});
