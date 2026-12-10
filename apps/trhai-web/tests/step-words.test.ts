import test from "node:test";
import assert from "node:assert/strict";
import { finished, spokenStart, stepSentence, withTool, type StepLine } from "../src/lib/stepWords.js";

// The screen and the voice say what is really running. These cases are about not claiming more than
// that: a step is added when a tool starts, finished when the next starts or the turn ends, and the
// spoken line never says the work is done.

test("a known tool has a plain sentence, an unknown one has its own name spaced out", () => {
  assert.equal(stepSentence("web_search"), "Searching the web");
  assert.equal(stepSentence("add_task"), "Adding a task");
  assert.equal(stepSentence("some_new_tool"), "Some new tool");
  assert.equal(stepSentence(""), "Working");
});

test("each new tool finishes the one before it and runs itself", () => {
  let steps: StepLine[] = [];
  steps = withTool(steps, "web_search", 1);
  assert.deepEqual(steps, [{ id: 1, label: "Searching the web", state: "running" }]);
  steps = withTool(steps, "fetch_url", 2);
  assert.deepEqual(steps.map((step) => [step.label, step.state]), [["Searching the web", "done"], ["Reading a web page", "running"]]);
});

test("the same tool reported again is still one step", () => {
  const once = withTool([], "web_search", 1);
  assert.equal(withTool(once, "web_search", 2), once);
});

test("when the turn ends every step is done, and a turn with no tools has none", () => {
  const ended = finished(withTool(withTool([], "read_file", 1), "write_file", 2));
  assert.ok(ended.every((step) => step.state === "done"));
  assert.equal(ended.length, 2);
  assert.deepEqual(finished([]), []);
  const already = finished(ended);
  assert.equal(already, ended, "nothing running, nothing rebuilt");
});

test("a fast tool is not announced; others get a short line that rotates and never claims to be finished", () => {
  for (const quick of ["calculate", "current_datetime", "list_tasks"]) assert.equal(spokenStart(quick, 0), null, quick);
  const tools = ["web_search", "fetch_url", "write_file", "build_app", "read_file", "git_diff", "run_tests", "add_task", "send_email"];
  for (const tool of tools) {
    const seen = new Set<string>();
    for (let turn = 0; turn < 6; turn += 1) {
      const line = spokenStart(tool, turn);
      assert.ok(line && line.length > 0 && line.length < 60, `${tool}: a short line`);
      assert.doesNotMatch(line ?? "", /\b(?:done|finished|complete|completed|ready|here you go)\b/i, `${tool}: only says it is starting`);
      seen.add(line ?? "");
    }
    assert.ok(seen.size >= 2, `${tool}: the wording changes between turns`);
  }
  assert.match(spokenStart("web_search", 0) ?? "", /web/i, "a web request says so");
});
