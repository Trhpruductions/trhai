// Making a picture from words, on this PC.
//
// The owner chose on 2026-11-16 that picture making is for everyone (KNOWN_ISSUES #6, DECISIONS #15),
// and on 2026-12-03 approved the engine and model: stable-diffusion.cpp (MIT), its `sd-cli` program,
// running Z-Image Turbo (Tongyi-MAI, Apache 2.0) quantised to Q4_K by stable-diffusion.cpp's own
// maintainer, with the FLUX image decoder it was trained with (Apache 2.0). Z-Image reads the words
// with Qwen3 4B. When a Qwen3 4B is already installed to chat with, that one is used, so the picture
// model costs one 3.9 GB file and a 335 MB one; otherwise the Pictures tool brings its own (2.5 GB).
//
// - One picture per run of sd-cli, which then exits. It never sits on the graphics card beside the
//   chat model: the chat model is let go of first (an 8 GB card holds one or the other), and the next
//   chat loads it again.
// - Each picture is a new file, named for what it shows, never written over another (madeFileNames).
// - Read back before it is called made: a PNG, the size asked for, and not one flat colour - a run that
//   went wrong on the card comes out black.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { claimNames, fileStem } from "./madeFileNames.js";
import { engineUrl, listEngineModels, runtimeDir, unloadEngineModel } from "./modelEngine.js";
import { politeOnCard } from "./gpuPriority.js";
import { lowerPriority } from "./politeProcess.js";

const windows = process.platform === "win32";

/** Where the picture engine and its model are kept. */
export function pictureRoot(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(runtimeDir(env), "tools", "pictures");
}

export const pictureProgramName = windows ? "sd-cli.exe" : "sd-cli";
export const pictureModelName = "z_image_turbo-Q4_K.gguf";
export const pictureDecoderName = "ae.safetensors";

/** The Qwen3 4B files that can read the words for the picture model, best first: the chat model AETHQORIN installs, then any other. */
const readerPattern = /^qwen3-4b.*\.gguf$/i;
const preferredReader = "qwen3-4b-instruct-2507-abliterated.gguf";

export type PictureEngine = {
  available: true;
  program: string;
  model: string;
  decoder: string;
  /** The Qwen3 4B that reads the words. */
  reader: string;
} | { available: false; reason: string };

// The reader found in a folder last time: looked at again by name, so the folder is not listed again.
const readersSeen = new Map<string, string>();

function firstReader(folder: string): string | null {
  const seen = readersSeen.get(folder);
  if (seen && existsSync(seen)) return seen;
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return null;
  }
  const readers = names.filter((name) => readerPattern.test(name) && !/mmproj/i.test(name));
  const chosen = readers.find((name) => name.toLowerCase() === preferredReader) ?? readers.sort()[0];
  if (!chosen) return null;
  readersSeen.set(folder, path.join(folder, chosen));
  return path.join(folder, chosen);
}

/** The name the Pictures tool keeps its own copy of the reader under, when no Qwen3 4B was installed to chat with. */
export const pictureReaderName = preferredReader;

/**
 * The Qwen3 4B text model that reads the words: the Pictures tool's own copy, else the chat one.
 * Only a plain text Qwen3 4B - the Qwen3-VL 4B that a one-model install chats with failed as the reader
 * on 2026-12-03 (run with a game holding most of the memory, so not yet proven either way).
 */
export function pictureReader(env: NodeJS.ProcessEnv = process.env): string | null {
  const own = path.join(pictureRoot(env), "models");
  const chat = path.join(runtimeDir(env), "models");
  // The usual file is asked for by name first. Listing a folder can wait half a minute on a spinning disk
  // that is loading a model, and this is asked on the service's one thread: everything stopped meanwhile.
  for (const folder of [own, chat]) {
    const usual = path.join(folder, preferredReader);
    if (existsSync(usual)) return usual;
  }
  return firstReader(own) ?? firstReader(chat);
}

/** Whether pictures can be made here, and with what. */
export function pictureEngine(env: NodeJS.ProcessEnv = process.env): PictureEngine {
  const root = pictureRoot(env);
  const program = env.TRHAI_PICTURE_PROGRAM?.trim() || path.join(root, pictureProgramName);
  const model = path.join(root, "models", pictureModelName);
  const decoder = path.join(root, "models", pictureDecoderName);
  if (!existsSync(program) || !existsSync(model) || !existsSync(decoder)) {
    return { available: false, reason: "Picture making is not installed (Settings, Engine and models installs it)." };
  }
  const reader = pictureReader(env);
  if (!reader) {
    return { available: false, reason: "Picture making needs the Qwen3 4B model to read the words, and it is not installed (Settings, Engine and models)." };
  }
  return { available: true, program, model, decoder, reader };
}

// ---------------------------------------------------------------- reading a PNG back

export type PngLook = { ok: true; width: number; height: number; spread: number } | { ok: false; reason: string };

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * What a PNG is: its size, and how far its colours spread (the standard deviation of its samples,
 * 0 to about 128). A picture of anything is well above 10; one flat colour is 0.
 */
export function lookAtPng(buffer: Buffer): PngLook {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(pngSignature)) return { ok: false, reason: "it is not a PNG" };
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colourType = -1;
  const data: Buffer[] = [];
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (body.length < length) return { ok: false, reason: "it ends part way through" };
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colourType = body[9];
    } else if (type === "IDAT") {
      data.push(body);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height || data.length === 0) return { ok: false, reason: "it has no picture in it" };
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[colourType];
  if (bitDepth !== 8 || !channels) return { ok: true, width, height, spread: 64 };
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(data));
  } catch {
    return { ok: false, reason: "its picture data is damaged" };
  }
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return { ok: false, reason: "it is cut short" };
  // Undo the row filters, then measure the spread of the colour samples (not alpha).
  const previous = Buffer.alloc(stride);
  const row = Buffer.alloc(stride);
  let count = 0;
  let sum = 0;
  let squares = 0;
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[start + 1 + x];
      const left = x >= channels ? row[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let out: number;
      switch (filter) {
        case 1: out = value + left; break;
        case 2: out = value + up; break;
        case 3: out = value + ((left + up) >> 1); break;
        case 4: {
          const guess = left + up - upLeft;
          const toLeft = Math.abs(guess - left);
          const toUp = Math.abs(guess - up);
          const toUpLeft = Math.abs(guess - upLeft);
          out = value + (toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft);
          break;
        }
        default: out = value;
      }
      row[x] = out & 0xff;
    }
    // Every fourth row is enough to tell a picture from a flat colour.
    if (y % 4 === 0) {
      for (let x = 0; x < stride; x += 1) {
        if (channels === 4 && x % 4 === 3) continue;
        if (channels === 2 && x % 2 === 1) continue;
        sum += row[x];
        squares += row[x] * row[x];
        count += 1;
      }
    }
    row.copy(previous);
  }
  const mean = count ? sum / count : 0;
  const spread = count ? Math.sqrt(Math.max(0, squares / count - mean * mean)) : 0;
  return { ok: true, width, height, spread };
}

// ---------------------------------------------------------------- making one

export type PictureRequest = {
  /** What the picture shows, in words. */
  prompt: string;
  width?: number;
  height?: number;
  title?: string;
  /** The same seed and words make the same picture again. */
  seed?: number;
};

export type MadePicture = { name: string; path: string; bytes: number; width: number; height: number; seed: number; seconds: number };
export type PictureResult = { ok: true; file: MadePicture } | { ok: false; reason: string };

export type RunPicture = (program: string, args: string[], options: { timeoutMs: number; cancel?: AbortSignal }) => Promise<{
  code: number | null; output: string; timedOut: boolean; stopped: boolean; spawnError?: string;
}>;

export const runPictureProgram: RunPicture = (program, args, { timeoutMs, cancel }) => new Promise((resolve) => {
  let output = "";
  let timedOut = false;
  let stopped = false;
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(program, args, { windowsHide: true, cwd: path.dirname(program), stdio: ["ignore", "pipe", "pipe"] });
    lowerPriority(child.pid);
    politeOnCard(child.pid);
  } catch (error) {
    resolve({ code: null, output: "", timedOut: false, stopped: false, spawnError: error instanceof Error ? error.message : String(error) });
    return;
  }
  // Only the end of what it says is kept: it reports each step, and the last lines say why it stopped.
  const keep = (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-8000); };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  const end = () => { try { child.kill(); } catch { /* already gone */ } };
  const timer = setTimeout(() => { timedOut = true; end(); }, timeoutMs);
  const onStop = () => { stopped = true; end(); };
  cancel?.addEventListener("abort", onStop, { once: true });
  child.on("error", (error) => {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onStop);
    resolve({ code: null, output, timedOut, stopped, spawnError: error.message });
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onStop);
    resolve({ code, output, timedOut, stopped });
  });
});

/** Lets go of every chat model the engine has loaded, so the picture has the graphics card to itself. */
export async function freeTheCard(baseUrl: string = engineUrl()): Promise<void> {
  let models: Awaited<ReturnType<typeof listEngineModels>>;
  try {
    models = await listEngineModels(baseUrl);
  } catch {
    return; // No engine running: nothing holds the card.
  }
  for (const model of models.filter((entry) => entry.status === "loaded" || entry.status === "loading")) {
    await unloadEngineModel(baseUrl, model.id);
  }
}

export type PictureOptions = {
  engine?: () => PictureEngine;
  run?: RunPicture;
  freeCard?: () => Promise<void>;
  cancel?: AbortSignal;
  /** For a test: the seed when none was asked for. */
  randomSeed?: () => number;
  timeoutMs?: number;
};

export const longestPrompt = 2000;
export const pictureSizes = { smallest: 256, largest: 1536, usual: 1024 };
/** Z-Image Turbo is made to finish in eight steps, without guidance. */
const steps = 8;

/** A side in pixels, as the picture model needs it: a multiple of 64, within what it can make. */
export function pictureSide(asked: number | undefined): { ok: true; pixels: number } | { ok: false; reason: string } {
  if (asked === undefined) return { ok: true, pixels: pictureSizes.usual };
  if (!Number.isFinite(asked) || asked < pictureSizes.smallest || asked > pictureSizes.largest) {
    return { ok: false, reason: `A picture can be ${pictureSizes.smallest} to ${pictureSizes.largest} pixels on each side.` };
  }
  return { ok: true, pixels: Math.round(asked / 64) * 64 };
}

/** The first few words, for a name. */
function firstWords(text: string): string {
  return text.replace(/[^\p{L}\p{N}\s'-]+/gu, " ").split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
}

/** The last line sd-cli wrote that says what went wrong, for the reason. */
function lastComplaint(output: string): string | null {
  const lines = output.split(/\r?\n/).map((line) => line.replace(/\x1b\[[0-9;]*m/g, "").trim()).filter(Boolean);
  const errorLine = [...lines].reverse().find((line) => /\b(?:error|failed|cannot|could not|out of memory)\b/i.test(line));
  return (errorLine ?? lines[lines.length - 1] ?? null)?.slice(0, 240) ?? null;
}

/** Make a picture of `request.prompt` in `directory`, and say what was made. */
export async function makePicture(request: PictureRequest, directory: string, options: PictureOptions = {}): Promise<PictureResult> {
  const engine = (options.engine ?? pictureEngine)();
  if (!engine.available) return { ok: false, reason: engine.reason };
  const prompt = (request.prompt ?? "").trim();
  if (!prompt) return { ok: false, reason: "There were no words to make a picture from." };
  if (prompt.length > longestPrompt) return { ok: false, reason: `The description is ${prompt.length.toLocaleString("en-US")} letters; up to ${longestPrompt.toLocaleString("en-US")} can be used.` };
  const width = pictureSide(request.width);
  if (!width.ok) return { ok: false, reason: width.reason };
  const height = pictureSide(request.height);
  if (!height.ok) return { ok: false, reason: height.reason };
  const seed = Number.isInteger(request.seed) && (request.seed as number) >= 0
    ? request.seed as number
    : (options.randomSeed ?? (() => Math.floor(Math.random() * 2_147_483_647)))();

  try {
    mkdirSync(directory, { recursive: true });
  } catch (error) {
    return { ok: false, reason: `The folder could not be made: ${error instanceof Error ? error.message : String(error)}.` };
  }
  let claimed: ReturnType<typeof claimNames<"png">>;
  try {
    claimed = claimNames(directory, fileStem(request.title?.trim() || firstWords(prompt), "Picture"), ["png"]);
  } catch (error) {
    return { ok: false, reason: `Nothing could be written in that folder: ${error instanceof Error ? error.message : String(error)}.` };
  }
  if (!claimed) return { ok: false, reason: "There are too many files with that name already." };
  const file = claimed.files.get("png") as string;
  const giveUp = (reason: string): PictureResult => {
    try { rmSync(file, { force: true }); } catch { /* an empty claim is not worth a second failure */ }
    return { ok: false, reason };
  };

  await (options.freeCard ?? (() => freeTheCard()))();
  if (options.cancel?.aborted) return giveUp("Stopped before the picture was begun.");

  const args = [
    "--diffusion-model", engine.model,
    "--vae", engine.decoder,
    "--llm", engine.reader,
    "-p", prompt,
    "--cfg-scale", "1.0",
    "--steps", String(steps),
    "-W", String(width.pixels),
    "-H", String(height.pixels),
    "-s", String(seed),
    // The words are read, then the picture is made, then decoded: each part goes to the card when
    // it is needed and leaves it after, so an 8 GB card holds them all.
    "--offload-to-cpu",
    "-o", file
  ];
  const started = Date.now();
  const result = await (options.run ?? runPictureProgram)(engine.program, args, { timeoutMs: options.timeoutMs ?? 10 * 60_000, cancel: options.cancel });
  const seconds = (Date.now() - started) / 1000;
  if (result.stopped) return giveUp("Stopped before the picture was finished.");
  if (result.spawnError) return giveUp(`The picture engine could not be started: ${result.spawnError}.`);
  if (result.timedOut) return giveUp("The picture took more than ten minutes, so it was stopped. The graphics card may be busy with another program.");
  if (result.code !== 0) {
    const complaint = lastComplaint(result.output);
    return giveUp(`The picture engine stopped with an error${complaint ? `: ${complaint}` : ""}.`);
  }

  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    return giveUp(`The picture engine finished, but no picture could be read back (${error instanceof Error ? error.message : String(error)}).`);
  }
  // The name was claimed with an empty file: still empty, the engine wrote nothing there.
  if (bytes.length === 0) return giveUp("The picture engine finished, but no picture was written.");
  const look = lookAtPng(bytes);
  if (!look.ok) return giveUp(`The picture engine made a file, but ${look.reason}, so it was removed.`);
  if (look.width !== width.pixels || look.height !== height.pixels) {
    return giveUp(`The picture came out ${look.width} by ${look.height}, not the ${width.pixels} by ${height.pixels} asked for, so it was removed.`);
  }
  if (look.spread < 4) return giveUp("The picture came out as one flat colour - something went wrong on the graphics card - so it was removed.");
  let size = bytes.length;
  try { size = statSync(file).size; } catch { /* the buffer's length is the size */ }
  return { ok: true, file: { name: path.basename(file), path: file, bytes: size, width: look.width, height: look.height, seed, seconds } };
}

const mebibytes = (bytes: number): string => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** What to tell the person, from what was made: the file by where it is. */
export function describeMadePicture(result: PictureResult, show: (absolute: string) => string = (absolute) => absolute): string {
  if (!result.ok) return `${result.reason} Nothing was made.`;
  const { file } = result;
  return [
    `Made a ${file.width} by ${file.height} picture in ${Math.round(file.seconds)} seconds, read back and checked (${mebibytes(file.bytes)}, seed ${file.seed}). It is saved here:`,
    `- ${show(file.path)} (PNG picture, ${file.width} by ${file.height})`
  ].join("\n");
}
