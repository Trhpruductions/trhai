import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// A request that asks for several things in order is done as steps, each checked, and reported
// together (workPlan.ts). The owner's directive of 2026-11-27: understand the whole request, do each
// part, check each part, say what was done and what was not.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-plan-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_TASK_PERSIST = "off";
const { firstLine, planSteps, planReport, stepSucceeded } = await import("../src/services/workPlan.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { todoAccessFor } = await import("../src/services/todoTools.js");
const { listTasks, resetTasks } = await import("../src/services/taskListStore.js");
const { getResumableTask, resetTasks: resetWork } = await import("../src/services/taskStore.js");
const { notDoneReply } = await import("../src/services/requiredAction.js");

test.after(() => rmSync(workspace, { recursive: true, force: true }));

test("a half that only reports on the first stays with it", () => {
  for (const one of [
    "Run the tests in the catfight-game project and tell me how many passed.",
    "run the tests and then tell me if they worked",
    "build the project, then let me know what failed",
    "1. run the tests 2. show me the results"
  ]) assert.deepEqual(planSteps(one), [], one);
  assert.deepEqual(planSteps("list my files and tell me what time it is"), ["list my files", "tell me what time it is"]);
});

test("a request with several things in order is split into steps, and one thing is not", () => {
  assert.deepEqual(planSteps("list my files, then add buy milk to my to-do list, then what's on my to-do list?"),
    ["list my files", "add buy milk to my to-do list", "what's on my to-do list?"]);
  assert.deepEqual(planSteps("list my files and read notes.txt"), ["list my files", "read notes.txt"]);
  assert.deepEqual(planSteps("1. list my files 2. read notes.txt 3. what is 12 times 12?"), ["list my files", "read notes.txt", "what is 12 times 12?"]);
  assert.deepEqual(planSteps("look up the weather in Boston; after that, add an umbrella to my list"), ["look up the weather in Boston", "add an umbrella to my list"]);
  assert.deepEqual(planSteps("build me an app to track invoices; after that, run it"), ["build me an app to track invoices", "run it"], "said plainly, a step may lean on the last");
  // One thing, however long, and content that only looks like a list.
  assert.deepEqual(planSteps("add buy milk to my to-do list"), []);
  assert.deepEqual(planSteps("remind me to buy milk then call mum"), [], "the reminder's own words");
  assert.deepEqual(planSteps("remember that the server room code is 4471, then list everything you have saved"), [], "the composer does a trailing request after a remember");
  assert.deepEqual(planSteps("add bread and milk to my list"), [], "one item with an and in it");
  assert.deepEqual(planSteps("fetch https://example.com and save it to example.html"), [], "the save leans on the fetch: one thing");
  assert.deepEqual(planSteps("read https://example.com and save the text to notes.txt"), []);
  assert.deepEqual(planSteps("build me an app to track invoices and run it"), [], "run it leans on the build");
  assert.deepEqual(planSteps("what day is it, and what is 2 + 2"), [], "two questions in one breath go to the model whole");
  assert.deepEqual(planSteps("text Sam that I'm late, then I'll call"), [], "a message's words");
  assert.deepEqual(planSteps('write a file called a.txt containing "one, then two"'), [], "quoted words");
  assert.deepEqual(planSteps("what is the capital of Australia?"), []);
  assert.deepEqual(planSteps("the sky is blue and then it is dark"), [], "statements are not steps");
});

test("a list of things joined by 'and' is one request, however its later sentences read", () => {
  // The owner's question, cut at its list's last "and", came back as "Done 0 of 2 steps".
  const owners = "Explain the difference between artificial intelligence, machine learning, and large language models. Give me a clear explanation with examples.";
  assert.deepEqual(planSteps(owners), []);
  assert.deepEqual(planSteps("Explain AI, ML and LLMs"), [], "a list without the last comma");
  assert.deepEqual(planSteps("compare Python, Rust, and Go for a web server"), []);
  assert.deepEqual(planSteps("summarise docker and kubernetes. Keep it short."), [], "the half after the and opens with a noun");
  // Two things that each open as a request are still two steps.
  assert.deepEqual(planSteps("check my disk space and list my files"), ["check my disk space", "list my files"]);
  assert.deepEqual(planSteps("make a folder called demo and list my files"), ["make a folder called demo", "list my files"]);
});

test("a step counts as done only when it answered, and the report says each step's fate", () => {
  assert.equal(stepSucceeded({ strategy: "generated", assistantMessage: "Added to your tasks: buy milk" }), true);
  assert.equal(stepSucceeded({ strategy: "generated", assistantMessage: notDoneReply }), false);
  assert.equal(stepSucceeded({ strategy: "failed", assistantMessage: "I couldn't answer that just now." }), false);
  assert.equal(stepSucceeded({ strategy: "generated", assistantMessage: "Delete it?", pendingConfirmation: { tool: "forget", verb: "forget", target: "x" } }), false);
  const report = planReport(
    [{ step: "remember that my dog is Biscuit", done: true, said: "Saved." }, { step: "add buy milk to my to-do list", done: false, said: notDoneReply }],
    ["what's on my to-do list?"], false
  );
  assert.match(report, /^Done 1 of 3 steps\./);
  assert.match(report, /1\. remember that my dog is Biscuit — done\. Saved\./);
  assert.match(report, /2\. add buy milk to my to-do list — not done\./);
  assert.match(report, /3\. what's on my to-do list\? — not started\./);
  assert.match(report, /Stopped at step 2\. Say "continue" to carry on from step 3/);
  assert.match(planReport([{ step: "a", done: true, said: "" }, { step: "b", done: true, said: "" }], [], false), /^Done, all 2 steps\./);
});

async function withEngine(replies: ScriptedReply[], run: () => Promise<void>) {
  const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply: replies });
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
    await engine.close();
  }
}

test("the steps run one after another, each through the ordinary path, and the reply is the report", async () => {
  resetTasks();
  resetWork();
  const key = "plan-session-1";
  await withEngine([
    { message: { content: "", tool_calls: [{ function: { name: "add_task", arguments: { title: "buy milk" } } }] } },
    { message: { content: "Added." } },
    { message: { content: "", tool_calls: [{ function: { name: "list_tasks", arguments: {} } }] } },
    { message: { content: "You have one task: buy milk." } }
  ], async () => {
    const streamed: string[] = [];
    const result = await runAssistantOrchestrator({
      mode: "general", sessionId: key,
      userMessage: "what is 12 times 12?; after that, add buy milk to my to-do list; after that, what's on my to-do list?",
      todo: todoAccessFor(key),
      onToken: (text) => streamed.push(text)
    });
    assert.equal(result.strategy, "steps");
    assert.match(result.assistantMessage, /^Done, all 3 steps\./);
    assert.match(result.assistantMessage, /1\. what is 12 times 12\? — done\. .*144/);
    assert.match(result.assistantMessage, /2\. add buy milk to my to-do list — done\. .*buy milk/);
    assert.match(result.assistantMessage, /3\. what's on my to-do list\? — done/);
    assert.deepEqual(listTasks(key).map((task) => task.title), ["buy milk"], "the task really exists");
    assert.ok(streamed.some((line) => /^2\. add buy milk/.test(line)), "progress is streamed step by step");
    assert.equal(getResumableTask(key), null, "nothing left to resume");
  });
});

test("a step that did not happen stops the plan, the report says so, and what is left can be continued", async () => {
  resetTasks();
  resetWork();
  const key = "plan-session-2";
  await withEngine([
    { message: { content: "Task added: buy milk." } },
    { message: { content: "Task added: buy milk." } }
  ], async () => {
    const result = await runAssistantOrchestrator({
      mode: "general", sessionId: key,
      userMessage: "what is 12 times 12?; after that, add buy milk to my to-do list; after that, what's on my to-do list?",
      todo: todoAccessFor(key)
    });
    assert.equal(result.strategy, "steps");
    assert.match(result.assistantMessage, /^Done 1 of 3 steps\./);
    assert.match(result.assistantMessage, /1\. what is 12 times 12\? — done\. .*144/);
    assert.match(result.assistantMessage, /2\. add buy milk to my to-do list — not done\./);
    assert.match(result.assistantMessage, /3\. what's on my to-do list\? — not started\./);
    assert.match(result.assistantMessage, /Say "continue" to carry on from step 3/);
    assert.deepEqual(listTasks(key), [], "nothing was added, and nothing says it was");
    assert.equal(getResumableTask(key)?.request, "what's on my to-do list?");
  });
});

test("a step that answered with a file or code is reported by its words, not its fence marks", () => {
  // Seen live: "read notes.txt - done. notes.txt: ` Buy milk. Call the bank on Monday. `".
  assert.equal(firstLine("notes.txt:\n\n```\nBuy milk.\nCall the bank on Monday.\n```"), "notes.txt: Buy milk. Call the bank on Monday.");
  assert.equal(firstLine("Here:\n\n````ts\nconst a = \"```\";\n````"), "Here: const a = \"```\";", "a fence inside the code is the code's");
  assert.equal(firstLine("Use `npm test` to run them."), "Use `npm test` to run them.", "inline code stays");
});

test("a later half that leans on the first, further in, is not cut off as its own step", () => {
  for (const request of [
    "Inspect my Unreal level and list the actors in it.",
    "read notes.txt and tell me what it says",
    "open the project folder and count the files inside it"
  ]) assert.deepEqual(planSteps(request), [], request);
});

test("an answer too long for its line is given in full under the list", () => {
  const long = `Here they are: ${"an actor, ".repeat(40)}the last one.`;
  const report = planReport([{ step: "a", done: true, said: firstLine(long), full: long }, { step: "b", done: true, said: "short" }], [], false);
  assert.match(report, /^Done, all 2 steps\./);
  assert.ok(report.includes(`Step 1 in full:\n${long}`), report);
  assert.doesNotMatch(report, /Step 2 in full/);
});

test("two things to ask about are one request, not two jobs", () => {
  for (const request of [
    "Make an invoice. Ask me who it is for and what for.",
    "Help me make a game. Ask me what it is and which engine I want to use.",
    "Log an expense in my books. Ask me what it was and how much.",
    "tell me what changed and why"
  ]) assert.deepEqual(planSteps(request), [], request);
  assert.equal(planSteps("list my files and tell me what time it is").length, 2, "two jobs are still two steps");
});
