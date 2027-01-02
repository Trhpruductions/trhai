// Taking a change back out must not take anything else with it, and a change made in part is not
// called done.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { answerDevTask } from "../src/services/devChat.js";
import { devRequest } from "../src/services/devRequest.js";
import { runDevTask } from "../src/services/devRunner.js";
import { approveDevTask, createDevTask } from "../src/services/devTaskStore.js";
import { noteTurn, whatItChanged } from "../src/services/changeReport.js";
import { changeWholeFiles } from "../src/services/wholeFileChange.js";
import { moveFileAt, workspaceRoot, writeWorkspaceFile } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const write = (file: string, body: string) => { const done = writeWorkspaceFile(file, body); assert.ok(done.ok); };

const task = (key: string, project: string, goal: string) => {
  const made = createDevTask(key, { goal, project, steps: [{ kind: "change", title: goal }] });
  approveDevTask(key, made.id);
  return made;
};
/** A step that writes these files, as the model's tools would. */
const writes = (files: Record<string, (() => string) | string>, ok = true) => async () => {
  for (const [file, body] of Object.entries(files)) write(file, typeof body === "string" ? body : body());
  return { ok, result: ok ? "" : "ran out of room", files: Object.keys(files) };
};
const chat = (sessionId: string, project: string, message: string) => answerDevTask({
  sessionId, message, approving: null, folders: { all: [project], unreal: [] }, activeProject: project,
  machineAccess: false, mayStart: true, otherWorkAt: null, change: async () => ({ ok: false, result: "" })
});
const page = "<!doctype html><html><body><script src=\"app.js\"></script></body></html>\n";

test("a broken change is put back without deleting what was already there", async () => {
  put("put-back/index.html", page);
  put("put-back/app.js", "const a = 1;\n");
  put("put-back/.env", "PORT=3000\n");
  put("put-back/build/notes.txt", "mine\n");
  put("put-back/server.log", "old line\n");
  const made = task("put-back", "put-back", "change the port");
  await runDevTask("put-back", made.id, {
    change: async () => {
      write("put-back/.env", "PORT=8080\n");
      write("put-back/build/notes.txt", "rewritten\n");
      write("put-back/new.js", "const b = 2;\n");
      write("put-back/app.js", "const a = ;\n");
      // Not written through the app's own tools, so there is no record of what it held.
      put("put-back/server.log", "new line\n");
      return { ok: true, result: "", files: ["put-back/.env", "put-back/app.js", "put-back/build/notes.txt", "put-back/new.js", "put-back/server.log"] };
    }
  });
  assert.equal(read("put-back/app.js"), "const a = 1;\n");
  assert.equal(read("put-back/.env"), "PORT=3000\n");
  assert.equal(read("put-back/build/notes.txt"), "mine\n");
  assert.ok(existsSync(path.join(root, "put-back/server.log")), "a file that was there is never deleted");
  assert.ok(!existsSync(path.join(root, "put-back/new.js")), "what the change made is taken out");
  noteTurn("put-back", Date.parse(made.createdAt), ["write_file"], Date.now() + 5);
  assert.doesNotMatch(String(whatItChanged("put-back")), /app\.js|\.env/, "what was put back is not reported as changed");
});

test("a file moved and then written anew goes back as it was", async () => {
  put("moved/index.html", page);
  put("moved/app.js", "const a = 1;\n");
  put("moved/.env", "KEY=original\n");
  const made = task("moved", "moved", "reorganise");
  await runDevTask("moved", made.id, {
    change: async () => {
      assert.ok(moveFileAt(path.join(root, "moved/.env"), path.join(root, "moved/.env.old")).ok);
      write("moved/.env", "KEY=new\n");
      write("moved/app.js", "const a = ;\n");
      return { ok: true, result: "", files: ["moved/.env", "moved/app.js"] };
    }
  });
  assert.equal(read("moved/.env"), "KEY=original\n");
  assert.ok(!existsSync(path.join(root, "moved/.env.old")));
});

test("\"undo that\" after a failed task does not reach back to an earlier one", async () => {
  put("undo-older/index.html", page);
  put("undo-older/app.js", "const base = 1;\n");
  const first = task("undo-older", "undo-older", "add a score");
  await runDevTask("undo-older", first.id, { change: writes({ "undo-older/app.js": "const base = 1;\nconst score = 0;\n" }) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = task("undo-older", "undo-older", "add a timer");
  await runDevTask("undo-older", second.id, { change: writes({ "undo-older/app.js": "const timer = ;\n" }) });
  const answer = await chat("undo-older", "undo-older", "undo that");
  assert.match(String(answer?.text), /"add a timer", left nothing changed[\s\S]*undo the task/);
  assert.match(read("undo-older/app.js"), /score/);
  await chat("undo-older", "undo-older", "undo the task");
  assert.equal(read("undo-older/app.js"), "const base = 1;\n");
});

test("\"undo the changes you just made\" is not the task when a file was changed after it", async () => {
  put("undo-later/app.js", "const base = 1;\n");
  put("undo-later/style.css", "body{}\n");
  const made = task("undo-later", "undo-later", "add a level");
  await runDevTask("undo-later", made.id, { change: writes({ "undo-later/app.js": "const level = 1;\n" }) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  write("undo-later/style.css", "body{color:red}\n");
  assert.equal(await chat("undo-later", "undo-later", "undo the changes you just made"), null);
  assert.equal(read("undo-later/app.js"), "const level = 1;\n");
});

test("a line typed by hand between a failed step and \"continue\" survives undo", async () => {
  put("by-hand/notes.js", "const one = 1;\n");
  const made = task("by-hand", "by-hand", "add a second number");
  await runDevTask("by-hand", made.id, { change: writes({ "by-hand/notes.js": "const one = 1;\nconst two = 2;\n" }, false) });
  put("by-hand/notes.js", `${read("by-hand/notes.js")}const mine = 'by hand';\n`);
  await runDevTask("by-hand", made.id, { change: writes({ "by-hand/notes.js": () => `${read("by-hand/notes.js")}const three = 3;\n` }) });
  const answer = await chat("by-hand", "by-hand", "undo the task");
  assert.match(String(answer?.text), /Left as it is[\s\S]*notes\.js/);
  assert.match(read("by-hand/notes.js"), /by hand/);
});

const block = (name: string, text: string) => `=== ${name} ===\n\`\`\`\n${text}\n\`\`\`\n`;
async function wholeFiles(project: string, reply: string) {
  const engine = await fakeEngine({ models: ["qwen3:4b"], reply: () => ({ message: { content: reply } }) });
  try {
    return await changeWholeFiles({ config: { baseUrl: engine.baseUrl, model: "qwen3:4b", modelFromEnv: true, timeoutMs: 20_000 }, project, goal: "implement subtraction" });
  } finally {
    await engine.close();
  }
}

test("a file named without its folder is the one that was shown", async () => {
  put("no-folder/src/math.js", "export const add = (a, b) => a + b;\n");
  const done = await wholeFiles("no-folder", block("math.js", "export const add = (a, b) => a + b;\nexport const sub = (a, b) => a - b;"));
  assert.deepEqual(done?.files, ["no-folder/src/math.js"]);
  assert.ok(!existsSync(path.join(root, "no-folder/math.js")));
});

test("a change of which one file could not be written says what was left out", async () => {
  put("in-part/a.js", "export const a = 1;\n");
  put("in-part/b.js", `${Array.from({ length: 30 }, (_, index) => `export const v${index} = ${index};`).join("\n")}\n`);
  const done = await wholeFiles("in-part", block("a.js", "export const a = 2;") + block("b.js", "export const extra = 2;\n// ... rest of the code"));
  assert.deepEqual(done?.files, ["in-part/a.js"]);
  assert.match(String(done?.unmade?.join("\n")), /b\.js/);
  assert.match(String(done?.result), /Part of it was not made/);

  const made = task("in-part-task", "in-part", "use an extra value");
  const report = await runDevTask("in-part-task", made.id, {
    change: async () => {
      write("in-part/a.js", "export const a = 3;\n");
      return { ok: true, result: "", files: ["in-part/a.js"], unmade: ["- b.js: only a piece of it came back."] };
    }
  });
  assert.equal(report?.steps[0].state, "failed");
  assert.match(String(report?.steps[0].result), /Part of it was not made[\s\S]*b\.js[\s\S]*not calling this done/);
});

test("ordinary ways of asking for a change reach the project", () => {
  const folders = { all: ["tip-calculator", "todo-list-app", "catfight-game"], unreal: [] };
  for (const [message, project] of [
    ["add a music toggle to catfight-game", "catfight-game"],
    ["add a copy button to tip-calculator", "tip-calculator"],
    ["add a task counter to todo-list-app", "todo-list-app"],
    ["change the title in tip-calculator to Bill Splitter", "tip-calculator"],
    ["change the button colour in tip-calculator to red", "tip-calculator"],
    ["add a button to my tip calculator that resets it", "tip-calculator"],
    ["add a dark mode to tip-calculator, e.g. a black background", "tip-calculator"]
  ]) assert.deepEqual(devRequest(message, folders)?.candidates, [project], message);
  for (const other of ["add milk to my todo list", "add a note to tip-calculator", "add a task to my todo list that says call Sam"]) {
    assert.equal(devRequest(other, folders), null, other);
  }
});
