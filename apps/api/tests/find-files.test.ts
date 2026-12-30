import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { classifyIntent } from "../src/services/actionIntent.js";
import { runTool, type ToolContext } from "../src/services/agentTools.js";
import { workspaceRoot } from "../src/services/workspace.js";

const context: ToolContext = { userId: "find-test", sessionId: "find-test", memories: [] };
const root = workspaceRoot();
const put = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
};
put("find-me/CatfightUE/Content/catfight/Characters/BP_Kat.uasset", "\u0000binary");
put("find-me/catfight-game/index.js", "// a fighter called Kat\n");
put("find-me/CatfightUE/Intermediate/BP_Kat.copy", "built");

test("a file is found by its name, even one with no text in it", async () => {
  const result = await runTool({ name: "search_files", arguments: { pattern: "BP Kat" } }, context);
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /Characters[\\/]BP_Kat\.uasset/);
  assert.doesNotMatch(result.content, /Intermediate/);
});

test("a folder is found by its name, however the words are joined", async () => {
  const result = await runTool({ name: "search_files", arguments: { pattern: "catfight game" } }, context);
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /catfight-game[\\/]/);
});

test("searched for in the wrong folder, it says where the thing is", async () => {
  const result = await runTool({ name: "search_files", arguments: { directory: "find-me/catfight-game", pattern: "BP_Kat" } }, context);
  assert.equal(result.ok, false);
  assert.match(result.content, /in the workspace:[\s\S]*BP_Kat\.uasset/);
});

test("listing a folder that is not there says where one by that name is", async () => {
  const result = await runTool({ name: "list_files", arguments: { directory: "projects/CatfightUE" } }, context);
  assert.equal(result.ok, false);
  assert.match(result.content, /A folder by that name is here: .*CatfightUE/);
});

test("text inside files is still found", async () => {
  const result = await runTool({ name: "search_files", arguments: { directory: "find-me", pattern: "fighter called" } }, context);
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /index\.js:1:/);
});

test("asking where something of theirs is starts a search, and other questions do not", () => {
  const looks = ["where is BP_Kat", "where is my catfight game", "find my catfight project", "find the CatfightUE folder", "can you find BP_Kat",
    "look for the catfight-game folder", "where did you put my snake game", "open my catfight game", "locate CatfightUE.uproject",
    "do you see my game files", "search my files for the combat code"];
  const talk = ["where is Paris", "find a good recipe for dinner", "where is the best place to learn unreal", "where did the romans come from",
    "open a new chat", "find out how rockets work"];
  assert.deepEqual(looks.filter((ask) => !classifyIntent(ask).action), []);
  assert.deepEqual(talk.filter((ask) => classifyIntent(ask).action), []);
});
