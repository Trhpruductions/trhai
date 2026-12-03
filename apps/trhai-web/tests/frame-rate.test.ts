import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { backgroundFps, frameIntervalFor, framesWorth } from "../src/lib/frameRate.js";

// The core and the particles are drawn on the same graphics card a game or OBS is using. Behind
// another program they drop to a few frames a second; in front, they are at full rate again.

test("full rate in front, a few frames a second behind another program", () => {
  assert.equal(frameIntervalFor(30, true), 1000 / 30);
  assert.equal(frameIntervalFor(30, false), 1000 / backgroundFps);
  assert.ok(backgroundFps <= 10, "a handful of frames, not a slightly slower animation");
  assert.equal(frameIntervalFor(5, false), 1000 / 5, "never faster than asked for");
});

test("a slower rate moves the same distance, and a stall does not jump", () => {
  assert.equal(framesWorth(1000 / 60), 1);
  assert.equal(framesWorth(1000 / backgroundFps), 60 / backgroundFps, "a background frame is worth all the frames it skipped");
  assert.equal(framesWorth(5000), 60 / backgroundFps, "capped: a window that stalled resumes, it does not leap");
  assert.equal(framesWorth(-5), 0);
});

test("both animations use it", () => {
  for (const file of ["CoreGL.tsx", "ParticleField.tsx"]) {
    const source = readFileSync(path.resolve(import.meta.dirname, "..", "src", "components", file), "utf8");
    assert.match(source, /frameIntervalFor\(targetFps, windowInFront\(\)\)/, `${file} slows down behind another program`);
    assert.match(source, /framesWorth\(nowMs - lastDrawAt\)/, `${file} keeps its speed at the slower rate`);
  }
});
