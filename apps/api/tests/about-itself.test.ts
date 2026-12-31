import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { workspaceRoot, writeWorkspaceFile } from "../src/services/workspace.js";

process.env.TRHAI_UPDATE_CHECK = "off";
const root = workspaceRoot();
const put = (file: string, body = "x") => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
put("Fighter/Fighter.uproject", "{}");
put("Fighter/Source/readme.txt");
put("about-notes/list.txt", "one");

let turn = 0;
const ask = (userMessage: string, sessionId = `about-${turn += 1}`) => runAssistantOrchestrator({ mode: "general", userMessage, sessionId });

test("asked to start on the game, or to carry on with it, the answer is what is there and not 'Got it'", async () => {
  for (const userMessage of ["will you start building my game from scratch", "continue working on fighter", "keep working on my game"]) {
    const reply = await ask(userMessage);
    assert.equal(reply.strategy, "project-start", `${userMessage}: ${reply.assistantMessage}`);
    assert.match(reply.assistantMessage, /Fighter \(an Unreal Engine project\)/);
    assert.match(reply.assistantMessage, /Nothing is changed yet/);
  }
  assert.match((await ask("will you start building my game from scratch")).assistantMessage, /cannot write a whole game in one go/);
});

test("undo that takes back the last file change, and says which", async () => {
  assert.equal((await ask("undo that")).assistantMessage, "There is no file change of mine to undo.");
  writeWorkspaceFile("about-notes/list.txt", "two");
  assert.equal((await ask("undo that")).assistantMessage, "Undone: about-notes/list.txt is back as it was before.");
  assert.equal(readFileSync(path.join(root, "about-notes/list.txt"), "utf8"), "one");
  writeWorkspaceFile("about-notes/new.txt", "made");
  assert.match((await ask("undo your last change")).assistantMessage, /was new, so it is removed/);
  assert.equal(existsSync(path.join(root, "about-notes/new.txt")), false);
});

test("what it is doing, its version and stop are answered by the app, with no model", async () => {
  writeWorkspaceFile("about-notes/list.txt", "three");
  assert.match((await ask("did you finish?")).assistantMessage, /^Nothing of mine is running right now\. The last file I changed was about-notes\/list\.txt, just now\.$/);
  assert.match((await ask("show me what is happening")).assistantMessage, /^Nothing of mine is running/);
  assert.match((await ask("stop")).assistantMessage, /^I have nothing running to stop/);
  assert.match((await ask("what version are you")).assistantMessage, /^This is version \d+\.\d+\.\d+\. I could not check/);
  // Longer requests that only start the same way are left to the rest of the app.
  for (const userMessage of ["stop reminding me about the build", "what version of node is installed", "undo the change to the arena colours in the config"]) {
    assert.notEqual((await ask(userMessage)).strategy, "about", userMessage);
  }
});
