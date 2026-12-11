import test from "node:test";
import assert from "node:assert/strict";
import { CaptureBuffer } from "../src/lib/captureBuffer.js";

// The audio the microphone has heard, held so a sentence can be cut out of it. Samples carry their own absolute
// position as their value, so a slice can be checked for being exactly the right stretch of sound.

const size = 100;
let next = 0;
const chunk = (): Float32Array => Float32Array.from({ length: size }, () => next++);
const fresh = (cap = 6000, preRoll = 250) => { next = 0; return new CaptureBuffer(cap, preRoll); };
const values = (samples: Float32Array) => [samples[0], samples[samples.length - 1], samples.length];

test("everything is kept in order until the cap, and then no more is added", () => {
  const buffer = fresh(350);
  for (let index = 0; index < 6; index += 1) buffer.push(chunk(), false);
  // 100 + 100 + 100 + 100 reaches the 350 cap after the fourth chunk; the rest are ignored.
  assert.equal(buffer.length, 400);
  assert.deepEqual(values(buffer.all()), [0, 399, 400]);
  assert.equal(buffer.end, 400);
});

test("rolling, with no sentence open, holds only the pre-roll however long it listens", () => {
  const buffer = fresh();
  for (let index = 0; index < 2000; index += 1) buffer.push(chunk(), true);
  assert.equal(buffer.end, 2000 * size);
  assert.equal(buffer.length <= 250 + size, true, `held ${buffer.length}`);
  // What is held is the most recent audio.
  const held = buffer.all();
  assert.equal(held[held.length - 1], 2000 * size - 1);
});

test("a sentence that began before the detector was sure is still there, from the first syllable", () => {
  const buffer = fresh();
  for (let index = 0; index < 50; index += 1) buffer.push(chunk(), true);
  // The detector decides at sample 5000 that speech began 200 samples ago.
  const began = buffer.end - 200;
  for (let index = 0; index < 20; index += 1) buffer.push(chunk(), true, began);
  const sentence = buffer.from(began);
  assert.deepEqual(values(sentence), [began, buffer.end - 1, 200 + 20 * size]);
});

test("a long sentence is kept whole while it is open, then the old audio is let go once it is sent", () => {
  const buffer = fresh(100_000);
  const began = 0;
  for (let index = 0; index < 400; index += 1) buffer.push(chunk(), true, began);
  assert.equal(buffer.length, 400 * size);
  const sent = buffer.end;
  buffer.dropBefore(sent);
  assert.equal(buffer.length, 0);
  // The next sentence starts counting from where the last ended, not from zero.
  const second = buffer.end;
  for (let index = 0; index < 5; index += 1) buffer.push(chunk(), true, second);
  assert.deepEqual(values(buffer.from(second)), [second, second + 5 * size - 1, 5 * size]);
});

test("dropping part of a chunk keeps the right samples and the right positions", () => {
  const buffer = fresh();
  for (let index = 0; index < 3; index += 1) buffer.push(chunk(), false);
  buffer.dropBefore(150);
  assert.deepEqual(values(buffer.all()), [150, 299, 150]);
  assert.deepEqual(values(buffer.from(200)), [200, 299, 100]);
  assert.equal(buffer.end, 300);
});

test("a position that has been let go gives what is still held, and one past the end gives nothing", () => {
  const buffer = fresh();
  for (let index = 0; index < 100; index += 1) buffer.push(chunk(), true);
  const held = buffer.length;
  assert.equal(buffer.from(0).length, held);
  assert.equal(buffer.from(buffer.end + 500).length, 0);
});

test("a sentence longer than the cap loses its oldest audio rather than growing without end", () => {
  const buffer = fresh(1000);
  for (let index = 0; index < 100; index += 1) buffer.push(chunk(), true, 0);
  assert.equal(buffer.length <= 1000, true, `held ${buffer.length}`);
  assert.equal(buffer.end, 100 * size);
});

test("reset starts counting from zero again", () => {
  const buffer = fresh();
  for (let index = 0; index < 5; index += 1) buffer.push(chunk(), false);
  buffer.reset();
  assert.equal(buffer.length, 0);
  assert.equal(buffer.end, 0);
  assert.equal(buffer.all().length, 0);
});
