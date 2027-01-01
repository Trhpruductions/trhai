// What a failed build or test run said, as file, line and message, and the text a model is given to
// repair it: the errors, the lines around each one, and the check that must pass.

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export type BuildError = { file: string | null; line: number | null; message: string };

const maxErrors = 6;
const around = 6;
const maxProblem = 3500;

type Place = { file: string; line: number };

/** Inside the project, as a path from its folder; null for an engine's or a library's file. */
function within(folder: string, raw: string): string | null {
  let file = raw.trim().replace(/^file:\/{2,3}/, "");
  try { file = decodeURI(file); } catch { /* a % that is not an escape: as printed */ }
  if (process.platform !== "win32" && raw.startsWith("file://") && !file.startsWith("/")) file = `/${file}`;
  const full = path.resolve(folder, file);
  const relative = path.relative(folder, full);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || /(^|[\\/])node_modules([\\/]|$)/.test(relative)) return null;
  return existsSync(full) ? relative.split(path.sep).join("/") : null;
}

/** "D:\x\Fighter.cpp(197,5): error C2065: ..." and "src/a.ts(3,7): error TS2322: ..." */
const bracketed = /^\s*(?:\d+>)?(.+?)\((\d+)(?:,\d+)?\)\s*:\s*(?:fatal\s+)?error\b\s*:?\s*(.+)$/i;
/** "a.cpp:12:5: error: ..." and "a.ts:3:7 - error TS2322: ..." */
const coloned = /^\s*(.+?):(\d+):\d+(?::| -)\s*(?:fatal\s+)?error\b\s*:?\s*(.+)$/i;
/** Node names the file and line on a line of their own, above the source and the error. */
const nodePlace = /^((?:file:\/{2,3})?(?:[A-Za-z]:)?[^:\n]+\.(?:[cm]?[jt]s|json)):(\d+)$/;
const stackFrame = /^\s*at\s.*?\(?((?:file:\/{2,3})?(?:[A-Za-z]:)?[^():]+\.[cm]?[jt]s):(\d+):\d+\)?\s*$/;
const pythonPlace = /^\s*File "(.+?)", line (\d+)/;
/** The line that ends a Python traceback: its names may be dotted, and need not end in "Error". */
const pythonError = /^[A-Za-z_][\w.]*(?::\s.*)?$/;
/** pytest says what failed on "E" lines, and names the place under them: "test_calc.py:4: AssertionError". */
const pytestSaid = /^E\s+(\S.*)$/;
const pytestPlace = /^((?:[A-Za-z]:)?[^:\n]+\.py):(\d+): ([A-Za-z_][\w.]*)\s*$/;
/** Colour codes, written by a tool that was told to colour whatever reads it. */
const colour = /\u001b\[[0-9;]*m/g;
const thrown = /^\s*(?:Uncaught\s+)?([A-Z]\w*(?:Error|Exception)\b.*)$/;

export function buildErrors(output: string, folder: string): BuildError[] {
  const found: BuildError[] = [];
  const seen = new Set<string>();
  const add = (file: string | null, line: number | null, message: string): void => {
    const key = `${file}:${line}:${message}`;
    if (found.length < maxErrors && !seen.has(key)) {
      seen.add(key);
      found.push({ file, line, message: message.trim().slice(0, 300) });
    }
  };
  // Where the next error happened, when the run says that first; and the error still wanting a place.
  let place: Place | null = null;
  let homeless: string | null = null;
  let python = false;
  let said: string | null = null;
  for (const line of output.replace(colour, "").replace(/\r/g, "").split("\n")) {
    said ??= pytestSaid.exec(line)?.[1] ?? null;
    const failed = pytestPlace.exec(line);
    if (failed) {
      const file = within(folder, failed[1]);
      add(file, file ? Number(failed[2]) : null, !said ? failed[3] : said.startsWith(failed[3]) ? said : `${failed[3]}: ${said}`);
      said = null;
      continue;
    }
    const direct = bracketed.exec(line) ?? coloned.exec(line);
    if (direct) {
      const file = within(folder, direct[1]);
      add(file, file ? Number(direct[2]) : null, direct[3]);
      continue;
    }
    const inPython = pythonPlace.exec(line);
    python ||= inPython !== null;
    const at = nodePlace.exec(line) ?? inPython;
    if (at) {
      const file = within(folder, at[1]);
      if (file) place = { file, line: Number(at[2]) };
      continue;
    }
    const error = python && pythonError.test(line) ? line : thrown.exec(line)?.[1];
    if (error) {
      python = false;
      // Unreal's build tool saying that the compiler failed: the compiler's own lines say how.
      if (error.startsWith("CompilationResultException")) continue;
      if (homeless) add(null, null, homeless);
      homeless = null;
      if (place) add(place.file, place.line, error);
      else homeless = error;
      place = null;
      continue;
    }
    const frame = homeless ? stackFrame.exec(line) : null;
    if (frame) {
      const file = within(folder, frame[1]);
      if (file) {
        add(file, Number(frame[2]), homeless!);
        homeless = null;
      }
    }
    const linker = /\berror (LNK\d+: .+)$/.exec(line);
    if (linker) add(null, null, linker[1]);
  }
  if (homeless) add(null, null, homeless);
  return found;
}

/** A package the project needs and has not got: not something editing code puts right. */
export function missingPackage(output: string): string | null {
  return /Cannot find (?:module|package) '((?:@[\w.-]+\/)?[\w][\w.-]*)'/.exec(output)?.[1]
    ?? /ModuleNotFoundError: No module named '([\w.]+)'/.exec(output)?.[1]
    ?? null;
}

function readSmall(file: string, limit: number): string | null {
  try {
    return statSync(file).size <= limit ? readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}

function linesAround(folder: string, file: string, line: number): string {
  const text = readSmall(path.join(folder, file), 400_000);
  if (text === null) return "";
  const lines = text.replace(/\r/g, "").split("\n");
  const from = Math.max(0, line - 1 - around);
  return lines.slice(from, line + around).map((content, index) => `${from + index + 1}| ${content}`).join("\n");
}

export type Failure = {
  /** In words, when the build failed before any test: "the code did not compile". */
  build?: string;
  failedTests: string[];
  output: string;
  /** Files that do the checking, by their path in the project. */
  checks: string[];
};

/** What the model is told to put right. */
export function repairNote(folder: string, failure: Failure): string {
  const errors = buildErrors(failure.output, folder);
  const parts: string[] = [];
  if (failure.build) parts.push(`The build failed: ${failure.build}.`);
  if (failure.failedTests.length > 0) parts.push(`Failed checks:\n${failure.failedTests.map((name) => `- ${name}`).join("\n")}`);
  if (errors.length > 0) {
    parts.push(`Errors:\n${errors.map((error) => `- ${error.file ? `${error.file}:${error.line}: ` : ""}${error.message}`).join("\n")}`);
  } else {
    parts.push(`Last lines of the output:\n${failure.output.replace(/\r/g, "").split("\n").filter((line) => line.trim()).slice(-15).join("\n")}`);
  }
  const shown = new Set<string>();
  for (const error of errors) {
    if (!error.file || !error.line || shown.has(error.file) || shown.size >= 2) continue;
    shown.add(error.file);
    parts.push(`${error.file} around line ${error.line}:\n${linesAround(folder, error.file, error.line)}`);
  }
  // What the check expects is often the only thing that says what is wrong.
  for (const check of failure.checks) {
    if (shown.has(check)) continue;
    const text = readSmall(path.join(folder, check), 1800);
    if (text !== null) parts.push(`This is what checks it, in ${check}. Do not change it:\n${text}`);
    break;
  }
  const note = parts.join("\n\n");
  return note.length > maxProblem ? `${note.slice(0, maxProblem)}…` : note;
}
