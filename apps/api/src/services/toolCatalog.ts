// The tools beside the model: a voice to speak with, ears to listen with, and
// ffmpeg to make videos with. First-run setup (modelSetup.ts) installs them the
// same way it installs the engine and the models.
//
// Until this, each was a manual install: unzip Piper into a folder in the home
// directory and download a voice by hand, do the same for whisper.cpp and a
// model, and run winget for ffmpeg. An installed copy of the app, and the
// person using it, could not be expected to do any of that, so the voice,
// listening and video screens sat there saying they were not installed.
//
// - Everything comes from the people who made it: Piper's and whisper.cpp's own
//   GitHub releases, the voice and the model from Hugging Face, ffmpeg from the
//   release page of the Windows builds `winget install Gyan.FFmpeg` also uses.
// - Every file is pinned: a release tag or a repository commit, its exact size
//   and its SHA-256. One that does not match is thrown away, never installed.
// - A tool puts itself where the app already looks for it (piperSpeech.ts and
//   whisperTranscribe.ts), so a copy a person installed by hand keeps working,
//   and a tool that is already there is left alone.
//
// The voices are Alan, Amy, Cori, Ryan and Jarvis: what the app's owner has on
// their own PC, so that everyone else hears the same ones. They do not share a
// licence. Cori, recorded from public-domain LibriVox readings, is the only one
// plainly free to use in anything. Ryan is CC BY-NC-SA (non-commercial), Alan's
// licence file says "All Rights Reserved", Amy's makers state none, and Jarvis
// is a fan-made imitation of a film character's voice. Each is labelled with
// what is known of it, below and on the screen that installs it, so that none
// is passed off as free; dropping one is deleting its entry from `piperVoices`.
// More voices can be added by putting their two files beside Piper's.

import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { readHardware, type PinnedFile } from "./modelSetup.js";
import { pictureDecoderName, pictureEngine, pictureModelName, pictureProgramName, pictureReader, pictureReaderName, pictureRoot } from "./pictureMaker.js";
import { ffmpegAvailable, ffmpegHome, ffmpegRunsPatiently, forgetFfmpegCheck } from "./ffmpegPath.js";
import { piperRoot, piperStatus } from "./piperSpeech.js";
import { binaryPath as whisperProgram, installedModels, whisperRoot, whisperStatus } from "./whisperTranscribe.js";

export type ToolId = "speech" | "listening" | "video" | "pictures";

export type ToolLicense = { name: string; url: string; commercialUse: boolean };

/** Something a tool installs that has a licence of its own: one of the voices. */
export type IncludedPart = { label: string; license: ToolLicense };

export type ToolDef = {
  id: ToolId;
  label: string;
  /** One sentence: what it gives a person, in their words. */
  summary: string;
  /** What using it needs besides the tool. */
  needs: string;
  license: ToolLicense;
  /** What it installs that is not under `license`: each part with the licence it came with. */
  included?: IncludedPart[];
  /** Everything it downloads when none of it is here yet. */
  files: PinnedFile[];
  /** The files still to fetch: all of them, or only the part that is missing. Empty when it is all there. */
  missing(env: NodeJS.ProcessEnv): PinnedFile[];
  /** Whether the app can use it now. */
  installed(env: NodeJS.ProcessEnv): boolean;
  /**
   * After the files are put in place: whether the app can use it, asked with
   * patience and without holding up the service. A program written a moment ago
   * may be held by antivirus while it is looked at. When absent, `installed` is the answer.
   */
  usable?(env: NodeJS.ProcessEnv): Promise<boolean>;
  /** Puts what was downloaded (in `downloads`, by file name) where the app looks for it, unpacking archives with `unpack`. */
  place(downloads: string, env: NodeJS.ProcessEnv, unpack: (archive: string, into: string) => void): void;
  /** Whether this PC can use it at all; when absent, any Windows PC can. */
  supported?(): boolean;
  /**
   * Installed only when asked for (Settings, Engine and models), never by the first-run download:
   * Pictures is 5 to 7 GB, too much to fetch before the app has been used once.
   */
  optional?: boolean;
};

const windows = process.platform === "win32";

const github = (repo: string, tag: string, name: string, sizeBytes: number, sha256: string): PinnedFile => ({
  name, sizeBytes, sha256, url: `https://github.com/${repo}/releases/download/${tag}/${name}`
});

/** `saveAs` is the name the file is kept under, for one whose makers named it something the app cannot use. */
const huggingFace = (repo: string, commit: string, folder: string, name: string, sizeBytes: number, sha256: string, saveAs = name): PinnedFile => ({
  name: saveAs, sizeBytes, sha256, url: `https://huggingface.co/${repo}/resolve/${commit}/${folder}${name}`
});

// ---------------------------------------------------------------- what is on disk

/** The folder under `root`, at most three levels down, that holds `relative`; null when none does. */
function folderHolding(root: string, relative: string, depth = 3): string | null {
  if (existsSync(path.join(root, relative))) return root;
  if (depth === 0) return null;
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    return null;
  }
  for (const entry of entries) {
    const child = path.join(root, entry);
    try {
      if (!statSync(child).isDirectory()) continue;
    } catch {
      continue;
    }
    const found = folderHolding(child, relative, depth - 1);
    if (found) return found;
  }
  return null;
}

/** Copies everything in `from` into `to`, over what is there. */
function copyInto(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, force: true });
}

/** Moves a file, copying it first when the two places are on different drives. */
function moveFile(from: string, to: string): void {
  mkdirSync(path.dirname(to), { recursive: true });
  rmSync(to, { force: true });
  try {
    renameSync(from, to);
  } catch {
    cpSync(from, to);
    rmSync(from, { force: true });
  }
}

/** Unpacks into a clean folder beside the downloads and returns it. */
function unpackedBeside(downloads: string, name: string, archive: string, unpack: (archive: string, into: string) => void): string {
  const staging = path.join(downloads, name);
  rmSync(staging, { recursive: true, force: true });
  unpack(archive, staging);
  return staging;
}

// ---------------------------------------------------------------- speech: Piper and its voices

const piperVoiceCommit = "5041a7a49ae5b3a0f30e6837769eb03fdbb231bd";
/** The Jarvis voice is not in Piper's collection: it is its maker's own repository, pinned the same way. */
const jarvisVoiceCommit = "37f8763122312665f091d1fc760abaf1f79b02cc";

export const piperArchive = github(
  "rhasspy/piper", "2023.11.14-2", "piper_windows_amd64.zip", 22_477_236,
  "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea"
);

/** One voice as Piper wants it. */
export type PiperVoiceDef = {
  /** The id the app and the picker use: the model's file stem, `locale-speaker-quality`, which is how Piper names them. */
  id: string;
  label: string;
  license: ToolLicense;
  /** The model and the json beside it: Piper cannot load one without the other. */
  files: PinnedFile[];
};

/**
 * A voice's two files, kept under the app's id for it. `published` is what the
 * makers called them when that is not the same: the app reads a voice's speaker
 * and quality from its file name, and the Jarvis files are called `jarvis-high`.
 */
function voiceFiles(
  repo: string, commit: string, folder: string, id: string, published: string,
  model: [sizeBytes: number, sha256: string], config: [sizeBytes: number, sha256: string]
): PinnedFile[] {
  return [
    huggingFace(repo, commit, folder, `${published}.onnx`, model[0], model[1], `${id}.onnx`),
    huggingFace(repo, commit, folder, `${published}.onnx.json`, config[0], config[1], `${id}.onnx.json`)
  ];
}

const piperVoicesRepo = "rhasspy/piper-voices";

/**
 * Every voice the voice tool installs, the app's own default first. What is
 * written in `license` is what each voice's makers say and no more; `commercialUse`
 * is true only where they say it outright.
 */
export const piperVoices: PiperVoiceDef[] = [
  {
    id: "en_GB-alan-medium", label: "Alan",
    license: { name: "All rights reserved (Mycroft AI)", url: "https://github.com/MycroftAI/mimic3-voices/blob/master/voices/en_UK/apope_low/LICENSE", commercialUse: false },
    files: voiceFiles(piperVoicesRepo, piperVoiceCommit, "en/en_GB/alan/medium/", "en_GB-alan-medium", "en_GB-alan-medium",
      [63_201_294, "0a309668932205e762801f1efc2736cd4b0120329622adf62be09e56339d3330"],
      [4_888, "c0f0d124e5895c00e7c03b35dcc8287f319a6998a365b182deb5c8e752ee8c1e"])
  },
  {
    id: "en_GB-cori-high", label: "Cori",
    // The voice's own card says what it was recorded from and that it is public domain. LibriVox's
    // page about it stopped a release on 2027-01-02 by not answering.
    license: { name: "Public domain (LibriVox recordings)", url: "https://huggingface.co/rhasspy/piper-voices/blob/5041a7a49ae5b3a0f30e6837769eb03fdbb231bd/en/en_GB/cori/high/MODEL_CARD", commercialUse: true },
    files: voiceFiles(piperVoicesRepo, piperVoiceCommit, "en/en_GB/cori/high/", "en_GB-cori-high", "en_GB-cori-high",
      [114_219_352, "470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903"],
      [4_963, "9e7fb5b5671612c22f3c81cbe46c1ae87b031a4632bcb509e499dad6f1e2adec"])
  },
  {
    id: "en_GB-jarvis-high", label: "Jarvis",
    license: { name: "Fan-made imitation of a film character (tagged MIT, not cleared)", url: "https://huggingface.co/jgkawell/jarvis", commercialUse: false },
    files: voiceFiles("jgkawell/jarvis", jarvisVoiceCommit, "en/en_GB/jarvis/high/", "en_GB-jarvis-high", "jarvis-high",
      [114_199_011, "9791877d9c099fabbf30be2825e011451c39b3431e21e81e866f5b6507e72993"],
      [7_262, "d0b8772d81c1da2fcdfd79e90bff027f46f040450e1deb89b43a9f6b1946c5a7"])
  },
  {
    id: "en_US-ryan-high", label: "Ryan",
    license: { name: "CC BY-NC-SA 4.0 (non-commercial)", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/", commercialUse: false },
    files: voiceFiles(piperVoicesRepo, piperVoiceCommit, "en/en_US/ryan/high/", "en_US-ryan-high", "en_US-ryan-high",
      [120_786_792, "b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca"],
      [4_166, "c6d3b98f08315cb4bebf0d49d50fc4ff491b503c64b940cd3d5ca28543b48011"])
  },
  {
    id: "en_US-amy-medium", label: "Amy",
    license: { name: "No licence stated (Mimic 3 collection)", url: "https://github.com/MycroftAI/mimic3-voices", commercialUse: false },
    files: voiceFiles(piperVoicesRepo, piperVoiceCommit, "en/en_US/amy/medium/", "en_US-amy-medium", "en_US-amy-medium",
      [63_201_294, "b3a6e47b57b8c7fbe6a0ce2518161a50f59a9cdd8a50835c02cb02bdd6206c18"],
      [4_882, "95a23eb4d42909d38df73bb9ac7f45f597dbfcde2d1bf9526fdeaf5466977d77"])
  }
];

/** The pronunciation library inside Piper's archive. */
export const espeakNgPart: IncludedPart = {
  label: "eSpeak NG (inside Piper, for pronunciation)",
  license: { name: "GPL 3", url: "https://github.com/espeak-ng/espeak-ng/blob/master/COPYING", commercialUse: true }
};

/** Every voice file, two to a voice. */
export const piperVoiceFiles: PinnedFile[] = piperVoices.flatMap((voice) => voice.files);

const piperProgram = windows ? "piper.exe" : "piper";

const speech: ToolDef = {
  id: "speech",
  label: "Voice (Piper)",
  summary: "Lets AETHQORIN read its answers aloud in a natural voice, with five to choose from: Alan, Amy, Cori, Ryan and Jarvis. Installs Piper and all five.",
  needs: "speakers or headphones",
  license: { name: "Piper is MIT; each voice has a licence of its own, listed below", url: "https://github.com/rhasspy/piper/blob/master/LICENSE.md", commercialUse: false },
  // Piper pronounces words with eSpeak NG, which comes inside its archive under a licence of its own (KNOWN_ISSUES #14).
  included: [espeakNgPart, ...piperVoices.map(({ label, license }) => ({ label, license }))],
  files: [piperArchive, ...piperVoiceFiles],
  // Every voice that is not there yet, whether or not Piper can speak with one already: a copy
  // that had only Cori is brought up to all five, and a voice a person put there themselves stays.
  missing: () => [
    ...(existsSync(path.join(piperRoot(), piperProgram)) ? [] : [piperArchive]),
    ...piperVoiceFiles.filter((file) => !existsSync(path.join(piperRoot(), file.name)))
  ],
  installed: () => piperStatus().available,
  place(downloads, _env, unpack) {
    const root = piperRoot();
    const archive = path.join(downloads, piperArchive.name);
    if (existsSync(archive)) {
      const staging = unpackedBeside(downloads, "piper-unpacked", archive, unpack);
      const folder = folderHolding(staging, piperProgram);
      if (!folder) throw new Error(`Piper unpacked, but there is no ${piperProgram} in it.`);
      copyInto(folder, root);
      rmSync(staging, { recursive: true, force: true });
    }
    for (const file of piperVoiceFiles) {
      const from = path.join(downloads, file.name);
      if (existsSync(from)) moveFile(from, path.join(root, file.name));
    }
  }
};

// ---------------------------------------------------------------- listening: whisper.cpp and a model

export const whisperArchive = github(
  "ggml-org/whisper.cpp", "b4938", "whisper-bin-x64.zip", 8_361_840,
  "c2a4b60edb11f7e11a9191ffb50929535527d4d91c9903dbe3e554583bbbc63d"
);

export const whisperModel = huggingFace(
  "ggerganov/whisper.cpp", "5359861c739e955e79d9a303bcbc70fb988958b1", "", "ggml-base.en.bin", 147_964_211,
  "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002"
);

const listening: ToolDef = {
  id: "listening",
  label: "Listening (Whisper)",
  summary: "Lets you talk to AETHQORIN. What you say is turned into text on this PC and never sent anywhere. Installs whisper.cpp and its English base model.",
  needs: "a microphone",
  license: { name: "whisper.cpp and the Whisper model are MIT", url: "https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE", commercialUse: true },
  files: [whisperArchive, whisperModel],
  missing: () => [
    ...(whisperProgram() ? [] : [whisperArchive]),
    ...(installedModels().length > 0 ? [] : [whisperModel])
  ],
  installed: () => whisperStatus().available,
  place(downloads, _env, unpack) {
    const root = whisperRoot();
    const archive = path.join(downloads, whisperArchive.name);
    if (existsSync(archive)) {
      const staging = unpackedBeside(downloads, "whisper-unpacked", archive, unpack);
      const program = windows ? "whisper-cli.exe" : "whisper-cli";
      if (!folderHolding(staging, program)) throw new Error(`whisper.cpp unpacked, but there is no ${program} in it.`);
      // Kept as the zip lays it out (a Release folder), which is one of the places the app looks.
      copyInto(staging, root);
      rmSync(staging, { recursive: true, force: true });
    }
    const model = path.join(downloads, whisperModel.name);
    if (existsSync(model)) moveFile(model, path.join(root, whisperModel.name));
  }
};

// ---------------------------------------------------------------- video: ffmpeg

/** The "essentials" Windows build: everything the video maker uses (x264, AAC), without the extras. */
export const ffmpegArchive = github(
  "GyanD/codexffmpeg", "9.0.2", "ffmpeg-9.0.2-essentials_build.zip", 114_768_076,
  "60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba"
);

const ffmpegExe = path.join("bin", windows ? "ffmpeg.exe" : "ffmpeg");

const video: ToolDef = {
  id: "video",
  label: "Video (ffmpeg)",
  summary: "Lets AETHQORIN make short narrated videos on this PC. Installs ffmpeg for AETHQORIN's own use; nothing else on the PC changes.",
  needs: "the voice, for narration",
  license: { name: "ffmpeg, in the GPL 3 Windows build from gyan.dev", url: "https://github.com/GyanD/codexffmpeg/releases/tag/9.0.2", commercialUse: true },
  files: [ffmpegArchive],
  missing: (env) => (ffmpegAvailable(env) ? [] : [ffmpegArchive]),
  installed: (env) => ffmpegAvailable(env),
  usable: (env) => ffmpegRunsPatiently(env),
  place(downloads, env, unpack) {
    const staging = unpackedBeside(downloads, "ffmpeg-unpacked", path.join(downloads, ffmpegArchive.name), unpack);
    const folder = folderHolding(staging, ffmpegExe);
    if (!folder) throw new Error(`ffmpeg unpacked, but there is no ${ffmpegExe} in it.`);
    // Only ffmpeg itself, and its licence: the video maker needs nothing else of the build.
    const home = ffmpegHome(env);
    rmSync(home, { recursive: true, force: true });
    mkdirSync(path.join(home, "bin"), { recursive: true });
    cpSync(path.join(folder, ffmpegExe), path.join(home, ffmpegExe));
    for (const name of ["LICENSE", "README.txt"]) {
      if (existsSync(path.join(folder, name))) cpSync(path.join(folder, name), path.join(home, name));
    }
    rmSync(staging, { recursive: true, force: true });
    forgetFfmpegCheck();
  }
};

// ---------------------------------------------------------------- pictures: stable-diffusion.cpp and Z-Image Turbo

const sdRelease = "master-1173-95bb623";

/** stable-diffusion.cpp's own Windows build for NVIDIA cards, and the CUDA runtime it is built against. */
export const pictureEngineArchive = github(
  "leejet/stable-diffusion.cpp", sdRelease, "sd-master-95bb623-bin-win-cuda12-x64.zip", 428_282_656,
  "560ec2d8420345715785f6197e395b95effeee33274925a91c779c9bddb0b985"
);
export const pictureCudaArchive = github(
  "leejet/stable-diffusion.cpp", sdRelease, "cudart-sd-bin-win-cu12-x64.zip", 563_452_046,
  "fe20366827d357c00797eebb58244dddab7fd9a348d70090c3871004c320f38d"
);
/** Z-Image Turbo, quantised by stable-diffusion.cpp's maintainer with stable-diffusion.cpp itself. */
export const pictureModelFile = huggingFace(
  "leejet/Z-Image-Turbo-GGUF", "c61c0e422dc8b541b7548cf33a4ef8302b0f8085", "", pictureModelName, 3_864_250_304,
  "14b375ab4f226bc5378f68f37e899ef3c2242b8541e61e2bc1aff40976086fbd"
);
/** The image decoder Z-Image was trained with: FLUX.1's, as ComfyUI's maintainers package it for Z-Image. */
export const pictureDecoderFile = huggingFace(
  "Comfy-Org/Z-Image-Turbo", "6fc90a3b1b653e935a0d175e260736de25b84df5", "split_files/vae/", pictureDecoderName, 335_304_388,
  "afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38"
);

/**
 * The Qwen3 4B that reads the words, for a PC that has none to chat with: the same pinned file the
 * model list offers (modelSetup, "qwen3-4b-instruct-2507-abliterated"), kept with the picture model
 * so it is not offered as a second chat model.
 */
export const pictureReaderFile = huggingFace(
  "mradermacher/Huihui-Qwen3-4B-Instruct-2507-abliterated-GGUF", "c9e90669eeb205d5af35c28a3e9983fc9293c2ec", "",
  "Huihui-Qwen3-4B-Instruct-2507-abliterated.Q4_K_M.gguf", 2_497_281_312,
  "b1324e2f1bd2e0610d591f54f93e38d90b187f69d1f215f4cace349eade678d7", pictureReaderName
);

const pictureFiles = [pictureEngineArchive, pictureCudaArchive, pictureModelFile, pictureDecoderFile, pictureReaderFile];

/** Only the NVIDIA build was proven, on an 8 GB card on 2026-12-03: a 1024 by 1024 picture in 23 seconds. */
const hasNvidiaCard = () => readHardware().gpu?.vendor === "nvidia";

const pictures: ToolDef = {
  id: "pictures",
  label: "Pictures (Z-Image)",
  summary: "Lets AETHQORIN make pictures from a description - photos, paintings, illustrations, wallpapers - on this PC's graphics card, in about half a minute each. Installs stable-diffusion.cpp and the Z-Image Turbo model.",
  needs: "an NVIDIA graphics card with 8 GB. The words are read by Qwen3 4B: the chat one when it is installed, otherwise its own copy (2.5 GB)",
  license: { name: "Z-Image Turbo is Apache 2.0; stable-diffusion.cpp is MIT", url: "https://huggingface.co/Tongyi-MAI/Z-Image-Turbo", commercialUse: true },
  included: [
    { label: "Z-Image Turbo (Tongyi-MAI), the picture model", license: { name: "Apache 2.0", url: "https://huggingface.co/Tongyi-MAI/Z-Image-Turbo", commercialUse: true } },
    { label: "Qwen3 4B Instruct 2507 (Qwen, abliterated by huihui-ai), which reads the words - only when no Qwen3 4B is installed", license: { name: "Apache 2.0", url: "https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507", commercialUse: true } },
    { label: "FLUX.1 image decoder (Black Forest Labs)", license: { name: "Apache 2.0", url: "https://huggingface.co/black-forest-labs/FLUX.1-schnell", commercialUse: true } },
    { label: "stable-diffusion.cpp and ggml", license: { name: "MIT", url: "https://github.com/leejet/stable-diffusion.cpp/blob/master/LICENSE", commercialUse: true } },
    { label: "NVIDIA CUDA runtime (cudart, cuBLAS)", license: { name: "NVIDIA CUDA Toolkit licence", url: "https://docs.nvidia.com/cuda/eula/index.html", commercialUse: true } },
    { label: "libwebp (WebP pictures)", license: { name: "BSD 3-Clause", url: "https://chromium.googlesource.com/webm/libwebp/+/refs/heads/main/COPYING", commercialUse: true } },
    { label: "CUTLASS (inside the CUDA build)", license: { name: "BSD 3-Clause", url: "https://github.com/NVIDIA/cutlass/blob/main/LICENSE.txt", commercialUse: true } }
  ],
  files: pictureFiles,
  missing: (env) => {
    const root = pictureRoot(env);
    return [
      ...(existsSync(path.join(root, pictureProgramName)) ? [] : [pictureEngineArchive, pictureCudaArchive]),
      ...(existsSync(path.join(root, "models", pictureModelName)) ? [] : [pictureModelFile]),
      ...(existsSync(path.join(root, "models", pictureDecoderName)) ? [] : [pictureDecoderFile]),
      ...(pictureReader(env) ? [] : [pictureReaderFile])
    ];
  },
  installed: (env) => pictureEngine(env).available,
  supported: () => hasNvidiaCard(),
  optional: true,
  place(downloads, env, unpack) {
    const root = pictureRoot(env);
    const archive = path.join(downloads, pictureEngineArchive.name);
    if (existsSync(archive)) {
      const staging = unpackedBeside(downloads, "pictures-unpacked", archive, unpack);
      if (!folderHolding(staging, pictureProgramName)) throw new Error(`stable-diffusion.cpp unpacked, but there is no ${pictureProgramName} in it.`);
      const runtime = path.join(downloads, pictureCudaArchive.name);
      if (existsSync(runtime)) unpack(runtime, staging);
      copyInto(folderHolding(staging, pictureProgramName) as string, root);
      rmSync(staging, { recursive: true, force: true });
    }
    for (const file of [pictureModelFile, pictureDecoderFile, pictureReaderFile]) {
      const downloaded = path.join(downloads, file.name);
      if (existsSync(downloaded)) moveFile(downloaded, path.join(root, "models", file.name));
    }
  }
};

export const toolCatalogue: ToolDef[] = [speech, listening, video, pictures];

export function catalogueTool(id: string, tools: ToolDef[] = toolCatalogue): ToolDef | undefined {
  return tools.find((tool) => tool.id === id);
}

/** What the screens show for each tool. */
export type ToolStatus = {
  id: ToolId;
  label: string;
  summary: string;
  needs: string;
  license: ToolLicense;
  /** The parts with a licence of their own (the voices); empty for a tool that is one thing. */
  included: IncludedPart[];
  installed: boolean;
  /** Bytes still to download: all of them, part of them, or none when it is installed. */
  sizeBytes: number;
  /**
   * Bytes of the tool's own files that are not here yet, whether or not it works:
   * a copy that could speak in one voice and is short of four others still works,
   * and this is what is left to fetch.
   */
  missingBytes: number;
  /** False on a PC the tool is not built for. */
  supported: boolean;
};

export function toolStatuses(env: NodeJS.ProcessEnv = process.env, tools: ToolDef[] = toolCatalogue): ToolStatus[] {
  return tools.map((tool) => {
    const installed = tool.installed(env);
    const missingBytes = tool.missing(env).reduce((sum, file) => sum + file.sizeBytes, 0);
    return {
      id: tool.id,
      label: tool.label,
      summary: tool.summary,
      needs: tool.needs,
      license: tool.license,
      included: tool.included ?? [],
      installed,
      sizeBytes: installed ? 0 : missingBytes,
      missingBytes,
      // Read now rather than at load, so that a test can stand in for another PC.
      supported: process.platform === "win32" && (tool.supported?.() ?? true)
    };
  });
}
