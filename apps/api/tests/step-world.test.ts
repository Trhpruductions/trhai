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
process.env.ASSIST_SCHEDULE_PERSIST = "off";
const { goneAfterStep, goneItemsNote, missingAfterStep, missingFilesNote, noteStepFile, watchingStep } = await import("../src/services/stepWorld.js");
const { listSchedules, resetSchedules } = await import("../src/services/scheduleStore.js");
type TaskItem = import("../src/services/taskListStore.js").TaskItem;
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

// The same for what a step adds to a list (TASKS P2-2, "a reminder is in the list"): a task, a
// calendar event or a schedule the step's tool said it added is looked for in its list.

test("an item a tool reported adding is looked for in its list", () => {
  const items = [
    { kind: "task" as const, id: "t1", name: "buy milk" },
    { kind: "event" as const, id: "e1", name: "Dentist" },
    { kind: "schedule" as const, id: "s1", name: "Water the plants" }
  ];
  const lists = { task: () => [{ id: "t1" }], event: () => [{ id: "e1" }], schedule: () => [{ id: "s1" }] };
  assert.deepEqual(goneAfterStep(items, [], lists), []);
  assert.deepEqual(goneAfterStep(items, [], { ...lists, task: () => [] }).map((item) => item.id), ["t1"]);
  assert.deepEqual(goneAfterStep(items, [], { task: () => [], event: () => [], schedule: () => [] }).map((item) => item.id), ["t1", "e1", "s1"]);
  // A step that took something away on purpose is not judged for that kind, only that kind.
  assert.deepEqual(goneAfterStep(items, [{ name: "remove_task" }], { task: () => [], event: () => [], schedule: () => [{ id: "s1" }] }).map((item) => item.id), ["e1"]);
  assert.deepEqual(goneAfterStep(items, [{ name: "complete_task" }, { name: "remove_event" }], { task: () => [], event: () => [], schedule: () => [{ id: "s1" }] }), []);
  // A list that cannot be read here, or fails to, says nothing either way.
  assert.deepEqual(goneAfterStep(items, [], {}), []);
  assert.deepEqual(goneAfterStep(items, [], { task: () => { throw new Error("locked"); } }), []);
});

test("the note says what was added and which list it is missing from", () => {
  assert.equal(goneItemsNote([{ kind: "task", id: "t1", name: "buy milk" }]), `It reported adding "buy milk", but it is not in your tasks now.`);
  assert.equal(goneItemsNote([{ kind: "event", id: "e1", name: "Dentist" }, { kind: "schedule", id: "s1", name: "Water" }]),
    `It reported adding "Dentist", "Water", but they are not in your calendar or your schedules now.`);
  assert.match(goneItemsNote(["a", "b", "c", "d"].map((id) => ({ kind: "task" as const, id, name: id }))), /"a", "b", "c" and 1 more, but they are not in your tasks now\.$/);
});

function memoryTodo(): { access: import("../src/services/todoTools.js").TodoAccess; tasks: TaskItem[] } {
  const tasks: TaskItem[] = [];
  return {
    tasks,
    access: {
      list: () => [...tasks],
      add: (title) => { const task = { id: `t${tasks.length + 1}`, title, done: false, createdAt: "2026-12-09T00:00:00.000Z" }; tasks.push(task); return task; },
      setDone: () => null,
      remove: () => false
    }
  };
}

test("the task, event and schedule tools say what they added, and a watched step keeps it", async () => {
  resetSchedules();
  const todo = memoryTodo();
  const events: Array<{ id: string; title: string; startsAt: string; allDay: boolean }> = [];
  const calendar = {
    list: () => [...events] as never[],
    add: (input: { title: string; startsAt: string; allDay?: boolean }) => { const event = { id: `e${events.length + 1}`, title: input.title, startsAt: input.startsAt, allDay: input.allDay ?? false }; events.push(event); return event as never; },
    remove: () => false
  };
  const context = { ...toolContext, todo: todo.access, calendar };
  const { items } = await watchingStep(async () => {
    assert.equal((await runTool({ name: "add_task", arguments: { title: "buy milk" } }, context)).ok, true);
    assert.equal((await runTool({ name: "add_task", arguments: { title: "buy milk" } }, context)).ok, true, "already there is a success");
    assert.equal((await runTool({ name: "add_event", arguments: { title: "Dentist", at: "2026-12-20 10:00" } }, context)).ok, true);
    const scheduled = await runTool({ name: "add_schedule", arguments: { name: "Water the plants", reminder: "Water the plants", daily_at: "09:00" } }, context);
    assert.equal(scheduled.ok, true, scheduled.content);
  });
  assert.deepEqual(items.map((item) => [item.kind, item.name]), [["task", "buy milk"], ["event", "Dentist"], ["schedule", "Water the plants"]],
    "each once; the second add_task added nothing, so it names nothing");
  assert.deepEqual(goneAfterStep(items, [], { task: todo.access.list, event: calendar.list, schedule: () => listSchedules() }), []);
  todo.tasks.length = 0;
  assert.deepEqual(goneAfterStep(items, [], { task: todo.access.list, event: calendar.list, schedule: () => listSchedules() }).map((item) => item.name), ["buy milk"]);
  resetSchedules();
});

const taskThenSum = "add buy milk to my tasks; after that, what is 12 times 12?";

test("a plan step whose task is on the list is done, and one whose task is not there is not", async () => {
  resetWork();
  const kept = memoryTodo();
  await withEngine([
    { message: { content: "", tool_calls: [{ function: { name: "add_task", arguments: { title: "buy milk" } } }] } },
    { message: { content: "Added buy milk to your tasks." } },
    { message: { content: "12 times 12 is 144." } }
  ], async () => {
    const result = await runAssistantOrchestrator({ mode: "general", sessionId: "step-items-1", userMessage: taskThenSum, todo: kept.access });
    assert.equal(result.strategy, "steps");
    assert.match(result.assistantMessage, /^Done, all 2 steps\./);
    assert.deepEqual(kept.tasks.map((task) => task.title), ["buy milk"]);
  });

  resetWork();
  // The list takes the task and then loses it: what a store that failed to keep it looks like from here.
  const losing = memoryTodo();
  const access = { ...losing.access, list: () => [] as TaskItem[] };
  await withEngine([
    { message: { content: "", tool_calls: [{ function: { name: "add_task", arguments: { title: "buy milk" } } }] } },
    { message: { content: "Added buy milk to your tasks." } }
  ], async () => {
    const key = "step-items-2";
    const result = await runAssistantOrchestrator({ mode: "general", sessionId: key, userMessage: taskThenSum, todo: access });
    assert.equal(result.strategy, "steps");
    assert.match(result.assistantMessage, /^Done 0 of 2 steps\./);
    assert.match(result.assistantMessage, /1\. add buy milk to my tasks — not done\. It reported adding "buy milk", but it is not in your tasks now\./);
    assert.match(result.assistantMessage, /2\. what is 12 times 12\? — not started\./);
    assert.equal(getResumableTask(key)?.request, "what is 12 times 12?");
  });
});
