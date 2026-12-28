import test from "node:test";
import assert from "node:assert/strict";
import { followingEnd, toolLabel, workingWords } from "../src/lib/chatSteps.js";

test("a step is named in words, and a failed one says so", () => {
  assert.equal(toolLabel("read_file", true), "Reading a file");
  assert.equal(toolLabel("read_file", false), "Reading a file - did not succeed");
});

test("while working it says the running tool, the stage, or only that it is working", () => {
  assert.equal(workingWords({ state: "executing", tool: "web_search" }), "Searching the web");
  assert.equal(workingWords({ state: "executing", tool: "make_video", stage: "frame 3 of 9" }), "Making a video - frame 3 of 9");
  assert.equal(workingWords({ state: "thinking" }), "Thinking");
  assert.equal(workingWords({ state: "idle" }), "Working");
});

test("near the end counts as following; further up does not", () => {
  assert.equal(followingEnd({ scrollHeight: 2000, scrollTop: 1200, clientHeight: 700 }), true);
  assert.equal(followingEnd({ scrollHeight: 2000, scrollTop: 300, clientHeight: 700 }), false);
});
