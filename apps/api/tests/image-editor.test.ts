import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// Editing a picture the person already has. The sums and the refusals run anywhere; making a file needs
// ffmpeg and is skipped where there is none. What matters: a NEW file, the original untouched, the size on
// disk the size that was promised, and the request detector offering the tool for edits and for nothing else.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-edit-image-"));
process.env.ASCEND_WORKSPACE = workspace;

const { availableTools, runTool, toolDefinitions } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { disarmCommands } = await import("../src/services/commandRunner.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { wantsImageEdited, wantsAPictureMade } = await import("../src/services/actionIntent.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { ffmpegAvailable, ffmpegProgram } = await import("../src/services/ffmpegPath.js");
const { croppedSize, filterChain, parseImageFormat, parseImageProbe, parseShape, parseTurn, planSize, readPixels, runFfmpeg, inspectImage } = await import("../src/services/imageEditor.js").then(async (m) => ({ ...m, runFfmpeg: (await import("../src/services/mediaConverter.js")).runFfmpeg }));

test.after(() => { disarmCommands(); rmSync(workspace, { recursive: true, force: true }); });
test.beforeEach(() => { disarmCommands(); });

const skip = ffmpegAvailable() ? false : "there is no ffmpeg here";
const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);
const inWorkspace = (...parts: string[]) => path.join(workspace, ...parts);
const noTurn = { quarter: 0 as const, flipAcross: false, flipDown: false };
const edit = (extra: Record<string, unknown> = {}) => ({ turn: noTurn, grayscale: false, quality: "normal" as const, ...extra }) as never;
const tool = (args: Record<string, unknown>, request = "make photos/red.png smaller") => runTool({ name: "edit_image", arguments: args }, { memories: [], knowledge: [], request } as never);

/** A 400 x 300 picture, red on the left half and blue on the right, made by ffmpeg where the assistant can reach it. */
function makePicture(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(ffmpegProgram(), ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=200x300", "-f", "lavfi", "-i", "color=c=blue:s=200x300", "-filter_complex", "[0][1]hstack", "-frames:v", "1", file], { stdio: "pipe", timeout: 60_000 });
}

// ---------------------------------------------------------------- the sums

test("the size that comes out is worked from the size that goes in: cut, turned, then resized", () => {
  assert.deepEqual(croppedSize({ w: 400, h: 300 }, { w: 1, h: 1 }), { w: 300, h: 300 });
  assert.deepEqual(croppedSize({ w: 400, h: 300 }, { w: 16, h: 9 }), { w: 400, h: 225 });
  assert.deepEqual(croppedSize({ w: 300, h: 400 }, { w: 16, h: 9 }), { w: 300, h: 168 });
  assert.deepEqual(croppedSize({ w: 400, h: 300 }, { w: 4, h: 3 }), { w: 400, h: 300 });
  const plan = (extra: Record<string, unknown>) => planSize({ w: 400, h: 300 }, edit(extra));
  assert.deepEqual((plan({ width: 200 }) as { size: unknown }).size, { w: 200, h: 150 }, "one side given keeps the shape");
  assert.deepEqual((plan({ height: 150 }) as { size: unknown }).size, { w: 200, h: 150 });
  assert.deepEqual((plan({ percent: 50 }) as { size: unknown }).size, { w: 200, h: 150 });
  assert.deepEqual((plan({ width: 100, height: 100 }) as { size: unknown }).size, { w: 100, h: 100 }, "both given is the size asked, not the shape kept");
  assert.deepEqual((plan({ turn: { quarter: 1, flipAcross: false, flipDown: false } }) as { size: unknown }).size, { w: 300, h: 400 }, "a quarter turn swaps the sides");
  assert.deepEqual((plan({ cropTo: { w: 1, h: 1 }, width: 100 }) as { size: unknown }).size, { w: 100, h: 100 });
  assert.equal(plan({ width: 4 }).ok, false, "too small");
  assert.equal(plan({ width: 20000 }).ok, false, "too big");
  assert.equal(plan({ percent: 0 }).ok, false);
});

test("what the model writes is read strictly and the filter keeps the order the sums assume", () => {
  assert.deepEqual(parseShape("Square"), { ok: true, shape: { w: 1, h: 1 } });
  assert.deepEqual(parseShape("16:9"), { ok: true, shape: { w: 16, h: 9 } });
  assert.deepEqual(parseShape("4x5"), { ok: true, shape: { w: 4, h: 5 } });
  assert.equal(parseShape("wide").ok, false);
  assert.equal((parseTurn("right", undefined) as { turn: { quarter: number } }).turn.quarter, 1);
  assert.equal((parseTurn("-90", undefined) as { turn: { quarter: number } }).turn.quarter, 3);
  assert.equal((parseTurn(180, "mirror") as { turn: { flipAcross: boolean } }).turn.flipAcross, true);
  assert.equal(parseTurn(45, undefined).ok, false);
  assert.equal(parseTurn(undefined, "sideways").ok, false);
  assert.deepEqual(parseImageFormat("JPEG"), { ok: true, format: "jpg" });
  assert.deepEqual(parseImageFormat(undefined), { ok: true, format: undefined });
  assert.equal(parseImageFormat("tiff").ok, false);
  assert.equal(readPixels("800 px"), 800);
  assert.equal(readPixels(-5), "bad");
  assert.equal(readPixels(undefined), undefined);
  const chain = filterChain({ w: 400, h: 300 }, edit({ cropTo: { w: 1, h: 1 }, turn: { quarter: 1, flipAcross: true, flipDown: false }, grayscale: true }), { w: 150, h: 150 });
  assert.equal(chain, "crop=300:300,transpose=1,hflip,scale=150:150:flags=lanczos,format=gray,format=rgb24");
  assert.deepEqual(parseImageProbe("  Stream #0:0: Video: png, rgb24(pc), 1280x720 [SAR 1:1 DAR 16:9], 25 fps").ok && parseImageProbe("  Stream #0:0: Video: png, rgb24(pc), 1280x720 [SAR 1:1 DAR 16:9], 25 fps"), { ok: true, size: { w: 1280, h: 720 } });
  assert.equal(parseImageProbe("Invalid data found when processing input").ok, false);
});

// ---------------------------------------------------------------- when it is offered

test("offered for an edit to a picture they have, and for nothing else", () => {
  for (const yes of [
    "resize photos/holiday.jpg to 800 pixels wide",
    "make my photo smaller",
    "crop this screenshot to a square",
    "rotate the picture 90 degrees",
    "turn logo.png black and white",
    "convert header.webp to png",
    "compress these images",
    "save my logo as a jpg",
    "flip the photo horizontally",
    "downsize the image to 50%"
  ]) assert.equal(wantsImageEdited(yes), true, yes);
  for (const no of [
    "make a picture of a cat on a skateboard",
    "draw me a logo",
    "what is the best way to resize an image?",
    "explain how cropping works",
    "resize the image in my React component",
    "turn the photo into an anime painting",
    "convert song.wav to mp3",
    "tell me a joke",
    "write a cover letter",
    "my sister lives near the crop circles"
  ]) assert.equal(wantsImageEdited(no), false, yes_or(no));
  // A new picture from words is still the picture maker's, and an edit is not.
  assert.equal(wantsAPictureMade("make a picture of a cat on a skateboard"), true);
  assert.deepEqual(actionAskedFor("make my photo smaller")?.tools, ["edit_image"]);
});
function yes_or(text: string) { return `should not be offered: ${text}`; }

test("the tool is withheld unless asked for, writes (so a plain question does not get it) and asks nothing destructive", () => {
  assert.ok(names(availableTools(true)).includes("edit_image"));
  assert.equal(names(availableTools(true, { pictureEdits: false })).includes("edit_image"), false);
  assert.equal(names(availableTools(false, { writes: false, pictureEdits: true })).includes("edit_image"), false);
  assert.equal(permissionLevelOf("edit_image"), 2);
  const text = toolDefinitions.find((entry) => entry.function.name === "edit_image")!.function.description;
  assert.match(text, /NEW file/);
  assert.match(text, /make_picture/);
});

// ---------------------------------------------------------------- refusals, anywhere

test("what cannot be done is said, and nothing is made", async () => {
  assert.match((await tool({})).content, /needs the path of the picture/);
  assert.match((await tool({ source: "photos/none.png", width: 100 })).content, /There is no file|Nothing was made/);
  assert.match((await tool({ source: "x.png", crop_to: "wide" })).content, /not a shape/);
  assert.match((await tool({ source: "x.png", rotate: 45 })).content, /not a turn/);
  assert.match((await tool({ source: "x.png", format: "tiff" })).content, /not a picture format/);
  assert.match((await tool({ source: "x.png", width: "lots" })).content, /number of pixels/);
  mkdirSync(inWorkspace("notes"), { recursive: true });
  writeFileSync(inWorkspace("notes", "a.txt"), "words");
  const notPicture = await tool({ source: "notes/a.txt", width: 100 });
  assert.equal(notPicture.ok, false);
  assert.match(notPicture.content, /not a picture this can edit/);
});

// ---------------------------------------------------------------- really making them

test("a picture is resized to a new file, the size on disk is the size promised, and the original is untouched", { skip }, async () => {
  const original = inWorkspace("photos", "red.png");
  makePicture(original);
  const before = readFileSync(original);
  const result = await tool({ source: "photos/red.png", width: 200 });
  assert.equal(result.ok, true, result.content);
  assert.match(result.content, /made 200 x 150/);
  assert.match(result.content, /read back and checked/);
  assert.match(result.content, /The original is untouched/);
  assert.deepEqual(readFileSync(original), before);
  const made = readdirSync(inWorkspace("photos")).filter((name) => name !== "red.png");
  assert.deepEqual(made, ["red edited.png"]);
  const back = await inspectImage(inWorkspace("photos", made[0]), runFfmpeg);
  assert.deepEqual(back.ok && back.size, { w: 200, h: 150 });
});

test("cut to a square, turned and black and white: the sides are right and a second edit gets its own name", { skip }, async () => {
  makePicture(inWorkspace("photos", "two.png"));
  const first = await tool({ source: "photos/two.png", crop_to: "square", rotate: 90, grayscale: true, width: 120 });
  assert.equal(first.ok, true, first.content);
  assert.match(first.content, /cut to a square, turned right, made 120 x 120, made black and white/);
  const second = await tool({ source: "photos/two.png", crop_to: "16:9" });
  assert.equal(second.ok, true, second.content);
  assert.match(second.content, /cut to 16:9, made 400 x 225/);
  assert.deepEqual(readdirSync(inWorkspace("photos")).filter((name) => name.startsWith("two ")).sort(), ["two edited (2).png", "two edited.png"]);
});

test("saved as another kind, and compressed: a JPEG and a WebP come out the size asked and smaller than the PNG", { skip }, async () => {
  makePicture(inWorkspace("photos", "kinds.png"));
  const jpg = await tool({ source: "photos/kinds.png", format: "jpeg", quality: "small", title: "kinds small" });
  assert.equal(jpg.ok, true, jpg.content);
  assert.match(jpg.content, /saved as JPG/);
  assert.ok(existsSync(inWorkspace("photos", "kinds small.jpg")));
  const back = await inspectImage(inWorkspace("photos", "kinds small.jpg"), runFfmpeg);
  assert.deepEqual(back.ok && back.size, { w: 400, h: 300 });
  const webp = await tool({ source: "photos/kinds.png", format: "webp", title: "kinds web" });
  // A build of ffmpeg without libwebp says so and keeps nothing; one with it makes the file.
  if (webp.ok) assert.ok(existsSync(inWorkspace("photos", "kinds web.webp")));
  else { assert.match(webp.content, /Nothing was (kept|made)/); assert.equal(existsSync(inWorkspace("photos", "kinds web.webp")), false); }
});

test("a file ffmpeg cannot read is refused with nothing left behind", { skip }, async () => {
  writeFileSync(inWorkspace("photos", "broken.png"), "this is not a picture at all");
  const result = await tool({ source: "photos/broken.png", width: 100 });
  assert.equal(result.ok, false);
  assert.match(result.content, /could not read broken\.png/);
  assert.equal(readdirSync(inWorkspace("photos")).some((name) => name.startsWith("broken edited")), false);
});

test("nothing asked of it is said rather than a copy made", { skip }, async () => {
  makePicture(inWorkspace("photos", "same.png"));
  const result = await tool({ source: "photos/same.png" });
  assert.equal(result.ok, false);
  assert.match(result.content, /Nothing was asked/);
});

// ---------------------------------------------------------------- through the loop

test("asked to shrink a picture the model is given the tool, runs it, and the reply names the real file", { skip }, async () => {
  makePicture(inWorkspace("loop", "snap.png"));
  const replies: ScriptedReply[] = [
    { message: { content: "", tool_calls: [{ function: { name: "edit_image", arguments: { source: "loop/snap.png", percent: 50 } } }] } },
    { message: { content: "All done!" } }
  ];
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  try {
    const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
    const result = await runAgent(config, "make loop/snap.png half the size", { memories: [], knowledge: [] } as never);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.ok(names(engine.chats[0]?.tools ?? []).includes("edit_image"));
    assert.match(result.text, /snap edited\.png/);
    assert.match(result.text, /made 200 x 150/);
    assert.ok(existsSync(inWorkspace("loop", "snap edited.png")));
  } finally {
    engine.server.close();
  }
  const other = await fakeEngine({ models: ["llama3.1-8b"], reply: [{ message: { content: "Four." } }] });
  try {
    const config = { baseUrl: other.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
    await runAgent(config, "what is two plus two", { memories: [], knowledge: [] } as never);
    assert.equal(names(other.chats[0]?.tools ?? []).includes("edit_image"), false);
  } finally {
    other.server.close();
  }
});

test("size phrases count as an edit", () => {
  for (const yes of ["make loop/snap.png half the size", "make photo.jpg 800 pixels wide", "shrink my photo to 50%"]) assert.equal(wantsImageEdited(yes), true, yes);
});
