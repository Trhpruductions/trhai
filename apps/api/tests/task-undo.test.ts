import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { asksToMoveAFile } from "../src/services/actionIntent.js";
import { newProjectRequest } from "../src/services/devRequest.js";
import { availableTools, runTool } from "../src/services/agentTools.js";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";
import { listDevTasks } from "../src/services/devTaskStore.js";
import { backupsHeld, eraseBackups } from "../src/services/fileBackups.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { noteChangesOf, putBackUnfinished, restoreSnapshot, takeSnapshot } from "../src/services/taskSnapshot.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const there = (file: string) => existsSync(path.join(root, file));

test("everything a step did goes back: changed, made and removed; what you edit later is left", async () => {
  put("snap-app/a.js", "one\n");
  put("snap-app/b.js", "two\n");
  put("snap-app/c.js", "three\n");
  put("snap-app/node_modules/x/index.js", "library\n");
  const folder = path.join(root, "snap-app");
  takeSnapshot("task-snap", "snap-app", folder);
  await noteChangesOf("task-snap", folder, async () => {
    put("snap-app/a.js", "one changed\n");
    put("snap-app/deep/new.js", "made\n");
    put("snap-app/c.js", "three changed\n");
    rmSync(path.join(folder, "b.js"));
  });
  // Made by something else between steps (a test run's leftovers): not the task's to remove.
  put("snap-app/report.txt", "from the tests\n");
  put("snap-app/c.js", "three, then edited by hand\n");
  const done = restoreSnapshot("task-snap", folder, "implement a thing", new Date().toISOString())!;
  assert.deepEqual(done.restored.sort(), ["a.js", "b.js"]);
  assert.deepEqual(done.removed, ["deep/new.js"]);
  assert.deepEqual(done.left, ["c.js"]);
  assert.equal(read("snap-app/a.js"), "one\n");
  assert.equal(read("snap-app/b.js"), "two\n");
  assert.ok(!there("snap-app/deep/new.js"));
  assert.equal(read("snap-app/c.js"), "three, then edited by hand\n");
  assert.equal(read("snap-app/report.txt"), "from the tests\n");
  assert.ok(backupsHeld().copies >= 3, "the copies are counted with the other backups");
});

test("a step that fails half way still leaves a way back", async () => {
  put("half-app/a.js", "one\n");
  const folder = path.join(root, "half-app");
  takeSnapshot("task-half", "half-app", folder);
  await assert.rejects(noteChangesOf("task-half", folder, async () => {
    put("half-app/a.js", "half written\n");
    throw new Error("the model stopped");
  }));
  restoreSnapshot("task-half", folder, "implement a thing", new Date().toISOString());
  assert.equal(read("half-app/a.js"), "one\n");
});

/** Runs a step as far as its writes and no further, as when the app is closed during it. */
const cutOff = (id: string, folder: string, writes: () => void) => new Promise<void>((written) => {
  void noteChangesOf(id, folder, () => {
    writes();
    written();
    return new Promise<never>(() => {});
  });
});

test("what a cut-off step had half done is put back before it is tried again", async () => {
  put("cut-app/a.js", "one\n");
  put("cut-app/b.js", "two\n");
  const folder = path.join(root, "cut-app");
  takeSnapshot("task-cut", "cut-app", folder);
  await noteChangesOf("task-cut", folder, async () => put("cut-app/a.js", "one, from the step that finished\n"));
  await cutOff("task-cut", folder, () => {
    put("cut-app/a.js", "one, half\n");
    put("cut-app/b.js", "two, half\n");
    put("cut-app/new.js", "half\n");
  });
  assert.deepEqual(putBackUnfinished("task-cut", folder).sort(), ["a.js", "b.js", "new.js"]);
  assert.equal(read("cut-app/a.js"), "one, from the step that finished\n");
  assert.equal(read("cut-app/b.js"), "two\n");
  assert.ok(!there("cut-app/new.js"));
  assert.deepEqual(putBackUnfinished("task-cut", folder), []);
  restoreSnapshot("task-cut", folder, "implement a thing", new Date().toISOString());
  assert.equal(read("cut-app/a.js"), "one\n");
});

test("undo takes back what a cut-off step had written", async () => {
  put("cut-undo-app/a.js", "one\n");
  const folder = path.join(root, "cut-undo-app");
  takeSnapshot("task-cut-undo", "cut-undo-app", folder);
  await cutOff("task-cut-undo", folder, () => put("cut-undo-app/a.js", "half\n"));
  restoreSnapshot("task-cut-undo", folder, "implement a thing", new Date().toISOString());
  assert.equal(read("cut-undo-app/a.js"), "one\n");
});

const says = (content: string) => ({ message: { content } });
const write = (file: string, content: string) => ({ function: { name: "write_file", arguments: { path: file, content } } });

/** A task whose model writes two files, then whatever is said next. */
async function task(name: string, then: string[]) {
  put(`${name}/package.json`, JSON.stringify({ name, scripts: { test: "node check.js" } }));
  put(`${name}/greet.js`, "exports.hello = () => 'hello';\n");
  put(`${name}/check.js`, "require('./greet.js').hello();\nconsole.log('1 passing');\n");
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    // One change in each reply, the way the app asks for them.
    reply: (request) => {
      const done = (request.messages ?? []).filter((message) => message.role === "tool").length;
      const next = [
        write(`${name}/greet.js`, "exports.hello = () => 'hello';\nexports.bye = () => 'bye';\n"),
        write(`${name}/bye.js`, "exports.page = true;\n")
      ][done];
      return next ? { message: { content: "", tool_calls: [next] } } : says("Done.");
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  const say = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: `undo-${name}`, userMessage });
  try {
    const built = await say(`add a bye greeting to ${name}`);
    const replies = [];
    for (const message of then) replies.push((await say(message)).assistantMessage);
    return { built: built.assistantMessage, replies };
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
}

for (const [name, words] of [["plain-app", "undo that"], ["named-app", "undo the task"], ["all-app", "please roll back all the changes"]] as const) {
  test(`"${words}" takes the whole task back`, async () => {
    const { built, replies: [undone, again, status] } = await task(name, [words, "undo the task", "what remains?"]);
    assert.match(built, new RegExp(`Say "undo the task" to put ${name} back as it was before\\.`));
    assert.match(undone, /^Undone: implement a bye greeting/);
    assert.match(undone, /Put back as it was: greet\.js\./);
    assert.match(undone, /Taken out, because the task made it: bye\.js\./);
    assert.equal(read(`${name}/greet.js`), "exports.hello = () => 'hello';\n");
    assert.ok(!there(`${name}/bye.js`));
    assert.ok(!there(`${name}/aethqorin-project.json`), "the task made the record, so it goes too");
    assert.equal(again, "No development task has changes left to undo.");
    assert.match(status, /Since undone/);
    assert.equal(listDevTasks(`undo-${name}`)[0].undone, true);
  });
}

test("erasing the app's data takes these copies with it", () => {
  eraseBackups();
  assert.equal(backupsHeld().copies, 0);
});

test("a file or folder is renamed without writing over anything, and put back", async () => {
  put("move-app/old.js", "exports.a = 1;\n");
  put("move-app/taken.js", "exports.b = 2;\n");
  put("move-app/utils/x.js", "x\n");
  const run = (from: string, to: string) => runTool({ name: "move_file", arguments: { from, to } }, { memories: [], knowledge: [] });
  const taken = await run("move-app/old.js", "move-app/taken.js");
  assert.equal(taken.ok, false);
  assert.match(taken.content, /not written over\. Nothing was moved\./);
  assert.equal(read("move-app/taken.js"), "exports.b = 2;\n");
  assert.equal((await run("move-app/nothing.js", "move-app/else.js")).ok, false);
  assert.equal((await run("move-app/utils", "move-app/utils/inside")).ok, false);
  assert.equal((await run("move-app/old.js", "move-app/src/new.js")).ok, true);
  assert.ok(there("move-app/src/new.js") && !there("move-app/old.js"));
  const undone = await runAssistantOrchestrator({ mode: "general", sessionId: "undo-move", userMessage: "undo that" });
  assert.match(undone.assistantMessage, /Undone: move-app\/old\.js is back/);
  assert.ok(there("move-app/old.js") && !there("move-app/src/new.js"));
  assert.equal((await run("move-app/utils", "move-app/helpers")).ok, true);
  assert.ok(there("move-app/helpers/x.js"));
});

test("moving is offered when a file is named or a task is writing code, not for moving a meeting", () => {
  assert.ok(asksToMoveAFile("rename greet.js to hello.js"));
  assert.ok(asksToMoveAFile("move the images folder into assets"));
  assert.ok(!asksToMoveAFile("move my meeting to Friday"));
  assert.ok(!availableTools(true, { moves: false }).some((tool) => tool.function.name === "move_file"));
});

test("a new project is asked for by those words, and nothing else", () => {
  assert.deepEqual(newProjectRequest("Start a new project called Dice Roller that rolls two dice."), { name: "dice-roller", purpose: "rolls two dice" });
  assert.deepEqual(newProjectRequest("please create a new python project named tally: count the lines in a file"), { name: "tally", purpose: "count the lines in a file" });
  assert.equal(newProjectRequest("build me a calculator"), null);
  assert.equal(newProjectRequest("build me a new app called budget that tracks money"), null, "apps stay with the app builder");
});

test("an empty folder becomes a checked project, and undoing it takes the folder away", async () => {
  let turns = 0;
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      const last = request.messages?.at(-1);
      if (last?.role === "tool") turns += 1;
      const asked = String([...(request.messages ?? [])].reverse().find((message) => message.role === "user")?.content ?? "");
      // First it writes the code and forgets the check; told nothing checks it, it adds one.
      const files = asked.includes("Nothing checks this project")
        ? [
          write("dice/package.json", JSON.stringify({ name: "dice", scripts: { test: "node check.js" } })),
          write("dice/check.js", "const n = require('./dice.js').roll();\nif (n < 2 || n > 12) process.exit(1);\nconsole.log('1 passing');\n")
        ]
        : [write("dice/dice.js", "exports.roll = () => 2 + Math.floor(Math.random() * 11);\n")];
      const done = (request.messages ?? []).filter((message) => message.role === "tool").length;
      return files[done] ? { message: { content: "", tool_calls: [files[done]] } } : says("Done.");
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  const say = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "undo-dice", userMessage });
  try {
    disarmCommands();
    const asked = await say("start a new project called dice that rolls two dice");
    assert.equal(asked.strategy, "confirm", asked.assistantMessage);
    assert.match(asked.assistantMessage, /1\. Write the project\n2\. Check it works\n3\. Note it in the project/);
    assert.ok(!there("dice"), "nothing is made before the yes");
    const built = await say("yes");
    assert.equal(built.strategy, "dev-task", built.assistantMessage);
    assert.match(built.assistantMessage, /Fix what failed, attempt 1 of 2: done\.[\s\S]*All tests passed/);
    assert.ok(there("dice/dice.js") && there("dice/check.js"));
    assert.match((await say("start a new project called dice that does it again")).assistantMessage, /already a folder called dice/);
    const undone = await say("undo the task");
    assert.match(undone.assistantMessage, /Taken out, because the task made it:/);
    assert.ok(!there("dice"), "the folder it made is gone");
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});
