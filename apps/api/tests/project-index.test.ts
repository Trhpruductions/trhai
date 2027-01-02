import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { armCommandsFor, disarmCommands } from "../src/services/commandRunner.js";
import { listDevTasks } from "../src/services/devTaskStore.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { projectBrief } from "../src/services/projectBrief.js";
import { alreadyThere, indexProject, matchFiles } from "../src/services/projectIndex.js";
import { describeProject, readProjectRecord } from "../src/services/projectRecord.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const folder = (name: string) => path.join(root, name);
const top = (name: string, about: string, count = 2) => matchFiles(indexProject(folder(name)), about).slice(0, count).map((match) => match.file.relative);

/** A small game laid out the way an Unreal project is. */
function game(name: string) {
  put(`${name}/Source/Game/Fighter.h`, "#pragma once\nclass AFighter\n{\npublic:\n\tvoid Punch();\n\tvoid TogglePause();\n\tint Health = 100;\n};\n");
  put(`${name}/Source/Game/Fighter.cpp`, "#include \"Fighter.h\"\n\nvoid AFighter::Punch()\n{\n}\n\nvoid AFighter::TogglePause()\n{\n}\n");
  put(`${name}/Source/Game/Hud.cpp`, "#include \"Hud.h\"\n\nvoid AHud::PauseScreen()\n{\n\tDrawText(\"PAUSED\"); // the pause menu\n}\n\nvoid AHud::HealthBar()\n{\n}\n");
  put(`${name}/Source/Game/Hud.h`, "class AHud\n{\n\tvoid PauseScreen();\n\tvoid HealthBar();\n};\n");
  put(`${name}/Source/Game/Camera.cpp`, "void ACamera::Follow()\n{\n}\n");
  put(`${name}/Saved/old.cpp`, "void Old::TogglePause() {}\n");
}

test("the files a request is about come first, with what goes with them", () => {
  game("index-game");
  const files = indexProject(folder("index-game"));
  assert.ok(!files.some((file) => file.relative.startsWith("Saved/")), "build output is not the project");
  assert.deepEqual(files.find((file) => file.relative === "Source/Game/Fighter.cpp")?.uses, ["Source/Game/Fighter.h"]);
  assert.deepEqual(files.find((file) => file.relative === "Source/Game/Fighter.cpp")?.names.map((name) => name.name), ["Punch", "TogglePause"]);
  assert.deepEqual(top("index-game", "change the health bar colour").sort(), ["Source/Game/Hud.cpp", "Source/Game/Hud.h"]);
  const punch = top("index-game", "make the punch stronger", 3);
  assert.ok(punch.includes("Source/Game/Fighter.cpp") && punch.includes("Source/Game/Fighter.h"), punch.join(", "));
  assert.ok(!punch.includes("Source/Game/Camera.cpp"));
  assert.deepEqual(matchFiles(files, "add a thing to the project"), [], "words that say nothing pick nothing");
});

test("a changed file is read again, and a deleted one is gone", () => {
  put("stale-app/a.js", "function alpha() {}\n");
  put("stale-app/b.js", "function other() {}\n");
  assert.deepEqual(top("stale-app", "speed up alpha", 1), ["a.js"]);
  put("stale-app/a.js", "function renamedToSomethingElse() {}\n");
  put("stale-app/b.js", "function alpha() {}\nfunction another() {}\n");
  assert.deepEqual(top("stale-app", "speed up alpha", 1), ["b.js"]);
  rmSync(path.join(root, "stale-app/b.js"));
  assert.deepEqual(top("stale-app", "speed up alpha", 1), []);
});

test("something already there is found by its name, and nothing else is claimed", () => {
  game("there-game");
  put("there-game/web/index.html", "<main></main>\n<footer>made by us</footer>\n");
  put("there-game/web/score.js", "export function deleteScore(id) {}\nexport const button = 'button';\n");
  const files = indexProject(folder("there-game"));
  assert.deepEqual(alreadyThere(files, "a pause menu")?.name, "PauseScreen");
  assert.equal(alreadyThere(files, "a footer that says Made with AETHQORIN")?.file, "web/index.html");
  assert.equal(alreadyThere(files, "a button to delete a score")?.name, "deleteScore");
  assert.equal(alreadyThere(files, "a volume slider on the pause screen"), null);
  assert.equal(alreadyThere(files, "a settings menu"), null);
  assert.equal(alreadyThere(files, "a double jump"), null);
});

test("what is shown to the model starts with what was asked about, a big file by its matching part", () => {
  put("big-app/aaa.js", `${"// nothing to do with it\n".repeat(200)}`);
  put("big-app/zzz.js", `${"// filler line that is here to make the file long\n".repeat(900)}function changeVolume(level) { return level; }\n${"// more filler after it\n".repeat(300)}`);
  const brief = projectBrief("big-app", 3000, "make changeVolume keep the level between 0 and 10") ?? "";
  assert.match(brief, /look here first:\n- big-app\/zzz\.js: changeVolume \(line 901\)/);
  assert.match(brief, /===== big-app\/zzz\.js, lines 893 to 909 of 1201 =====/);
  assert.match(brief, /Only parts of these are shown[^\n]*big-app\/zzz\.js/);
});

const says = (content: string) => ({ message: { content } });
const writeCall = (file: string, content: string) => ({ message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: file, content } } }] } });

test("a task is given the files, keeps the file tools whatever its goal says, and records the result", async () => {
  put("shop-app/package.json", JSON.stringify({ name: "shop-app", scripts: { test: "node check.js" } }));
  put("shop-app/check.js", "console.log('1 passing');\n");
  put("shop-app/till.js", "exports.invoiceTotal = (lines) => lines.length;\n");
  let offered: string[] = [];
  let shown = "";
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      if (request.messages?.some((message) => message.role === "tool")) return says("Done.");
      offered = ((request as { tools?: Array<{ function: { name: string } }> }).tools ?? []).map((tool) => tool.function.name);
      shown = JSON.stringify(request.messages);
      return writeCall("shop-app/invoice.js", "exports.page = () => 'invoice';\n");
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  armCommandsFor(60_000);
  try {
    const answer = await runAssistantOrchestrator({ mode: "general", sessionId: "index-shop", userMessage: "add a printable invoice page to shop-app" });
    assert.equal(answer.strategy, "dev-task", answer.assistantMessage);
    assert.match(answer.assistantMessage, /Files this is about: till\.js/);
    assert.ok(offered.includes("write_file") && offered.includes("edit_file"), offered.join(", "));
    assert.match(shown, /look here first:\\n- shop-app\/till\.js: invoiceTotal/);
    const record = readProjectRecord(folder("shop-app"));
    assert.ok(record.ok && record.record.check?.passed, "the last result is kept with the project");
    assert.match(describeProject(record.record), /Last build and test \(\d{4}-\d\d-\d\d\): passed\. All tests passed/);
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("asked for what is already there, it says where and waits, even with machine access", async () => {
  game("have-game");
  armCommandsFor(60_000);
  try {
    const answer = await runAssistantOrchestrator({ mode: "general", sessionId: "index-have", userMessage: "add a pause menu to have-game" });
    assert.equal(answer.strategy, "confirm", answer.assistantMessage);
    assert.match(answer.assistantMessage, /^have-game may already have this: PauseScreen, in Source\/Game\/Hud\.cpp at line 3\./);
    assert.match(answer.assistantMessage, /say no\. Say yes to build it anyway\./);
    assert.equal(listDevTasks("index-have")[0].state, "waiting-for-yes");
    const declined = await runAssistantOrchestrator({ mode: "general", sessionId: "index-have", userMessage: "no" });
    assert.match(declined.assistantMessage, /Not started/);
  } finally {
    disarmCommands();
  }
});

test("changing what is there, or asking for one more of it, is not asking for what is already there", async () => {
  game("more-game");
  disarmCommands();
  put("more-game/package.json", JSON.stringify({ name: "more-game", scripts: { test: "node check.js" } }));
  for (const [session, message, title] of [
    ["more-1", "make the pause screen darker in more-game", "Make the pause screen darker"],
    ["more-2", "add another pause screen to more-game", "Implement another pause screen"]
  ]) {
    const answer = await runAssistantOrchestrator({ mode: "general", sessionId: session, userMessage: message });
    assert.equal(answer.strategy, "confirm", answer.assistantMessage);
    assert.doesNotMatch(answer.assistantMessage, /may already have this/);
    assert.ok(answer.assistantMessage.includes(title), answer.assistantMessage);
  }
});

test("asked what is in a project, the model is shown its real files and told to answer from them", async () => {
  put("asked-app/package.json", JSON.stringify({ name: "asked-app" }));
  put("asked-app/till.js", "exports.invoiceTotal = (lines) => lines.length;\n");
  let shown = "";
  const engine = await fakeEngine({ models: ["qwen3:4b"], reply: (request) => { shown ||= JSON.stringify(request.messages); return says("It totals an invoice."); } });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    await runAssistantOrchestrator({ mode: "general", sessionId: "index-asked", userMessage: "What is in the asked-app folder and what does it do?" });
    assert.match(shown, /===== asked-app\/till\.js =====/);
    assert.match(shown, /Answer from these files\./);
    assert.doesNotMatch(shown, /Make the change in these files/);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});
