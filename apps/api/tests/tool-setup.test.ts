import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpegAvailable, ffmpegHome, ffmpegProgram, ffmpegRunsPatiently, ffmpegSource, forgetFfmpegCheck, useFfmpegProbe } from "../src/services/ffmpegPath.js";
import { resetSetupForTests, setupJob, setupStatus, startSetup, type Hardware, type PinnedFile } from "../src/services/modelSetup.js";
import { defaultVoiceId, describeVoiceFile, installedVoices, piperStatus } from "../src/services/piperSpeech.js";
import {
  catalogueTool, espeakNgPart, ffmpegArchive, piperArchive, piperVoiceFiles, piperVoices, pictureReaderFile, toolCatalogue, toolStatuses, whisperArchive, whisperModel,
  type ToolDef
} from "../src/services/toolCatalog.js";
import { pictureDecoderName, pictureModelName, pictureProgramName } from "../src/services/pictureMaker.js";

// The voice, listening and video tools: that each is pinned to what its makers
// published, that it puts itself where the app already looks, that a tool
// already there is left alone, and that nothing is installed unless it checks out.

const gib = 1024 ** 3;
const smallPc: Hardware = { totalMemoryBytes: 8 * gib, cpuCores: 4, gpu: null };
const windows = process.platform === "win32";
const piperProgram = windows ? "piper.exe" : "piper";
const whisperProgram = windows ? "whisper-cli.exe" : "whisper-cli";
const ffmpegName = windows ? "ffmpeg.exe" : "ffmpeg";

type Roots = { piper: string; whisper: string; runtime: string; base: string };

const watched = ["VEXORA_PIPER_DIR", "VEXORA_PIPER_VOICE", "VEXORA_WHISPER_DIR", "TRHAI_RUNTIME_DIR", "TRHAI_FFMPEG_PATH", "TRHAI_PICTURE_PROGRAM", "PATH"] as const;

/**
 * Runs with the three places the tools live pointed at a fresh folder, and with
 * a PATH that has no ffmpeg in it, so what a test sees does not depend on what
 * this PC has installed. Everything is put back afterwards.
 */
async function inFreshPlaces<T>(run: (roots: Roots) => T | Promise<T>): Promise<T> {
  const base = mkdtempSync(path.join(tmpdir(), "trhai-tools-"));
  const roots: Roots = { base, piper: path.join(base, "piper"), whisper: path.join(base, "whisper"), runtime: path.join(base, "runtime") };
  const emptyBin = path.join(base, "emptybin");
  mkdirSync(emptyBin);
  const saved = Object.fromEntries(watched.map((key) => [key, process.env[key]]));
  process.env.VEXORA_PIPER_DIR = roots.piper;
  process.env.VEXORA_WHISPER_DIR = roots.whisper;
  process.env.TRHAI_RUNTIME_DIR = roots.runtime;
  process.env.PATH = emptyBin;
  delete process.env.TRHAI_FFMPEG_PATH;
  delete process.env.VEXORA_PIPER_VOICE;
  delete process.env.TRHAI_PICTURE_PROGRAM;
  forgetFfmpegCheck();
  try {
    return await run(roots);
  } finally {
    for (const key of watched) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    forgetFfmpegCheck();
  }
}

function put(file: string, content = "x"): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** Runs with the platform set to another one, for the lines only a PC that is not Windows reaches. */
function onPlatform<T>(platform: NodeJS.Platform, run: () => T): T {
  const real = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor;
  Object.defineProperty(process, "platform", { ...real, value: platform });
  try {
    return run();
  } finally {
    Object.defineProperty(process, "platform", real);
  }
}

/** Answers whether ffmpeg runs without starting one, whatever this PC has installed. */
const ffmpegAnswering = (status: number) => (() => ({ status, error: undefined })) as never;

const sum = (files: PinnedFile[]) => files.reduce((total, file) => total + file.sizeBytes, 0);

// ---------------------------------------------------------------- what is pinned

test("every tool download is pinned: https, a fixed release or commit, a size and a SHA-256", () => {
  const files = toolCatalogue.flatMap((tool) => tool.files);
  assert.equal(piperVoiceFiles.length, 10, "five voices, two files each");
  assert.equal(files.length, 1 + piperVoiceFiles.length + 2 + 1 + 5,
    "Piper and its voices, whisper.cpp and its model, ffmpeg, and stable-diffusion.cpp with its CUDA runtime, Z-Image, its decoder and a Qwen3 4B to read the words");
  for (const file of files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/, file.name);
    assert.ok(file.sizeBytes > 1_000, file.name);
    assert.match(
      file.url,
      /^https:\/\/(github\.com\/(rhasspy\/piper|ggml-org\/whisper\.cpp|GyanD\/codexffmpeg|leejet\/stable-diffusion\.cpp)\/releases\/download\/[^/]+\/|huggingface\.co\/(rhasspy\/piper-voices|jgkawell\/jarvis|ggerganov\/whisper\.cpp|leejet\/Z-Image-Turbo-GGUF|Comfy-Org\/Z-Image-Turbo|mradermacher\/Huihui-Qwen3-4B-Instruct-2507-abliterated-GGUF)\/resolve\/[0-9a-f]{40}\/)/,
      file.name
    );
  }
  // Each file is kept under the name its makers gave it, except the Jarvis voice's: they call it
  // jarvis-high, and the app reads a voice's speaker and quality from its file name. And the Qwen3 4B
  // that reads the words for pictures, kept under the name the chat copy has, which the picture maker finds.
  const renamed = files.filter((file) => !file.url.endsWith(`/${file.name}`));
  assert.deepEqual(renamed.map((file) => [file.name, file.url.split("/").pop()]), [
    ["en_GB-jarvis-high.onnx", "jarvis-high.onnx"],
    ["en_GB-jarvis-high.onnx.json", "jarvis-high.onnx.json"],
    ["qwen3-4b-instruct-2507-abliterated.gguf", "Huihui-Qwen3-4B-Instruct-2507-abliterated.Q4_K_M.gguf"]
  ]);
  assert.equal(new Set(files.map((file) => file.sha256)).size, files.length, "no two files share a fingerprint");
  assert.equal(new Set(files.map((file) => file.name)).size, files.length, "no two files are kept under one name");
  assert.deepEqual(toolCatalogue.map((tool) => tool.id), ["speech", "listening", "video", "pictures"]);
});

test("the voices: five, each with its two files and the licence its makers gave it, and only Cori plainly free", () => {
  assert.deepEqual(piperVoices.map((voice) => voice.label), ["Alan", "Cori", "Jarvis", "Ryan", "Amy"], "the app's own default first");
  assert.equal(piperVoices[0].id, defaultVoiceId);
  for (const voice of piperVoices) {
    // A voice is two files, and Piper cannot load one without the other.
    assert.deepEqual(voice.files.map((file) => file.name), [`${voice.id}.onnx`, `${voice.id}.onnx.json`], voice.id);
    // The id is a name the app can read a speaker from, and one whose gender it knows: the picker sorts on it.
    const described = describeVoiceFile(`${voice.id}.onnx`);
    assert.equal(described?.name, voice.label, voice.id);
    assert.ok(described?.gender, `${voice.id} has a known gender`);
    assert.ok(voice.license.name.length > 10 && voice.license.url.startsWith("https://"), voice.id);
  }
  // What is claimed for each is what its makers say, and no more.
  const licence = Object.fromEntries(piperVoices.map((voice) => [voice.label, voice.license]));
  assert.equal(licence.Cori.commercialUse, true);
  assert.match(licence.Cori.name, /public domain/i);
  assert.equal(licence.Ryan.commercialUse, false);
  assert.match(licence.Ryan.name, /NC/);
  assert.equal(licence.Alan.commercialUse, false);
  assert.match(licence.Alan.name, /all rights reserved/i);
  assert.equal(licence.Amy.commercialUse, false);
  assert.equal(licence.Jarvis.commercialUse, false);
  assert.match(licence.Jarvis.name, /fan-made/i);
  assert.deepEqual(piperVoices.filter((voice) => voice.license.commercialUse).map((voice) => voice.label), ["Cori"]);
});

test("the voice tool says it is not all free to use commercially, and lists each voice's licence; the others are free", () => {
  for (const tool of toolCatalogue) assert.equal(tool.license.commercialUse, tool.id !== "speech", tool.id);
  const speech = catalogueTool("speech") as ToolDef;
  assert.match(speech.license.name, /licence of its own/);
  // eSpeak NG, inside Piper's archive (KNOWN_ISSUES #14), then each voice.
  assert.deepEqual((speech.included ?? []).map((part) => part.label), [espeakNgPart.label, ...piperVoices.map((voice) => voice.label)]);
  assert.equal(espeakNgPart.license.name, "GPL 3");
  const shown = toolStatuses({ TRHAI_RUNTIME_DIR: path.join(tmpdir(), "trhai-nothing-here") } as NodeJS.ProcessEnv);
  assert.deepEqual(shown.map((tool) => tool.included.length), [6, 0, 0, 7], "the voice tool and the picture tool list their parts");
  const pictures = catalogueTool("pictures") as ToolDef;
  assert.ok((pictures.included ?? []).every((part) => part.license.commercialUse && part.license.url.startsWith("https://")), "every picture part is free to use");
});

test("the tools say what they are for, what they need, and what they cost to download", () => {
  for (const tool of toolCatalogue) {
    assert.ok(tool.label.length > 3 && tool.summary.length > 40 && tool.needs.length > 3, tool.id);
  }
  const total = sum(toolCatalogue.filter((tool) => tool.id !== "pictures").flatMap((tool) => tool.files));
  assert.ok(total > 700 * 1024 ** 2 && total < 800 * 1024 ** 2, `about 730 MB in all, not ${total} bytes`);
  // Pictures: 7.2 GB with its own reader, 4.8 GB when a Qwen3 4B is already installed to chat with.
  const pictures = sum((catalogueTool("pictures") as ToolDef).files);
  assert.ok(pictures > 7.0 * 1024 ** 3 && pictures < 7.3 * 1024 ** 3, `about 7.2 GB, not ${pictures} bytes`);
  // The summary names every voice, so what is offered is what is said.
  const speech = catalogueTool("speech") as ToolDef;
  for (const voice of piperVoices) assert.ok(speech.summary.includes(voice.label), voice.label);
});

// ---------------------------------------------------------------- what is on this PC

test("on a PC with none of them, each tool reports everything it would download", async () => {
  await inFreshPlaces(({ runtime }) => {
    const status = toolStatuses({ TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv);
    assert.deepEqual(status.map((tool) => [tool.id, tool.installed]), [["speech", false], ["listening", false], ["video", false], ["pictures", false]]);
    assert.equal(status[0].sizeBytes, sum([piperArchive, ...piperVoiceFiles]));
    assert.equal(status[1].sizeBytes, sum([whisperArchive, whisperModel]));
    assert.equal(status[2].sizeBytes, ffmpegArchive.sizeBytes);
    assert.equal(status[3].sizeBytes, sum(catalogueTool("pictures")!.files), "with no Qwen3 4B to chat with, its own reader too");
    // Pictures needs an NVIDIA card as well, which a test PC may not have.
    assert.ok(status.slice(0, 3).every((tool) => tool.supported === windows));
  });
});

test("Pictures uses the Qwen3 4B already installed to chat with, and fetches its own only when there is none", async () => {
  await inFreshPlaces(({ runtime }) => {
    const env = { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const pictures = catalogueTool("pictures") as ToolDef;
    const names = () => pictures.missing(env).map((file) => file.name);
    assert.deepEqual(names(), pictures.files.map((file) => file.name));
    // A Qwen3-VL folder (what a one-model install chats with) is not a reader.
    put(path.join(runtime, "models", "qwen3-vl-4b-abliterated", "model.gguf"));
    assert.ok(names().includes(pictureReaderFile.name));
    put(path.join(runtime, "models", "qwen3-4b-instruct-2507-abliterated.gguf"));
    assert.ok(!names().includes(pictureReaderFile.name), "the chat copy reads the words");
    const root = path.join(runtime, "tools", "pictures");
    put(path.join(root, pictureProgramName));
    put(path.join(root, "models", pictureModelName));
    assert.equal(pictures.installed(env), false, "not without the decoder");
    put(path.join(root, "models", pictureDecoderName));
    assert.deepEqual(names(), []);
    assert.equal(pictures.installed(env), true);
  });
});

test("Piper without a voice needs the voices, and a voice of a person's own works but does not stand in for them", async () => {
  await inFreshPlaces(({ piper, runtime }) => {
    const env = { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const speech = catalogueTool("speech") as ToolDef;
    put(path.join(piper, piperProgram));
    assert.deepEqual(speech.missing(env).map((file) => file.name), piperVoiceFiles.map((file) => file.name));
    assert.equal(speech.installed(env), false);
    // A voice's model without its companion json is not a voice Piper can load.
    put(path.join(piper, "en_US-john-medium.onnx"));
    assert.equal(speech.installed(env), false);
    put(path.join(piper, "en_US-john-medium.onnx.json"), "{}");
    assert.equal(speech.installed(env), true, "a voice the person put there themselves is a voice Piper can use");
    // It works, and the five that come with the tool are still to come.
    assert.deepEqual(speech.missing(env).map((file) => file.name), piperVoiceFiles.map((file) => file.name));
    const status = toolStatuses(env)[0];
    assert.equal(status.sizeBytes, 0, "nothing is needed for it to work");
    assert.equal(status.missingBytes, sum(piperVoiceFiles), "but the voices that come with it are still to fetch");
    for (const file of piperVoiceFiles) put(path.join(piper, file.name));
    assert.deepEqual(speech.missing(env), []);
    assert.equal(toolStatuses(env)[0].missingBytes, 0);
  });
});

test("a copy that had only Cori is brought up to the other four voices, and downloads nothing it already has", async () => {
  await inFreshPlaces(({ piper, runtime }) => {
    const env = { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const speech = catalogueTool("speech") as ToolDef;
    put(path.join(piper, piperProgram));
    const cori = piperVoices.find((voice) => voice.label === "Cori")!;
    for (const file of cori.files) put(path.join(piper, file.name));
    assert.equal(speech.installed(env), true);
    const others = piperVoices.filter((voice) => voice !== cori).flatMap((voice) => voice.files);
    assert.deepEqual(speech.missing(env).map((file) => file.name), others.map((file) => file.name));
    assert.equal(toolStatuses(env)[0].missingBytes, sum(others), "Cori's 114 MB is not asked for again");
  });
});

test("a voice that has its model but lost its json is short of the json alone", async () => {
  await inFreshPlaces(({ piper, runtime }) => {
    const env = { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    put(path.join(piper, piperProgram));
    for (const file of piperVoiceFiles) put(path.join(piper, file.name));
    const alan = piperVoices[0];
    rmSync(path.join(piper, alan.files[1].name));
    assert.deepEqual((catalogueTool("speech") as ToolDef).missing(env).map((file) => file.name), [alan.files[1].name]);
    assert.equal(installedVoices().some((voice) => voice.id === alan.id), false, "without its json Piper cannot load it, so it is not offered");
  });
});

test("whisper.cpp without a model needs only the model, wherever the zip put its program", async () => {
  await inFreshPlaces(({ whisper, runtime }) => {
    const env = { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const listening = catalogueTool("listening") as ToolDef;
    put(path.join(whisper, "Release", whisperProgram));
    assert.deepEqual(listening.missing(env).map((file) => file.name), [whisperModel.name]);
    put(path.join(whisper, "ggml-small.en.bin"));
    assert.equal(listening.installed(env), true, "any model it can use counts");
    assert.deepEqual(listening.missing(env), []);
  });
});

// ---------------------------------------------------------------- putting each in place

/** Stands in for unpacking an archive: writes the files the real one holds. */
function unpackingTo(files: Record<string, string>) {
  return (_archive: string, into: string) => {
    for (const [name, content] of Object.entries(files)) put(path.join(into, name), content);
  };
}

test("speech: Piper goes where the app looks for it, with its data, and the voice beside it", async () => {
  await inFreshPlaces(({ piper, base }) => {
    const downloads = path.join(base, "downloads", "tool-speech");
    put(path.join(downloads, piperArchive.name), "zip");
    for (const file of piperVoiceFiles) put(path.join(downloads, file.name), `voice ${file.name}`);
    const speech = catalogueTool("speech") as ToolDef;
    speech.place(downloads, process.env, unpackingTo({
      [`piper/${piperProgram}`]: "exe", "piper/espeak-ng-data/voices/en": "data", "piper/espeak-ng.dll": "dll"
    }));
    assert.ok(existsSync(path.join(piper, piperProgram)), "the program, not a piper folder inside piper");
    assert.ok(existsSync(path.join(piper, "espeak-ng-data", "voices", "en")), "its data files come with it");
    assert.equal(readFileSync(path.join(piper, "en_GB-cori-high.onnx"), "utf8"), "voice en_GB-cori-high.onnx");
    assert.ok(existsSync(path.join(piper, "en_GB-cori-high.onnx.json")));
    assert.equal(existsSync(path.join(downloads, "piper-unpacked")), false, "no unpacked copy is left behind");
    assert.equal(speech.installed(process.env), true);
    // All five are in place, each under the name the app reads its speaker from, and nothing is left to fetch.
    for (const file of piperVoiceFiles) assert.ok(existsSync(path.join(piper, file.name)), file.name);
    assert.deepEqual(speech.missing(process.env), []);
    assert.deepEqual(installedVoices().map((voice) => voice.id).sort(), piperVoices.map((voice) => voice.id).sort());
    // And with all of them to choose from, it speaks in the app's own default unless told otherwise.
    const status = piperStatus();
    assert.equal(status.available && status.voice.id, defaultVoiceId);
  });
});

test("speech: when Piper is already there, only the voice is added and Piper is not touched", async () => {
  await inFreshPlaces(({ piper, base }) => {
    put(path.join(piper, piperProgram), "the person's own piper");
    const downloads = path.join(base, "downloads", "tool-speech");
    for (const file of piperVoiceFiles) put(path.join(downloads, file.name), "v");
    (catalogueTool("speech") as ToolDef).place(downloads, process.env, () => { throw new Error("nothing should be unpacked"); });
    assert.equal(readFileSync(path.join(piper, piperProgram), "utf8"), "the person's own piper");
    assert.ok(existsSync(path.join(piper, "en_GB-cori-high.onnx")));
  });
});

test("speech: an archive with no Piper in it is refused with the reason", async () => {
  await inFreshPlaces(({ base }) => {
    const downloads = path.join(base, "downloads", "tool-speech");
    put(path.join(downloads, piperArchive.name), "zip");
    assert.throws(
      () => (catalogueTool("speech") as ToolDef).place(downloads, process.env, unpackingTo({ "readme.txt": "nothing useful" })),
      new RegExp(`no ${piperProgram.replace(".", "\\.")} in it`)
    );
  });
});

test("listening: whisper.cpp keeps the zip's own layout and the model sits beside it", async () => {
  await inFreshPlaces(({ whisper, base }) => {
    const downloads = path.join(base, "downloads", "tool-listening");
    put(path.join(downloads, whisperArchive.name), "zip");
    put(path.join(downloads, whisperModel.name), "model");
    const listening = catalogueTool("listening") as ToolDef;
    listening.place(downloads, process.env, unpackingTo({ [`Release/${whisperProgram}`]: "exe", "Release/whisper.dll": "dll" }));
    assert.ok(existsSync(path.join(whisper, "Release", whisperProgram)));
    assert.ok(existsSync(path.join(whisper, "Release", "whisper.dll")));
    assert.equal(readFileSync(path.join(whisper, "ggml-base.en.bin"), "utf8"), "model");
    assert.equal(listening.installed(process.env), true);
  });
});

test("video: only ffmpeg and its licence are kept, and the app then runs that ffmpeg", async () => {
  await inFreshPlaces(({ runtime, base }) => {
    const env = process.env;
    assert.equal(ffmpegSource(env), "path");
    assert.equal(ffmpegProgram(env), "ffmpeg");
    const downloads = path.join(base, "downloads", "tool-video");
    put(path.join(downloads, ffmpegArchive.name), "zip");
    (catalogueTool("video") as ToolDef).place(downloads, env, unpackingTo({
      [`ffmpeg-9.0.2-essentials_build/bin/${ffmpegName}`]: "ffmpeg",
      [`ffmpeg-9.0.2-essentials_build/bin/ffplay.exe`]: "not needed",
      [`ffmpeg-9.0.2-essentials_build/bin/ffprobe.exe`]: "not needed",
      "ffmpeg-9.0.2-essentials_build/LICENSE": "GPL",
      "ffmpeg-9.0.2-essentials_build/README.txt": "readme",
      "ffmpeg-9.0.2-essentials_build/doc/ffmpeg.html": "docs"
    }));
    const home = ffmpegHome(env);
    assert.equal(home, path.join(runtime, "tools", "ffmpeg"));
    assert.equal(readFileSync(path.join(home, "bin", ffmpegName), "utf8"), "ffmpeg");
    assert.ok(existsSync(path.join(home, "LICENSE")), "its licence travels with it");
    for (const unwanted of ["bin/ffplay.exe", "bin/ffprobe.exe", "doc"]) assert.equal(existsSync(path.join(home, unwanted)), false, unwanted);
    assert.equal(ffmpegSource(env), "installed");
    assert.equal(ffmpegProgram(env), path.join(home, "bin", ffmpegName));
  });
});

test("video: a file TRHAI_FFMPEG_PATH names wins, and one that does not exist is ignored", async () => {
  await inFreshPlaces(({ base, runtime }) => {
    const mine = path.join(base, "mine", ffmpegName);
    put(mine);
    put(path.join(runtime, "tools", "ffmpeg", "bin", ffmpegName));
    const env = { ...process.env, TRHAI_FFMPEG_PATH: mine } as NodeJS.ProcessEnv;
    assert.equal(ffmpegSource(env), "named");
    assert.equal(ffmpegProgram(env), mine);
    const gone = { ...process.env, TRHAI_FFMPEG_PATH: path.join(base, "not-there.exe") } as NodeJS.ProcessEnv;
    assert.equal(ffmpegSource(gone), "installed", "falls back to the app's own");
  });
});

test("whether ffmpeg runs is asked of the program that would run, and remembered for 30 seconds", () => {
  forgetFfmpegCheck();
  let asked = 0;
  const run = ((_program: string, args: string[]) => { asked += 1; return { status: 0, error: undefined, args }; }) as never;
  assert.equal(ffmpegAvailable({} as NodeJS.ProcessEnv, 1_000, run), true);
  assert.equal(ffmpegAvailable({} as NodeJS.ProcessEnv, 20_000, run), true);
  assert.equal(asked, 1, "the second question is answered from memory");
  assert.equal(ffmpegAvailable({} as NodeJS.ProcessEnv, 40_000, run), true);
  assert.equal(asked, 2, "after 30 seconds it is asked again");
  const failing = (() => ({ status: 1, error: undefined })) as never;
  forgetFfmpegCheck();
  assert.equal(ffmpegAvailable({} as NodeJS.ProcessEnv, 1_000, failing), false);
  const missing = (() => ({ status: null, error: new Error("ENOENT") })) as never;
  forgetFfmpegCheck();
  assert.equal(ffmpegAvailable({} as NodeJS.ProcessEnv, 1_000, missing), false);
  forgetFfmpegCheck();
});

test("a remembered answer belongs to the ffmpeg that gave it, so one installed afterwards is asked afresh", async () => {
  await inFreshPlaces(({ runtime }) => {
    const env = { ...process.env, TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const installed = path.join(ffmpegHome(env), "bin", ffmpegName);
    const asked: string[] = [];
    const run = ((program: string) => { asked.push(program); return { status: program === "ffmpeg" ? 1 : 0, error: undefined }; }) as never;
    assert.equal(ffmpegAvailable(env, 1_000, run), false, "nothing on the PATH runs");
    put(installed);
    assert.equal(ffmpegAvailable(env, 2_000, run), true, "the new one is asked, not told the old one's answer");
    assert.deepEqual(asked, ["ffmpeg", installed]);
  });
});

test("video: an ffmpeg that already runs counts as installed, and nothing is downloaded for it", async () => {
  await inFreshPlaces(() => {
    const video = catalogueTool("video") as ToolDef;
    try {
      useFfmpegProbe(ffmpegAnswering(0));
      assert.equal(video.installed(process.env), true);
      assert.deepEqual(video.missing(process.env), []);
      assert.equal(toolStatuses(process.env)[2].sizeBytes, 0);
      useFfmpegProbe(ffmpegAnswering(1));
      assert.equal(video.installed(process.env), false);
      assert.deepEqual(video.missing(process.env), [ffmpegArchive]);
    } finally {
      useFfmpegProbe();
    }
  });
});

test("video: placing ffmpeg makes the app ask again about the same file, not trust a 'no' it remembered", async () => {
  await inFreshPlaces(({ base }) => {
    const env = process.env;
    put(path.join(ffmpegHome(env), "bin", ffmpegName), "broken");
    let works = false;
    useFfmpegProbe((() => ({ status: works ? 0 : 1, error: undefined })) as never);
    try {
      const video = catalogueTool("video") as ToolDef;
      assert.equal(video.installed(env), false, "a broken copy is not installed, and the 'no' is remembered");
      const downloads = path.join(base, "downloads", "tool-video");
      put(path.join(downloads, ffmpegArchive.name), "zip");
      works = true;
      video.place(downloads, env, unpackingTo({ [`build/bin/${ffmpegName}`]: "good" }));
      assert.equal(video.installed(env), true, "the same path, asked again");
    } finally {
      useFfmpegProbe();
    }
  });
});

test("after installing, ffmpeg is asked again about starting, not given up on at the first slow start", async () => {
  // Found 2026-10-24: three installs in a row passed the check, the fourth said "unpacked, but AETHQORIN
  // still cannot use it", and the same file then started in a tenth of a second. Antivirus had it.
  await inFreshPlaces(async ({ runtime }) => {
    const env = { ...process.env, TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    const installed = path.join(ffmpegHome(env), "bin", ffmpegName);
    put(installed);
    const asked: Array<[string, number]> = [];
    let pauses = 0;
    const probe = async (program: string, timeoutMs: number) => { asked.push([program, timeoutMs]); return asked.length >= 3; };
    assert.equal(await ffmpegRunsPatiently(env, { probe, pause: async () => { pauses += 1; } }), true);
    assert.equal(asked.length, 3, "busy twice, then it started");
    assert.equal(pauses, 2, "a pause before each new try, and none after the one that worked");
    assert.deepEqual(asked.map(([program]) => program), [installed, installed, installed], "always the file just installed");
    assert.ok(asked.every(([, timeoutMs]) => timeoutMs >= 15_000), "a long wait for each try, not the few seconds the screens use");
  });
});

test("an ffmpeg that never starts is given up on after the tries, and one that starts at once is not asked twice", async () => {
  await inFreshPlaces(async () => {
    let asked = 0;
    let pauses = 0;
    const never = { attempts: 3, probe: async () => { asked += 1; return false; }, pause: async () => { pauses += 1; } };
    assert.equal(await ffmpegRunsPatiently(process.env, never), false);
    assert.deepEqual([asked, pauses], [3, 2], "three tries, a pause between them and none after the last");

    asked = 0;
    pauses = 0;
    const atOnce = { probe: async () => { asked += 1; return true; }, pause: async () => { pauses += 1; } };
    assert.equal(await ffmpegRunsPatiently(process.env, atOnce), true);
    assert.deepEqual([asked, pauses], [1, 0]);
  });
});

test("the 'no' remembered before ffmpeg was installed does not outlive the install", async () => {
  await inFreshPlaces(async ({ runtime }) => {
    const env = { ...process.env, TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv;
    put(path.join(ffmpegHome(env), "bin", ffmpegName));
    assert.equal(ffmpegAvailable(env, 1_000, ffmpegAnswering(1)), false, "remembered as 'no'");
    assert.equal(await ffmpegRunsPatiently(env, { probe: async () => true, pause: async () => {} }), true);
    assert.equal(ffmpegAvailable(env, 2_000, ffmpegAnswering(0)), true, "asked again, not told the remembered 'no'");
  });
});

// ---------------------------------------------------------------- the job

function pinned(name: string, content: Buffer): PinnedFile {
  return { name, url: `https://files.example/${name}`, sizeBytes: content.length, sha256: createHash("sha256").update(content).digest("hex") };
}

function server(files: Record<string, Buffer>) {
  return async (url: string) => {
    const body = files[url];
    return body ? new Response(new Uint8Array(body), { status: 200 }) : new Response("missing", { status: 404 });
  };
}

async function finished(): Promise<NonNullable<ReturnType<typeof setupJob>>> {
  for (let i = 0; i < 400; i += 1) {
    const job = setupJob();
    if (job && job.state !== "running") return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("setup did not finish");
}

/** A two-part tool whose parts land in `root`, standing in for the real ones. */
function twoPartTool(root: string, parts: Array<[string, Buffer]>, options: { placeFails?: boolean; neverUsable?: boolean } = {}): ToolDef {
  const files = parts.map(([name, content]) => pinned(name, content));
  const there = (file: PinnedFile) => existsSync(path.join(root, file.name));
  return {
    id: "speech", label: "Test voice", summary: "A stand-in for the voice, used only by the tests.", needs: "nothing",
    license: { name: "Test", url: "https://example.test/licence", commercialUse: true },
    files,
    missing: () => files.filter((file) => !there(file)),
    installed: () => !options.neverUsable && files.every(there),
    place(downloads) {
      if (options.placeFails) throw new Error("the archive had nothing in it");
      for (const file of files) {
        const from = path.join(downloads, file.name);
        if (existsSync(from)) put(path.join(root, file.name), readFileSync(from, "utf8"));
      }
    }
  };
}

const bodies = { a: Buffer.from("part A, exactly as published"), b: Buffer.from("part B, exactly as published") };
const served = { "https://files.example/a.bin": bodies.a, "https://files.example/b.bin": bodies.b };

test("setup installs a tool's files, checks each, places them, and does not restart the engine", async () => {
  resetSetupForTests();
  const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
  const root = path.join(base, "tool");
  const tool = twoPartTool(root, [["a.bin", bodies.a], ["b.bin", bodies.b]]);
  const restarts: number[] = [];
  const env = { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv;
  const started = startSetup({ tools: ["speech"] }, { env, hardware: smallPc, tools: [tool], fetcher: server(served) as never, restart: async () => { restarts.push(1); } });
  assert.ok(started.ok);
  assert.deepEqual(started.job.steps.map((step) => [step.kind, step.id, step.totalBytes]), [["tool", "speech", bodies.a.length + bodies.b.length]]);
  const job = await finished();
  assert.equal(job.state, "done", job.error ?? "");
  assert.equal(job.steps[0].state, "done");
  assert.equal(job.steps[0].doneBytes, job.steps[0].totalBytes);
  assert.equal(readFileSync(path.join(root, "a.bin"), "utf8"), "part A, exactly as published");
  assert.equal(existsSync(path.join(base, "runtime", "downloads", "tool-speech")), false, "the downloads are cleared away");
  assert.equal(restarts.length, 0, "a voice is no reason to restart the model engine");

  const again = startSetup({ tools: ["speech"] }, { env, hardware: smallPc, tools: [tool], fetcher: server(served) as never });
  assert.ok(again.ok);
  assert.equal(again.job.steps.length, 0, "a tool that is all there is left alone");
});

test("a tool with one part missing downloads only that part", async () => {
  resetSetupForTests();
  const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
  const root = path.join(base, "tool");
  put(path.join(root, "a.bin"), "already here");
  const tool = twoPartTool(root, [["a.bin", bodies.a], ["b.bin", bodies.b]]);
  const asked: string[] = [];
  const fetcher = async (url: string) => { asked.push(url); return new Response(new Uint8Array(served[url as keyof typeof served]), { status: 200 }); };
  const started = startSetup({ tools: ["speech"] }, { env: { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv, hardware: smallPc, tools: [tool], fetcher: fetcher as never });
  assert.ok(started.ok);
  assert.equal(started.job.steps[0].totalBytes, bodies.b.length);
  const job = await finished();
  assert.equal(job.state, "done", job.error ?? "");
  assert.deepEqual(asked, ["https://files.example/b.bin"]);
  assert.equal(readFileSync(path.join(root, "a.bin"), "utf8"), "already here", "what was there is not replaced");
});

test("a file that is not what its makers published stops the tool, and nothing is put in place", async () => {
  resetSetupForTests();
  const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
  const root = path.join(base, "tool");
  const tool = twoPartTool(root, [["a.bin", bodies.a], ["b.bin", bodies.b]]);
  // The same length, one letter changed: only the fingerprint can tell it is not what was published.
  const tampered = { ...served, "https://files.example/b.bin": Buffer.from(bodies.b.toString().replace("published", "pubIished")) };
  assert.equal(tampered["https://files.example/b.bin"].length, bodies.b.length);
  assert.ok(startSetup({ tools: ["speech"] }, { env: { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv, hardware: smallPc, tools: [tool], fetcher: server(tampered) as never }).ok);
  const job = await finished();
  assert.equal(job.state, "failed");
  assert.match(job.error ?? "", /b\.bin did not match/);
  assert.equal(job.steps[0].state, "failed");
  assert.equal(existsSync(path.join(root, "a.bin")), false);
  assert.equal(existsSync(path.join(root, "b.bin")), false);
});

test("an archive that cannot be placed, or that placed something AETHQORIN cannot use, says so", async () => {
  for (const [options, expected] of [
    [{ placeFails: true }, /had nothing in it/],
    [{ neverUsable: true }, /still cannot use it/]
  ] as const) {
    resetSetupForTests();
    const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
    const tool = twoPartTool(path.join(base, "tool"), [["a.bin", bodies.a], ["b.bin", bodies.b]], options);
    assert.ok(startSetup({ tools: ["speech"] }, { env: { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv, hardware: smallPc, tools: [tool], fetcher: server(served) as never }).ok);
    const job = await finished();
    assert.equal(job.state, "failed");
    assert.match(job.error ?? "", expected);
  }
});

test("the video tool is checked patiently after installing, and the others by what is on disk", () => {
  const [speech, listening, video] = toolCatalogue;
  assert.equal(typeof video.usable, "function", "a 100 MB program is the one antivirus holds up");
  assert.equal(speech.usable, undefined);
  assert.equal(listening.usable, undefined);
});

test("setup believes a tool's own patient answer about whether it can be used, over the quick one", async () => {
  for (const [usable, quick, outcome] of [[true, false, "done"], [false, true, "failed"]] as const) {
    resetSetupForTests();
    const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
    const plain = twoPartTool(path.join(base, "tool"), [["a.bin", bodies.a], ["b.bin", bodies.b]]);
    const tool: ToolDef = { ...plain, installed: () => quick, usable: async () => usable };
    assert.ok(startSetup({ tools: ["speech"] }, { env: { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv, hardware: smallPc, tools: [tool], fetcher: server(served) as never }).ok);
    const job = await finished();
    assert.equal(job.state, outcome, job.error ?? "");
    if (outcome === "failed") assert.match(job.error ?? "", /still cannot use it/);
  }
});

test("only tools it knows, and the engine and the tools can be installed in one setup", async () => {
  resetSetupForTests();
  const base = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
  const env = { TRHAI_RUNTIME_DIR: path.join(base, "runtime") } as NodeJS.ProcessEnv;
  const refused = startSetup({ tools: ["telepathy"] }, { env, hardware: smallPc });
  assert.equal(refused.ok, false);
  assert.match((refused as { error: string }).error, /Not a tool AETHQORIN can install: telepathy/);
  assert.equal(startSetup({ tools: ["speech"] }, { env, hardware: smallPc, tools: [] }).ok, false, "a tool the catalogue does not hold is refused");

  const engineZip = Buffer.from("engine zip");
  const engineFile = pinned("engine.zip", engineZip);
  const tool = twoPartTool(path.join(base, "tool"), [["a.bin", bodies.a], ["b.bin", bodies.b]]);
  const restarts: number[] = [];
  const started = startSetup({ engine: true, tools: ["speech"] }, {
    env, hardware: smallPc, tools: [tool],
    engineFiles: { cpu: [engineFile], "cuda-12.4": [engineFile], "cuda-13.4": [engineFile] },
    fetcher: server({ ...served, [engineFile.url]: engineZip }) as never,
    unzip: (_archive: string, into: string) => put(path.join(into, windows ? "llama-server.exe" : "llama-server"), "engine"),
    restart: async () => { restarts.push(1); }
  });
  assert.ok(started.ok);
  assert.deepEqual(started.job.steps.map((step) => step.kind), ["engine", "tool"]);
  const job = await finished();
  assert.equal(job.state, "done", job.error ?? "");
  assert.equal(restarts.length, 1, "the engine was restarted once, for the engine, not again for the tool");
});

test("the status shows nothing left to download for a tool that is installed, whatever files it lists", () => {
  const odd: ToolDef = { ...twoPartTool("unused", [["a.bin", bodies.a]]), installed: () => true, missing: () => [pinned("a.bin", bodies.a)] };
  assert.equal(toolStatuses({} as NodeJS.ProcessEnv, [odd])[0].sizeBytes, 0);
});

test("off Windows the tools are listed as not built for this PC, and a request to install one is refused", () => {
  resetSetupForTests();
  const runtime = mkdtempSync(path.join(tmpdir(), "trhai-toolsjob-"));
  // If the refusal ever failed, this must not reach the internet.
  const nowhere = (async () => new Response("no", { status: 404 })) as never;
  try {
    useFfmpegProbe(ffmpegAnswering(1));
    onPlatform("linux", () => {
      assert.ok(toolStatuses({ TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv).every((tool) => tool.supported === false));
      const refused = startSetup({ tools: ["speech"] }, { env: { TRHAI_RUNTIME_DIR: runtime } as NodeJS.ProcessEnv, hardware: smallPc, fetcher: nowhere });
      assert.equal(refused.ok, false);
      assert.match((refused as { error: string }).error, /built for Windows/);
    });
  } finally {
    useFfmpegProbe();
  }
});

test("the status the screens read lists the four tools beside the models", () => {
  resetSetupForTests();
  const status = setupStatus({ TRHAI_RUNTIME_DIR: path.join(tmpdir(), "trhai-nothing-here") } as NodeJS.ProcessEnv);
  assert.deepEqual(status.tools.map((tool) => tool.id), ["speech", "listening", "video", "pictures"]);
  for (const tool of status.tools) {
    assert.equal(typeof tool.installed, "boolean");
    assert.ok(tool.license.url.startsWith("https://"));
  }
  assert.equal(status.needsSetup, true, "tools are optional: only the engine and a model decide whether setup is needed");
});
