import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { devRequest } from "../src/services/devRequest.js";
import { listDevTasks, reloadDevTasksFromDisk } from "../src/services/devTaskStore.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

// A project whose test passes only once greet.js says goodbye too.
const project = (name: string) => {
  put(`${name}/package.json`, JSON.stringify({ name, scripts: { test: "node check.js" } }));
  put(`${name}/greet.js`, "export const hello = () => 'hello';\n");
  put(`${name}/check.js`, `console.log("1 passing");`);
};

const writeCall = (file: string, content: string) => ({ message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: file, content } } }] } });
const says = (content: string) => ({ message: { content } });
// Without machine access a project's build and tests need a yes.
disarmCommands();

test("which messages ask for work on a project that is here", () => {
  const folders = { all: ["CatfightUE", "catfight-game", "catfight-game-backup", "calculator", "todo-list-app"], unreal: ["CatfightUE"] };
  assert.deepEqual(devRequest("Build a pause menu for CATFIGHT.", folders), { verb: "implement", feature: "a pause menu", candidates: ["CatfightUE", "catfight-game"] });
  assert.deepEqual(devRequest("Start building a pause menu for CatfightUE", folders)?.candidates, ["CatfightUE"]);
  assert.deepEqual(devRequest("can you add a countdown to my game?", folders)?.candidates, ["CatfightUE"]);
  assert.deepEqual(devRequest("add a line under the list in todo-list-app that says how many todos are left", folders), { verb: "implement", feature: "a line under the list that says how many todos are left", candidates: ["todo-list-app"] });
  assert.equal(devRequest("add milk to my list and say which todos are left", folders), null);
  assert.deepEqual(devRequest("In calculator, fix the divide by zero crash", folders), { verb: "fix", feature: "the divide by zero crash", candidates: ["calculator"] });
  for (const other of [
    "add milk to my todo list", "start building my game from scratch", "build CatfightUE", "open my game",
    "add a note to calculator", "add a clear button to index.html in calculator", "build me a calculator",
    "add a reminder to stretch for 3pm", "make a zip of calculator", "make a website for my bakery"
  ]) assert.equal(devRequest(other, folders), null, other);
});

test("a request makes a saved task, waits for yes, writes the code, checks it and notes it", async () => {
  project("greeter-app");
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => (request.messages?.some((message) => message.role === "tool")
      ? says("Added goodbye.")
      : writeCall("greeter-app/greet.js", "export const hello = () => 'hello';\nexport const goodbye = () => 'goodbye';\n"))
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  const ask = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "dev-yes", userMessage });
  try {
    const asked = await ask("add a goodbye greeting to greeter-app");
    assert.equal(asked.strategy, "confirm", asked.assistantMessage);
    assert.equal(asked.pendingConfirmation?.tool, "dev_task");
    assert.match(asked.assistantMessage, /Nothing is changed yet[\s\S]*Build and test the change/);
    assert.doesNotMatch(read("greeter-app/greet.js"), /goodbye/);
    reloadDevTasksFromDisk();
    assert.equal(listDevTasks("dev-yes")[0].state, "waiting-for-yes", "saved before anything runs");

    const done = await ask("yes");
    assert.equal(done.strategy, "dev-task", done.assistantMessage);
    assert.match(read("greeter-app/greet.js"), /goodbye/);
    assert.match(done.assistantMessage, /Changed: greeter-app\/greet\.js[\s\S]*All tests passed[\s\S]*All steps are done\./);
    assert.match(done.assistantMessage, /does not show that it looks or behaves as you meant/);
    reloadDevTasksFromDisk();
    const task = listDevTasks("dev-yes")[0];
    assert.equal(task.state, "done");
    assert.deepEqual(task.steps.find((step) => step.kind === "change")?.files, ["greeter-app/greet.js"]);
    assert.match(read("greeter-app/aethqorin-project.json"), /goodbye greeting/);

    const after = await ask("did you finish?");
    assert.match(after.assistantMessage, /All steps are done\./);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("a reply that only talks is not a change: the step fails, nothing is noted, and continue tries it again", async () => {
  project("talker-app");
  let write = false;
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      if (!write) return says("I have added it. It works well.");
      return request.messages?.some((message) => message.role === "tool") ? says("Done.") : writeCall("talker-app/wave.js", "export const wave = () => 'wave';\n");
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  const ask = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "dev-talk", userMessage });
  try {
    await ask("add a wave greeting to talker-app");
    const first = await ask("yes");
    assert.equal(first.strategy, "failed", first.assistantMessage);
    assert.match(first.assistantMessage, /No file in talker-app was changed/);
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, "talker-app/aethqorin-project.json"), "utf8")).done, [], "nothing is listed as done");
    assert.match((await ask("what remains?")).assistantMessage, /FAILED/);

    write = true;
    const second = await ask("continue");
    assert.equal(second.strategy, "dev-task", second.assistantMessage);
    assert.equal(listDevTasks("dev-talk")[0].state, "done");
    assert.equal(listDevTasks("dev-talk")[0].steps.find((step) => step.kind === "change")?.tries, 2);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("no, and cancel, leave the project alone; which project is asked when two share a name", async () => {
  put("twin-game/package.json", JSON.stringify({ name: "twin-game", scripts: { test: "node -e 0" } }));
  put("twin-app/package.json", JSON.stringify({ name: "twin-app", scripts: { test: "node -e 0" } }));
  const ask = (userMessage: string, sessionId = "dev-no") => runAssistantOrchestrator({ mode: "general", sessionId, userMessage });

  const which = await ask("add a score counter to twin");
  assert.match(which.assistantMessage, /^Which project do you mean: twin-app or twin-game\?/);
  assert.equal(listDevTasks("dev-no").length, 0);
  assert.equal((await ask("twin-game")).pendingConfirmation?.tool, "dev_task");
  assert.match((await ask("no")).assistantMessage, /Not started/);
  assert.equal(listDevTasks("dev-no")[0].state, "stopped");

  await ask("add a timer to twin-app");
  assert.match((await ask("cancel the task")).assistantMessage, /^Cancelled: implement a timer \(twin-app\)/);
  assert.equal(listDevTasks("dev-no").at(-1)!.state, "stopped");

  const timed = await runAssistantOrchestrator({ mode: "general", sessionId: "dev-timer", userMessage: "add a timer to twin-app", unattended: true });
  assert.notEqual(timed.pendingConfirmation?.tool, "dev_task");
  assert.equal(listDevTasks("dev-timer").length, 0, "a timer starts no task");
});

test("a step whose words look like another request still reaches the model", async () => {
  project("score-app");
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => (request.messages?.some((message) => message.role === "tool") ? says("Done.") : writeCall("score-app/reset.js", "export const reset = () => 0;\n"))
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  try {
    const done = await runAssistantOrchestrator({ mode: "general", sessionId: "dev-words", userMessage: "add a button to delete the recipe box app list to score-app" });
    assert.equal(listDevTasks("dev-words")[0]?.state, "done", done.assistantMessage);
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("with machine access on, which already lets a project's commands run, the task starts at once", async () => {
  project("open-app");
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => (request.messages?.some((message) => message.role === "tool") ? says("Done.") : writeCall("open-app/bye.js", "export const bye = () => 'bye';\n"))
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  try {
    const done = await runAssistantOrchestrator({ mode: "general", sessionId: "dev-armed", userMessage: "add a bye greeting to open-app" });
    assert.equal(done.strategy, "dev-task", done.assistantMessage);
    assert.equal(done.pendingConfirmation, undefined);
    assert.equal(listDevTasks("dev-armed")[0].state, "done");
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("the saved tasks are read over the service, newest first, for the one who asked", async () => {
  const { createApp } = await import("../src/server.js");
  const { createDevTask } = await import("../src/services/devTaskStore.js");
  createDevTask("panel-session-1", { goal: "first", project: "a", steps: [{ kind: "look", title: "Look" }] });
  createDevTask("panel-session-1", { goal: "second", project: "b", steps: [{ kind: "look", title: "Look" }] });
  const server = createApp().listen(0, "127.0.0.1");
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/dev-tasks`;
    const got = await (await fetch(`${url}?sessionId=panel-session-1`)).json() as { data: { tasks: Array<{ goal: string }> } };
    assert.deepEqual(got.data.tasks.map((task) => task.goal), ["second", "first"]);
    const other = await (await fetch(`${url}?sessionId=panel-session-2`)).json() as { data: { tasks: unknown[] } };
    assert.deepEqual(other.data.tasks, []);
    assert.equal((await fetch(url)).status, 400);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
