// Checking C++ when a whole build does not fit in memory.
//
// Most of what a rebuild needs is the engine's one large precompiled header and the link. With a
// recorder, a browser and overlays open there is not room, and the app could then neither check the
// code it wrote nor finish the task. Each changed file can still be compiled on its own, without
// that header, at a fraction of the memory. It is done in a throwaway copy of the code, so the
// game's project is not touched at all (a stopped or odd build leaves its files changed).
//
// It is not a build: nothing is linked and no test runs, and it is never reported as one.

import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProcessResult, UnrealProject } from "./unrealProject.js";

type Run = (program: string, args: string[], options: { cwd: string; timeoutMs: number }) => Promise<ProcessResult>;

export type CompileCheck =
  | { outcome: "compiled"; files: string[] }
  | { outcome: "failed"; lines: string[] }
  | { outcome: "stopped"; shortOfMemory: number }
  | { outcome: "impossible"; reason: string };

const mostFiles = 60;

function walk(folder: string, found: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry.name === "Binaries" || entry.name === "Intermediate") continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (/\.(?:cpp|h)$/i.test(entry.name)) found.push(full);
  }
  return found;
}

/** The game's own code and its plugins'. */
function sources(dir: string): string[] {
  let plugins: string[] = [];
  try {
    plugins = readdirSync(path.join(dir, "Plugins"));
  } catch {
    // No plugins.
  }
  return [path.join(dir, "Source"), ...plugins.map((name) => path.join(dir, "Plugins", name, "Source"))].flatMap((folder) => walk(folder));
}

/** The project's built libraries, with the time each was made. Empty when it has never been built. */
export function builtLibraries(dir: string): Map<string, number> {
  const built = new Map<string, number>();
  try {
    const folder = path.join(dir, "Binaries", "Win64");
    for (const name of readdirSync(folder)) {
      if (name.toLowerCase().endsWith(".dll")) built.set(name, statSync(path.join(folder, name)).mtimeMs);
    }
  } catch {
    // Never built.
  }
  return built;
}

/** Code written since the newest library was made; all of it when there is none. As paths from the project folder. */
export function changedSinceBuilt(dir: string): string[] {
  const since = Math.max(0, ...builtLibraries(dir).values());
  return sources(dir).filter((file) => statSync(file).mtimeMs > since).map((file) => path.relative(dir, file).split(path.sep).join("/"));
}

/** The .cpp files to compile for what changed: a changed one, and every one that includes a changed header. */
function toCompile(dir: string, changed: string[]): string[] {
  const headers = changed.filter((file) => /\.h$/i.test(file)).map((file) => path.basename(file));
  const wanted = new Set(changed.filter((file) => /\.cpp$/i.test(file)));
  if (headers.length > 0) {
    const including = new RegExp(`#include\\s+"(?:[^"]*/)?(?:${headers.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})"`, "i");
    for (const file of sources(dir)) {
      if (/\.cpp$/i.test(file) && including.test(readFileSync(file, "utf8"))) wanted.add(path.relative(dir, file).split(path.sep).join("/"));
    }
  }
  return [...wanted].sort();
}

/** Tidying up must never lose the answer: a folder still held open is left for next time. */
function remove(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 500 });
  } catch {
    // Left in the temp folder.
  }
}

/** The code, the settings and the project file: what a compile reads, and none of the game's content. */
function mirror(dir: string): string {
  // One that could not be removed last time, because something still had it open, goes now.
  try {
    for (const name of readdirSync(os.tmpdir())) {
      const old = path.join(os.tmpdir(), name);
      if (name.startsWith("trhai-compile-") && Date.now() - statSync(old).mtimeMs > 3_600_000) remove(old);
    }
  } catch {
    // The temp folder could not be listed; there is nothing to tidy.
  }
  const copy = mkdtempSync(path.join(os.tmpdir(), "trhai-compile-"));
  const skipped = new Set(["binaries", "intermediate", "content", "saved", "deriveddatacache"]);
  const filter = (source: string) => !skipped.has(path.basename(source).toLowerCase());
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (/\.uproject$/i.test(entry.name) || ["Source", "Config", "Plugins"].includes(entry.name)) {
      cpSync(path.join(dir, entry.name), path.join(copy, entry.name), { recursive: true, filter });
    }
  }
  return copy;
}

/**
 * A file that never includes what it uses still compiles in a normal build, where the engine's
 * shared header supplies it (CatfightHUD.cpp and GWhiteTexture). So a "not declared" sort of error
 * is looked at again with the usual parts of that header included. The whole header took over 3 GB
 * to compile; these few do not. One that is still there is reported, with a word of caution.
 */
const commonHeaders = [
  "EngineMinimal.h", "GlobalRenderResources.h", "RenderUtils.h", "Engine/Engine.h", "Engine/World.h",
  "Engine/Canvas.h", "CanvasItem.h", "Kismet/GameplayStatics.h", "TimerManager.h", "DrawDebugHelpers.h"
];
const mayBeMissingInclude = /\berror C(?:2027|2061|2065|2079|2504|2653|3083|3861)\b/;

function includeShared(file: string): void {
  const lines = readFileSync(file, "utf8").split("\n");
  const first = lines.findIndex((line) => /^\s*#include\b/.test(line));
  // #line keeps the file's own line numbers in anything the compiler says afterwards.
  lines.splice(first + 1, 0, ...commonHeaders.map((header) => `#include "${header}"`), `#line ${first + 2}`);
  writeFileSync(file, lines.join("\n"));
}

export async function compileChanged(project: UnrealProject, engine: string, run: Run, timeoutMs: number): Promise<CompileCheck> {
  const changed = changedSinceBuilt(project.dir);
  const units = toCompile(project.dir, changed);
  // Nothing written since it was built, or only headers nothing includes: there is nothing to compile.
  if (units.length === 0 && changed.length === 0) return { outcome: "compiled", files: [] };
  if (units.length === 0) return { outcome: "impossible", reason: `${changed.join(", ")} changed, and no .cpp file includes it, so there is nothing to compile it through` };
  if (units.length > mostFiles) return { outcome: "impossible", reason: `${units.length} files changed, too many to check one at a time` };

  const copy = mirror(project.dir);
  try {
    const script = path.join(engine, "Engine", "Build", "BatchFiles", "Build.bat");
    const file = path.join(copy, path.basename(project.file));
    if ([script, file].some((value) => /[%"]/.test(value))) return { outcome: "impossible", reason: "a folder name has a % in it, which the build script cannot take" };
    const build = (more: string) => run("cmd.exe",
      ["/d", "/s", "/c", `""${script}" ${project.editorTarget} Win64 Development -Project="${file}" -WaitMutex ${more}"`],
      // Not from inside the copy: whatever the build leaves running would hold the folder open.
      { cwd: os.tmpdir(), timeoutMs });
    const copied = (unit: string) => path.join(copy, ...unit.split("/"));
    const each = (wanted: string[]) => `-MaxParallelActions=1 -NoPCH -NoSharedPCH ${wanted.map((unit) => `-SingleFile="${copied(unit)}"`).join(" ")}`;
    const errorsOf = (output: string) => output.replace(/\r/g, "").split("\n").map((line) => line.trim())
      .filter((line) => /\berror\b[^:]*:|\bfatal error\b/i.test(line));
    const ended = (result: ProcessResult): CompileCheck | null => result.shortOfMemory !== undefined
      ? { outcome: "stopped", shortOfMemory: result.shortOfMemory }
      : result.timedOut ? { outcome: "impossible", reason: "it ran too long" } : null;
    const failed = (errors: string[]): CompileCheck => errors.length > 0
      ? { outcome: "failed", lines: errors.slice(0, 8).map((line) => line.split(copy).join(project.dir)) }
      : { outcome: "impossible", reason: "the compiler stopped without saying why" };

    // The headers the engine writes for the game's classes come first; then each file by itself.
    const headers = await build("-SkipBuild");
    const early = ended(headers) ?? (headers.code !== 0 ? failed(errorsOf(headers.output)) : null);
    if (early) return early;
    const first = await build(each(units));
    const stopped = ended(first);
    if (stopped) return stopped;
    // "Compiled" is only said of files the compiler's own list shows: a file in no built module is
    // passed over, and a PC set to stop at the first error never gets to the rest.
    const reachedAll = (output: string) => output.split("\n").filter((line) => /\] Compile /.test(line)).length >= units.length;
    const passedOver: CompileCheck = { outcome: "impossible", reason: "the compiler did not reach every changed file" };
    if (first.code === 0) return reachedAll(first.output) ? { outcome: "compiled", files: units } : passedOver;
    const errors = errorsOf(first.output);
    if (!errors.some((line) => mayBeMissingInclude.test(line))) return failed(errors);
    // Only the files an error names, when every error names one of them.
    const named = units.filter((unit) => errors.some((line) => line.toLowerCase().startsWith(copied(unit).toLowerCase())));
    const again = reachedAll(first.output) && named.length > 0
      && errors.every((line) => named.some((unit) => line.toLowerCase().startsWith(copied(unit).toLowerCase()))) ? named : units;
    for (const unit of again) includeShared(copied(unit));
    const second = await build(each(again));
    const done = ended(second);
    if (done) return done;
    if (second.code === 0) return again === named || reachedAll(second.output) ? { outcome: "compiled", files: units } : passedOver;
    const left = errorsOf(second.output);
    const outcome = failed(left);
    if (outcome.outcome === "failed" && left.every((line) => mayBeMissingInclude.test(line))) {
      outcome.lines.push("(These may only be headers these files do not include themselves, which a whole build supplies.)");
    }
    return outcome;
  } finally {
    remove(copy);
  }
}
