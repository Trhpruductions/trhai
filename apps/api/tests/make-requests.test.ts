import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { runTool, type ToolContext } from "../src/services/agentTools.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { classifyIntent } from "../src/services/actionIntent.js";
import { makeKindOf, wantsAnInstalledApp } from "../src/services/makeRequests.js";

const expected: Array<[string, ReturnType<typeof makeKindOf>]> = [
  ["make me a snake game", "browser-app"],
  ["build a game like flappy bird", "browser-app"],
  ["can you make me a platformer", "browser-app"],
  ["i want a game where you dodge asteroids", "browser-app"],
  ["make a website for my bakery", "browser-app"],
  ["can you build me a portfolio site", "browser-app"],
  ["make me a mobile app for tracking workouts", "browser-app"],
  ["make a desktop app for notes", "browser-app"],
  ["I need an online store", "browser-app"],
  ["build me anything cool", "browser-app"],
  ["could you make a calculator", "browser-app"],
  ["make my own social media app", "browser-app"],
  ["code a tic tac toe", "browser-app"],
  ["start a new game called Catfight", "browser-app"],
  ["create a discord bot that welcomes people", "code-project"],
  ["make a chrome extension that blocks ads", "code-project"],
  ["write me a python script that renames my photos", "code-project"],
  ["make a minecraft mod that adds a sword", "code-project"],
  ["make a dayz mod", "code-project"],
  ["make a fivem script for a car shop", "code-project"],
  ["make me a tool that renames files in a folder", "code-project"],
  ["make a python game", "code-project"],
  ["make a godot platformer", "engine-game"],
  ["create a unity game about cars", "engine-game"],
  ["make me a game in unreal", "engine-game"],
  ["how do I make a website?", null],
  ["what would it take to build a game", null],
  ["can you recommend a host, I need a website", null],
  ["don't build an app, just explain the idea", null],
  ["make my website faster", null],
  ["fix the game", null],
  ["make me a game plan for tonight", null],
  ["write an app description for the store", null],
  ["give me ideas for a game", null],
  ["make a list of game ideas", null],
  ["make me a song", null],
  ["create a video about my app", null],
  ["make a spreadsheet of my expenses", null],
  ["design a logo for my brand", null],
  ["write a blog post about dogs", null],
  ["add buy milk to my to-do list", null],
  ["run the tests in the catfight-game project", null],
  ["open my game", null],
  ["what is 17 times 23", null]
];

test("each request to make something is recognised as the kind it is", () => {
  const wrong = expected.filter(([ask, kind]) => makeKindOf(ask) !== kind).map(([ask, kind]) => `${ask} -> ${makeKindOf(ask)} (wanted ${kind})`);
  assert.deepEqual(wrong, []);
});

test("a request to make something is an action, so talk alone does not answer it", () => {
  for (const [ask, kind] of expected) {
    if (!kind) continue;
    const verdict = classifyIntent(ask);
    assert.equal(verdict.action, true, `${ask} is not an action`);
  }
});

test("a phone or desktop app is noticed, so the reply can say it is a browser app", () => {
  assert.equal(wantsAnInstalledApp("make me a mobile app for tracking workouts"), true);
  assert.equal(wantsAnInstalledApp("make me a website"), false);
});

test("asked for a script, build_app writes its files and says they have not been run", async () => {
  const request = "write me a python script that renames my photos";
  const reply = [
    "=== FILE: rename.py", "import os", "print(len(os.listdir('.')))",
    "=== FILE: README.md", "# Rename photos", "Run: python rename.py"
  ].join("\n");
  const context: ToolContext = {
    userId: "make-test", sessionId: "make-test", memories: [], request,
    authorApp: async () => ({ ok: true, text: reply })
  };

  const first = await runTool({ name: "build_app", arguments: { description: request } }, context);
  assert.equal(first.ok, true, first.content);
  assert.match(first.content, /NOT been run or tested/);
  const folder = /to ([^/\s]+)\//.exec(first.content)![1];
  assert.match(readFileSync(path.join(workspaceRoot(), folder, "rename.py"), "utf8"), /import os/);

  // Asked again, it goes in a new folder and the first is left as it was.
  const again = await runTool({ name: "build_app", arguments: { description: request } }, context);
  assert.notEqual(/to ([^/\s]+)\//.exec(again.content)![1], folder);
});

test("code left unfinished is not written", async () => {
  const request = "create a discord bot that welcomes people";
  const context: ToolContext = {
    userId: "make-test", sessionId: "make-test-2", memories: [], request,
    authorApp: async () => ({ ok: true, text: "=== FILE: bot.py\n# your code here\n=== FILE: README.md\n# Bot" })
  };
  const result = await runTool({ name: "build_app", arguments: { description: request } }, context);
  assert.equal(result.ok, false);
  assert.match(result.content, /Nothing was written/);
});
