import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The assistant can make a picture from a description (pictureMaker.ts). What is tested here is when
// a request is taken for one, where it is sent, when the tool is offered, what the model is told, and
// that with nothing installed it says so and makes nothing. Making a real picture needs the graphics
// card, and is covered by picture-maker.test.ts with a stand-in for the engine.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-make-picture-"));
const runtime = mkdtempSync(path.join(tmpdir(), "trhai-make-picture-runtime-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.TRHAI_RUNTIME_DIR = runtime;
delete process.env.TRHAI_PICTURE_PROGRAM;

const { wantsAPictureMade } = await import("../src/services/actionIntent.js");
const { taskKindFor } = await import("../src/services/modelRouting.js");
const { availableTools, runTool, toolDefinitions } = await import("../src/services/agentTools.js");
const { describeTools } = await import("../src/services/toolCenter.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");

test.after(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(runtime, { recursive: true, force: true });
});

const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);

test("a picture to make is told from a picture to look at, a diagram, and words", () => {
  for (const asked of [
    "make me a picture of a lighthouse on a cliff at sunset",
    "Generate an image of a cat in a spacesuit",
    "draw a dragon sleeping on a pile of gold",
    "Can you paint me a forest in autumn?",
    "create a wallpaper of the northern lights over mountains",
    "I want a photo of a red sports car in the rain",
    "design an album cover for a synthwave record"
  ]) assert.equal(wantsAPictureMade(asked), true, asked);
  for (const asked of [
    "what is in this picture?",
    "describe the attached photo",
    "look at cat.png and tell me the colours",
    "make a diagram of the login flow",
    "draw a flowchart of the build",
    "make a mockup of the settings screen",
    "write a poem about a lighthouse",
    "how do I take a screenshot on Windows?"
  ]) assert.equal(wantsAPictureMade(asked), false, asked);
});

test("a picture to make goes to the model that calls tools, not the one that looks at pictures", () => {
  assert.deepEqual(taskKindFor("make me a picture of a lighthouse at sunset"), { kind: "actions", reason: "a picture to make" });
  assert.notEqual(taskKindFor("make me a picture of a lighthouse at sunset", { hasImage: true }).reason, "a picture to make", "a picture sent with it is to be looked at");
  assert.notEqual(taskKindFor("what is in this picture?").reason, "a picture to make");
});

test("the tool is offered only for a picture to make, and is the only thing that changes", () => {
  assert.equal(names(availableTools(true, { pictures: false })).includes("make_picture"), false);
  assert.ok(names(availableTools(true, { pictures: true })).includes("make_picture"));
  const without = names(availableTools(true, { pictures: false }));
  const withIt = names(availableTools(true, { pictures: true })).filter((name) => name !== "make_picture");
  assert.deepEqual(without, withIt);
});

test("what the model is told: a description, and the size and name are optional", () => {
  const definition = toolDefinitions.find((entry) => entry.function.name === "make_picture")!;
  assert.ok(definition);
  const parameters = definition.function.parameters as { required: string[]; properties: object };
  assert.deepEqual(parameters.required, ["prompt"]);
  assert.deepEqual(Object.keys(parameters.properties).sort(), ["folder", "height", "prompt", "seed", "title", "width"]);
  assert.equal(permissionLevelOf("make_picture"), 2);
});

test("the tool list says it needs installing until it is, then that it is ready", () => {
  const probe = { machineAccess: { armed: false, until: null }, model: { available: true, name: "m", reason: null }, visionModel: null, ffmpeg: true, piper: true, whisper: true, phoneLink: "linked" as const, emailAccount: null };
  const missing = describeTools({ ...probe, pictures: false }).find((entry) => entry.name === "make_picture")!;
  assert.equal(missing.readiness.state, "needs-setup");
  assert.match(missing.readiness.note ?? "", /Pictures/);
  const ready = describeTools({ ...probe, pictures: true }).find((entry) => entry.name === "make_picture")!;
  assert.equal(ready.readiness.state, "ready");
});

test("with nothing installed it says so, and nothing is left in the workspace", async () => {
  const context = { memories: [], knowledge: [], request: "make me a picture of a cat" } as never;
  const result = await runTool({ name: "make_picture", arguments: { prompt: "a cat asleep on a windowsill" } }, context);
  assert.equal(result.ok, false);
  assert.match(result.content, /not installed/);
  assert.match(result.content, /Nothing was made/);
  const empty = await runTool({ name: "make_picture", arguments: { prompt: "  " } }, context);
  assert.equal(empty.ok, false);
  assert.match(empty.content, /needs a description/);
  const left = (folder: string): string[] => readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => entry.isDirectory() ? left(path.join(folder, entry.name)) : [entry.name]);
  assert.deepEqual(left(workspace).filter((name) => name.endsWith(".png")), []);
});
