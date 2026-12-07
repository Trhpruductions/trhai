import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "../src/services/politeProcess.js";

// The owner: "make sure not to lag my pc out or any other devices out when the app is being used".
// Every heavy program the app starts runs below normal priority (politeProcess.ts).

const services = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "services");

// Each file that starts heavy work, and how many heavy programs it starts. A new one added to a file
// without lowering its priority makes this fail; so does one whose priority line is taken away.
const heavy: Record<string, number> = {
  "modelEngine.ts": 1, // the model engine
  "pictureMaker.ts": 1, // stable-diffusion.cpp
  "frameRenderer.ts": 1, // the frame renderer (thousands of frames for a video)
  "videoRender.ts": 1, // ffmpeg encoding a narrated video
  "mediaConverter.ts": 1, // ffmpeg converting a recording
  "musicVideo.ts": 2, // ffmpeg decoding and drawing a music video
  "lyricTranscribe.ts": 1, // whisper on a song
  "whisperTranscribe.ts": 1, // whisper on the microphone
  "piperSpeech.ts": 1, // Piper speaking
  "testRunner.ts": 1, // a project's tests
  "commandRunner.ts": 1 // a command the assistant runs: a build, an install
};

test("every heavy program the app starts has its priority lowered", () => {
  for (const [file, programs] of Object.entries(heavy)) {
    const source = readFileSync(path.join(services, file), "utf8");
    const lowered = source.match(/lowerPriority\((?:started|child)\.pid\)/g)?.length ?? 0;
    assert.ok(lowered >= programs, `${file} starts ${programs} heavy program(s) but lowers the priority of ${lowered}`);
  }
});

// What draws on the graphics card is also put below normal there (gpuPriority.ts).
const onCard: Record<string, number> = {
  "modelEngine.ts": 1, // the model engine and each model process it starts
  "pictureMaker.ts": 1, // stable-diffusion.cpp's CUDA build
  "frameRenderer.ts": 1 // Electron drawing a video's frames
};

test("every program that draws on the graphics card is put below normal there too", () => {
  for (const [file, programs] of Object.entries(onCard)) {
    const source = readFileSync(path.join(services, file), "utf8");
    const lowered = source.match(/politeOnCard\((?:started|child)\.pid\)/g)?.length ?? 0;
    assert.ok(lowered >= programs, `${file} starts ${programs} program(s) that draw on the card but lowers ${lowered}`);
  }
});

test("below normal is asked for, and a refusal never fails the job", () => {
  const asked: Array<[number, number]> = [];
  assert.equal(lowerPriority(77, (pid, priority) => { asked.push([pid, priority]); }), true);
  assert.deepEqual(asked, [[77, os.constants.priority.PRIORITY_BELOW_NORMAL]]);
  assert.equal(lowerPriority(undefined, () => { throw new Error("not asked"); }), false);
  assert.equal(lowerPriority(77, () => { throw new Error("access denied"); }), false);
});

test("a real process is put below normal", { skip: process.platform !== "win32" && "Windows priority classes" }, async () => {
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { windowsHide: true, stdio: "ignore" });
  try {
    assert.equal(lowerPriority(child.pid), true);
    assert.equal(os.getPriority(child.pid), os.constants.priority.PRIORITY_BELOW_NORMAL);
  } finally {
    child.kill();
  }
});
