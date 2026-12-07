import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// A step of a plan is called done only when the file it says it wrote is really on disk
// (stepWorld.ts). Until 2026-12-06 the step's own reply was the only evidence (TASKS P2-2: "per-step
// verification beyond the reply, e.g. a file exists").

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-step-world-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_TASK_PERSIST = "off";
const { missingAfterStep, missingFilesNote, noteStepFile, watchingStep } = await import("../src/services/stepWorld.js");
const { runTool } = await import("../src/services/agentTools.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { getResumableTask, resetTasks: resetWork } = await import("../src/services/taskStore.js");

test.after(() => rmSync(workspace, { recursive: true, force: true }));

const toolContext = { memories: [], knowledge: [], documents: [], now: () => new Date("2026-12-06T12:00:00Z") };

test("a file a tool reported is looked for: there, gone, or empty", () => {
  writeFileSync(path.join(workspace, "there.txt"), "hello");
  writeFileSync(path.join(workspace, "empty.txt"), "");
  mkdirSync(path.join(workspace, "a-folder"));
  const outside = path.join(mkdtempSync(path.join(tmpdir(), "trhai-step-outside-")), "elsewhere.txt");

  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "there.txt" }]), []);
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "gone.txt" }]), ["gone.txt"]);
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "empty.txt" }]), [], "an empty file can be what was asked for");
  assert.deepEqual(missingAfterStep([{ tool: "edit_file", path: "empty.txt" }]), []);
  assert.deepEqual(missingAfterStep([{ tool: "make_document", path: "empty.txt" }]), ["empty.txt"], "a maker never makes an empty file");
  assert.deepEqual(missingAfterStep([{ tool: "make_picture", path: "a-folder" }]), ["a-folder"], "a folder is not the file");
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: outside }]), [outside], "an absolute path is looked for where it is");
  writeFileSync(outside, "x");
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: outside }]), []);
  rmSync(path.dirname(outside), { recursive: true, force: true });

  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "gone.txt" }, { tool: "make_document", path: "gone.txt" }]), ["gone.txt"], "named once");
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "../somewhere/else.txt" }]), [], "a path that cannot be placed is not judged");
  assert.deepEqual(missingAfterStep([{ tool: "write_file", path: "gone.txt" }], [{ name: "write_file" }, { name: "run_command" }]), [],
    "a command in the same step may have moved it on purpose");
});

test("the note says which file, and how many", () => {
  assert.equal(missingFilesNote(["a.txt"]), "It reported writing a.txt, but that file is not there (or is empty).");
  assert.match(missingFilesNote(["a.txt", "b.txt"]), /^It reported writing a\.txt, b\.txt, but those files are not there/);
  assert.match(missingFilesNote(["a", "b", "c", "d", "e"]), /a, b, c and 2 more/);
});

test("files are kept only while a step is watched, and each step sees its own", async () => {
  noteStepFile("write_file", "outside-any-step.txt");
  const [first, second] = await Promise.all([
    watchingStep(async () => {
      const written = await runTool({ name: "write_file", arguments: { path: "one.txt", content: "one" } }, toolContext);
      assert.equal(written.ok, true);
      return "first";
    }),
    watchingStep(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      const written = await runTool({ name: "write_file", arguments: { path: "two.txt", content: "two" } }, toolContext);
      assert.equal(written.ok, true);
      const refused = await runTool({ name: "write_file", arguments: { path: "", content: "x" } }, toolContext);
      assert.equal(refused.ok, false);
      return "second";
    })
  ]);
  assert.equal(first.result, "first");
  assert.deepEqual(first.files, [{ tool: "write_file", path: "one.txt" }]);
  assert.deepEqual(second.files, [{ tool: "write_file", path: "two.txt" }], "a refused call names no file");
  assert.deepEqual(missingAfterStep(first.files), []);
  assert.equal(readFileSync(path.join(workspace, "one.txt"), "utf8"), "one");
});

async function withEngine(reply: ScriptedReply[] | ((body: unknown, index: number) => ScriptedReply), run: () => Promise<void>) {
  const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
}

const twoSteps = "write a file called plan-note.txt containing hello; after that, what is 12 times 12?";

test("a step whose file is on disk is done, and the plan goes on", async () => {
  resetWork();
  await withEngine([
    { message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: "plan-note.txt", content: "hello" } } }] } },
    { message: { content: "Written to plan-note.txt." } }
  ], async () => {
    const result = await runAssistantOrchestrator({ mode: "general", sessionId: "step-world-1", userMessage: twoSteps });
    assert.equal(result.strategy, "steps");
    assert.match(result.assistantMessage, /^Done, all 2 steps\./);
    assert.equal(readFileSync(path.join(workspace, "plan-note.txt"), "utf8").trim(), "hello");
  });
});

test("a step that says it wrote a file that is not there is not done, and the plan stops", async () => {
  resetWork();
  rmSync(path.join(workspace, "plan-note.txt"), { force: true });
  let asked = 0;
  await withEngine((_body, _index) => {
    asked += 1;
    // The first time the model is asked, it writes the file. By the time it is asked for its words the
    // file has gone - what an antivirus quarantine, a full disk or a fault in a tool looks like from here.
    if (asked === 1) return { message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: "plan-note.txt", content: "hello" } } }] } };
    rmSync(path.join(workspace, "plan-note.txt"), { force: true });
    return { message: { content: "Written to plan-note.txt." } };
  }, async () => {
    const key = "step-world-2";
    const result = await runAssistantOrchestrator({ mode: "general", sessionId: key, userMessage: twoSteps });
    assert.equal(result.strategy, "steps");
    assert.equal(existsSync(path.join(workspace, "plan-note.txt")), false);
    assert.match(result.assistantMessage, /^Done 0 of 2 steps\./);
    assert.match(result.assistantMessage, /1\. write a file called plan-note\.txt containing hello — not done\. It reported writing plan-note\.txt, but that file is not there/);
    assert.match(result.assistantMessage, /2\. what is 12 times 12\? — not started\./);
    assert.equal(getResumableTask(key)?.request, "what is 12 times 12?", "what is left can be continued");
    assert.ok((result.toolsUsed ?? []).some((tool) => tool.name === "write_file" && tool.ok), "the tool did report success");
  });
});
