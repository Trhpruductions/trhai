// Why a model did not load, read from the engine's own log.
//
// A user's PC failed to load every model on 2027-01-01, and all the app said was that the model
// "may still be starting". The reason was in a log they had no cause to open.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";

const reasons: Array<[RegExp, string]> = [
  [/no kernel image is available/i, "This graphics card is too old for the engine that is installed."],
  [/invalid magic|failed to read magic|not within the file bounds|corrupted or incomplete|unexpected end of file/i,
    "The model's file is damaged or was not downloaded completely: remove it and download it again in Settings, under Engine and models."],
  [/cudaMalloc failed|out of memory|failed to allocate|unable to allocate/i,
    "There was not enough memory for it. Closing other programs, or choosing a smaller model, may help."],
  [/CUDA error|failed to initialize CUDA|no CUDA-capable device/i, "The graphics card's driver would not run the engine: updating the NVIDIA driver may help."]
];

/**
 * The reason in plain words for the last time this model was started, or "" where the log does
 * not say. Only what follows that start is read, so an older model's trouble is not blamed.
 */
export function loadFailureReason(log: string, model: string): string {
  const started = log.lastIndexOf(`spawning server instance with name=${model} `);
  if (started < 0) return "";
  const since = log.slice(started);
  const known = reasons.find(([pattern]) => pattern.test(since));
  if (known) return known[1];
  const code = new RegExp(`instance name=${model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} exited with status (-?[1-9]\\d*)`).exec(since)?.[1];
  return code ? `The model's process stopped while loading it (code ${code}).` : "";
}

/** The end of the log, which is where the last load is. "" when there is none to read. */
export function logTail(file: string, bytes = 256 * 1024): string {
  let handle: number | null = null;
  try {
    handle = openSync(file, "r");
    const size = fstatSync(handle).size;
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    readSync(handle, buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } catch {
    return "";
  } finally {
    if (handle !== null) closeSync(handle);
  }
}
