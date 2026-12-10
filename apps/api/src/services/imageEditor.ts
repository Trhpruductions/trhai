import { mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { ffmpegAvailable } from "./ffmpegPath.js";
import { claimNames, fileStem } from "./madeFileNames.js";
import { runFfmpeg, type RunFfmpeg } from "./mediaConverter.js";

// Editing a picture the person already has, on this PC, with ffmpeg: make it smaller or a given
// size, cut it to a shape (square, 16:9 ...), turn or flip it, make it black and white, or save it as
// another kind of picture. The same promises as convert_media:
//
//  - what it makes is a NEW file, never one that is there, and the original is untouched;
//  - it is read back - ffmpeg is asked what is in the file it wrote - and the size is checked against
//    the size it should be, so a file that is not what was meant is removed or flagged, not handed over;
//  - nothing goes through a shell: ffmpeg gets a list of arguments and local files only.
//
// The sums (what size comes out of a crop, a turn and a resize) are done here, in plain numbers, so the
// answer is checked against them rather than trusted to the filter.

export type ImageFormat = "png" | "jpg" | "webp";
export type ImageQuality = "small" | "normal" | "high";

export const imageFormatList: ImageFormat[] = ["png", "jpg", "webp"];

/** The file endings of what can be edited. A GIF is read as its first picture. */
export const imageSourceEndings = [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff"] as const;

const formatAliases: Record<string, ImageFormat> = { jpeg: "jpg", jpe: "jpg" };

export type ParsedImageFormat = { ok: true; format: ImageFormat | undefined } | { ok: false; reason: string };

/** "png", ".JPEG" and "jpg" are formats; nothing given means keep the original's kind. */
export function parseImageFormat(value: unknown): ParsedImageFormat {
  if (value === undefined || value === null || value === "") return { ok: true, format: undefined };
  const word = typeof value === "string" ? value.trim().toLowerCase().replace(/^\./, "") : "";
  const format = (formatAliases[word] ?? word) as ImageFormat;
  if (imageFormatList.includes(format)) return { ok: true, format };
  return { ok: false, reason: `"${typeof value === "string" ? value.trim().slice(0, 30) : String(value)}" is not a picture format this can make. It can make ${imageFormatList.join(", ")}.` };
}

export type Turn = { quarter: 0 | 1 | 2 | 3; flipAcross: boolean; flipDown: boolean };

/** "90", "right", "left", "180", "flip" (left to right) or "flip vertical": the turn that was asked for. */
export function parseTurn(rotate: unknown, flip: unknown): { ok: true; turn: Turn } | { ok: false; reason: string } {
  const turn: Turn = { quarter: 0, flipAcross: false, flipDown: false };
  if (rotate !== undefined && rotate !== null && rotate !== "" && rotate !== 0) {
    const word = String(rotate).trim().toLowerCase().replace(/\s*(?:degrees?|deg|°)$/, "");
    if (word === "90" || word === "right" || word === "clockwise" || word === "cw" || word === "-270" || word === "270ccw") turn.quarter = 1;
    else if (word === "180" || word === "-180" || word === "half" || word === "upside down") turn.quarter = 2;
    else if (word === "270" || word === "-90" || word === "left" || word === "counterclockwise" || word === "anticlockwise" || word === "ccw") turn.quarter = 3;
    else if (word !== "0") return { ok: false, reason: `"${String(rotate).slice(0, 20)}" is not a turn this can make: 90 (clockwise), 180 or 270 (that is, 90 anticlockwise).` };
  }
  if (flip !== undefined && flip !== null && flip !== "" && flip !== false) {
    const word = String(flip).trim().toLowerCase();
    if (/^(?:true|yes|h|horizontal(?:ly)?|mirror|left[- ]?right|across)$/.test(word)) turn.flipAcross = true;
    else if (/^(?:v|vertical(?:ly)?|up[- ]?down|down)$/.test(word)) turn.flipDown = true;
    else if (/^(?:both)$/.test(word)) { turn.flipAcross = true; turn.flipDown = true; }
    else return { ok: false, reason: `"${String(flip).slice(0, 20)}" is not a flip this can make: horizontal (mirror) or vertical.` };
  }
  return { ok: true, turn };
}

export type Shape = { w: number; h: number };

/** "square", "1:1", "16:9", "4x5" as a shape (width to height), or an error saying what is understood. */
export function parseShape(value: unknown): { ok: true; shape: Shape | undefined } | { ok: false; reason: string } {
  if (value === undefined || value === null || value === "") return { ok: true, shape: undefined };
  const text = String(value).trim().toLowerCase();
  if (text === "square") return { ok: true, shape: { w: 1, h: 1 } };
  const match = /^(\d{1,3}(?:\.\d+)?)\s*[:x/]\s*(\d{1,3}(?:\.\d+)?)$/.exec(text);
  if (match && Number(match[1]) > 0 && Number(match[2]) > 0) return { ok: true, shape: { w: Number(match[1]), h: Number(match[2]) } };
  return { ok: false, reason: `"${text.slice(0, 20)}" is not a shape to crop to: say square, or width:height like 16:9 or 4:5.` };
}

export const smallestSide = 16;
export const largestSide = 8192;

export type ImageEdit = {
  /** A new width in pixels. With only one of width and height given, the other follows, keeping the shape. */
  width?: number;
  height?: number;
  /** Make it this fraction of its size, as a percentage (50 = half). Instead of width and height. */
  percent?: number;
  /** Cut it, from the middle, to this shape before anything else. */
  cropTo?: Shape;
  turn: Turn;
  grayscale: boolean;
  /** The format to save as; left out, the original's own. */
  format?: ImageFormat;
  quality: ImageQuality;
};

export function parseImageQuality(value: unknown): ImageQuality {
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (/^(?:small|smaller|low|compact|compress(?:ed)?|tiny)$/.test(word)) return "small";
  if (/^(?:high|best|max|maximum|lossless|top)$/.test(word)) return "high";
  return "normal";
}

/** What is left after cutting to a shape, from the middle: the biggest part of the picture with that shape. */
export function croppedSize(source: Shape, shape: Shape): Shape {
  const wanted = shape.w / shape.h;
  const have = source.w / source.h;
  if (Math.abs(wanted - have) < 1e-6) return { ...source };
  if (have > wanted) return { w: Math.max(1, Math.floor(source.h * wanted)), h: source.h };
  return { w: source.w, h: Math.max(1, Math.floor(source.w / wanted)) };
}

export type SizePlan = { ok: true; size: Shape; changed: boolean } | { ok: false; reason: string };

/** The size that comes out, worked from the size that goes in: cut, then turned, then resized. */
export function planSize(source: Shape, edit: ImageEdit): SizePlan {
  let size = edit.cropTo ? croppedSize(source, edit.cropTo) : { ...source };
  if (edit.turn.quarter % 2 === 1) size = { w: size.h, h: size.w };
  const afterTurn = { ...size };
  if (edit.percent !== undefined) {
    if (!(edit.percent >= 1 && edit.percent <= 1000)) return { ok: false, reason: "percent is how big to make it, from 1 to 1000 (50 is half the size)." };
    size = { w: Math.max(1, Math.round((size.w * edit.percent) / 100)), h: Math.max(1, Math.round((size.h * edit.percent) / 100)) };
  } else if (edit.width !== undefined && edit.height !== undefined) {
    size = { w: edit.width, h: edit.height };
  } else if (edit.width !== undefined) {
    size = { w: edit.width, h: Math.max(1, Math.round((size.h * edit.width) / size.w)) };
  } else if (edit.height !== undefined) {
    size = { w: Math.max(1, Math.round((size.w * edit.height) / size.h)), h: edit.height };
  }
  if (size.w < smallestSide || size.h < smallestSide) return { ok: false, reason: `That would be ${size.w} x ${size.h} pixels; a picture is at least ${smallestSide} on each side.` };
  if (size.w > largestSide || size.h > largestSide) return { ok: false, reason: `That would be ${size.w} x ${size.h} pixels; the most this makes is ${largestSide} on a side.` };
  const changed = size.w !== source.w || size.h !== source.h || edit.turn.quarter !== 0 || edit.turn.flipAcross || edit.turn.flipDown || afterTurn.w !== source.w;
  return { ok: true, size, changed };
}

/** The filter chain ffmpeg is given, in the order the sums above assume. */
export function filterChain(source: Shape, edit: ImageEdit, size: Shape): string {
  const filters: string[] = [];
  if (edit.cropTo) {
    const cut = croppedSize(source, edit.cropTo);
    if (cut.w !== source.w || cut.h !== source.h) filters.push(`crop=${cut.w}:${cut.h}`);
  }
  for (let i = 0; i < edit.turn.quarter; i += 1) filters.push("transpose=1");
  if (edit.turn.flipAcross) filters.push("hflip");
  if (edit.turn.flipDown) filters.push("vflip");
  filters.push(`scale=${size.w}:${size.h}:flags=lanczos`);
  if (edit.grayscale) filters.push("format=gray", "format=rgb24");
  return filters.join(",");
}

const jpegQuality: Record<ImageQuality, string> = { small: "9", normal: "4", high: "2" };
const webpQuality: Record<ImageQuality, string> = { small: "55", normal: "80", high: "95" };

export type EditPlan = { source: string; output: string; format: ImageFormat; edit: ImageEdit; sourceSize: Shape; size: Shape };

/** The arguments ffmpeg is run with, as a list. Local files only; one picture out. */
export function imageArgs(plan: EditPlan): string[] {
  const chain = filterChain(plan.sourceSize, plan.edit, plan.size);
  const args = ["-nostdin", "-hide_banner", "-v", "error", "-protocol_whitelist", "file", "-i", plan.source, "-frames:v", "1", "-vf"];
  if (plan.format === "jpg") {
    // A JPEG has no see-through: the picture is flattened onto white rather than black.
    args.push(`${chain},format=yuvj420p`, "-c:v", "mjpeg", "-q:v", jpegQuality[plan.edit.quality]);
  } else if (plan.format === "webp") {
    args.push(chain, "-c:v", "libwebp", "-quality", webpQuality[plan.edit.quality]);
  } else {
    args.push(chain, "-c:v", "png", "-compression_level", plan.edit.quality === "small" ? "9" : "6");
  }
  args.push("-update", "1", "-y", plan.output);
  return args;
}

export type ImageProbe = { ok: true; size: Shape } | { ok: false; reason: string };

/** What `ffmpeg -i picture` says about a picture: how many pixels wide and high. */
export function parseImageProbe(stderr: string): ImageProbe {
  const line = stderr.split(/\r?\n/).find((entry) => /^\s*Stream #\d+:\d+.*: Video:/.test(entry));
  const dims = line ? /\b(\d{2,5})x(\d{2,5})\b/.exec(line.replace(/\b0x[0-9a-f]+\b/gi, "")) : null;
  if (!line || !dims) {
    const lines = stderr.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean);
    const reason = lines.filter((entry) => !/^(?:ffmpeg version|built with|configuration:|lib\w+\s)/i.test(entry)).slice(-1)[0] ?? "it could not be opened";
    return { ok: false, reason: reason.slice(0, 200) };
  }
  return { ok: true, size: { w: Number(dims[1]), h: Number(dims[2]) } };
}

export async function inspectImage(file: string, run: RunFfmpeg): Promise<ImageProbe> {
  const result = await run(["-hide_banner", "-protocol_whitelist", "file", "-i", file], { timeoutMs: 30_000 });
  if (result.spawnError) return { ok: false, reason: result.spawnError };
  if (result.timedOut) return { ok: false, reason: "ffmpeg took too long to look at it" };
  return parseImageProbe(result.stderr);
}

export type ImageRequest = {
  /** The picture to edit, as an absolute path the caller has already checked it may read. */
  source: string;
  edit: ImageEdit;
  /** What to call the new file; otherwise the source's own name with what was done. */
  title?: string;
};

export type MadeImage = { name: string; path: string; bytes: number; format: ImageFormat; size: Shape; checked: boolean };

export type EditResult =
  | { ok: true; from: { name: string; size: Shape }; file: MadeImage; did: string[]; problems: string[] }
  | { ok: false; reason: string };

export type EditOptions = { run?: RunFfmpeg; ffmpegIsHere?: () => boolean };

const fileSize = (file: string): number => {
  try { return statSync(file).size; } catch { return 0; }
};
const sizeText = (bytes: number): string => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** In words, what was done to it, for the stem of the new name and for the reply. */
export function describeEdit(edit: ImageEdit, source: Shape, size: Shape): string[] {
  const did: string[] = [];
  if (edit.cropTo) did.push(`cut to ${edit.cropTo.w === edit.cropTo.h ? "a square" : `${edit.cropTo.w}:${edit.cropTo.h}`}`);
  if (edit.turn.quarter) did.push(["", "turned right", "turned upside down", "turned left"][edit.turn.quarter]);
  if (edit.turn.flipAcross) did.push("mirrored");
  if (edit.turn.flipDown) did.push("flipped upside down");
  if (size.w !== source.w || size.h !== source.h) did.push(`made ${size.w} x ${size.h}`);
  if (edit.grayscale) did.push("made black and white");
  return did;
}

/** Edit one picture into `directory`, as a new file, and say what was made. */
export async function editImage(request: ImageRequest, directory: string, options: EditOptions = {}): Promise<EditResult> {
  const run = options.run ?? runFfmpeg;
  const sourceName = path.basename(request.source);
  let sourceBytes: number;
  try {
    const info = statSync(request.source);
    if (info.isDirectory()) return { ok: false, reason: `${sourceName} is a folder, not a picture.` };
    sourceBytes = info.size;
  } catch {
    return { ok: false, reason: `There is no file at ${request.source}.` };
  }
  if (sourceBytes === 0) return { ok: false, reason: `${sourceName} is empty.` };
  const ending = path.extname(sourceName).toLowerCase();
  if (!(imageSourceEndings as readonly string[]).includes(ending)) {
    return { ok: false, reason: `${sourceName} is not a picture this can edit. It reads ${imageSourceEndings.join(", ")}.` };
  }
  // The file checks above need no ffmpeg, so they are said first and the same on every PC.
  if (!(options.ffmpegIsHere ?? (() => ffmpegAvailable()))()) {
    return { ok: false, reason: "ffmpeg is not installed, and it is what edits a picture here. Settings, Engine and models installs it." };
  }
  const look = await inspectImage(request.source, run);
  if (!look.ok) return { ok: false, reason: `ffmpeg could not read ${sourceName} (${look.reason.replace(/\.$/, "")}).` };

  const planned = planSize(look.size, request.edit);
  if (!planned.ok) return { ok: false, reason: planned.reason };
  const format: ImageFormat = request.edit.format ?? (formatAliases[ending.slice(1)] ?? (imageFormatList.includes(ending.slice(1) as ImageFormat) ? (ending.slice(1) as ImageFormat) : "png"));
  const originalFormat = formatAliases[ending.slice(1)] ?? ending.slice(1);
  const did = describeEdit(request.edit, look.size, planned.size);
  if (format !== originalFormat) did.push(`saved as ${format.toUpperCase()}`);
  if (request.edit.quality === "small" && (format === "jpg" || format === "webp" || format === "png")) did.push("compressed");
  if (did.length === 0 && request.edit.quality === "normal") return { ok: false, reason: `Nothing was asked of ${sourceName}: give a size, a shape to cut to, a turn, black and white, or another format.` };

  try {
    mkdirSync(directory, { recursive: true });
  } catch (error) {
    return { ok: false, reason: `The folder could not be made: ${error instanceof Error ? error.message : String(error)}.` };
  }
  const stem = fileStem(request.title ?? `${path.basename(sourceName, ending)} edited`, "Edited picture");
  let claimed: ReturnType<typeof claimNames<ImageFormat>>;
  try {
    claimed = claimNames(directory, stem, [format]);
  } catch (error) {
    return { ok: false, reason: `Nothing could be written in that folder: ${error instanceof Error ? error.message : String(error)}.` };
  }
  if (!claimed) return { ok: false, reason: "There are too many files with that name already." };
  const output = claimed.files.get(format) as string;
  const name = path.basename(output);
  const giveUp = (reason: string): EditResult => {
    try { rmSync(output, { force: true }); } catch { /* an empty claim is not worth a second failure */ }
    return { ok: false, reason };
  };

  const made = await run(imageArgs({ source: request.source, output, format, edit: request.edit, sourceSize: look.size, size: planned.size }), { timeoutMs: 2 * 60_000 });
  if (made.timedOut) return giveUp("It took too long, so it was stopped and nothing was kept.");
  if (made.spawnError) return giveUp(`ffmpeg could not be started: ${made.spawnError}.`);
  if (made.code !== 0) {
    const complaint = made.stderr.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean).slice(-1)[0];
    return giveUp(`ffmpeg could not make ${format.toUpperCase()} from ${sourceName}${complaint ? `: ${complaint.slice(0, 240).replace(/\.$/, "")}` : ""}. Nothing was kept.`);
  }

  const back = await inspectImage(output, run);
  if (!back.ok) return giveUp(`The picture was written but ffmpeg could not read it back (${back.reason.replace(/\.$/, "")}), so it was removed.`);
  const problems: string[] = [];
  let checked = true;
  if (back.size.w !== planned.size.w || back.size.h !== planned.size.h) {
    checked = false;
    problems.push(`${name} is ${back.size.w} x ${back.size.h} and should be ${planned.size.w} x ${planned.size.h}; open it and look before relying on it.`);
  }
  return {
    ok: true,
    from: { name: sourceName, size: look.size },
    file: { name, path: output, bytes: fileSize(output), format, size: back.size, checked },
    did,
    problems
  };
}

/** What to tell the person, from what was made: the file by where it is. */
export function describeMadeImage(result: EditResult, show: (absolute: string) => string = (absolute) => absolute): string {
  if (!result.ok) return `${result.reason} Nothing was made.`;
  const { file, from, did } = result;
  const lines = [
    `Edited ${from.name} (${from.size.w} x ${from.size.h}): ${did.join(", ")}${file.checked ? ", read back and checked" : ""} (${sizeText(file.bytes)}). It is saved here:`,
    `- ${show(file.path)} (${file.format.toUpperCase()}, ${file.size.w} x ${file.size.h})`
  ];
  for (const problem of result.problems) lines.push(problem);
  lines.push("The original is untouched.");
  return lines.join("\n");
}

/** A whole number of pixels from what the model wrote: nothing given is undefined, and what is not a size is "bad". */
export function readPixels(value: unknown): number | undefined | "bad" {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(String(value).replace(/\s*(?:px|pixels?)$/i, ""));
  return Number.isFinite(number) && number > 0 && number <= 100000 ? Math.round(number) : "bad";
}
