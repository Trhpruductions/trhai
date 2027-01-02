import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { childEnvironment } from "./childEnv.js";
import { killTree } from "./buildVerification.js";
import { lowerPriority } from "./politeProcess.js";
import { freeTheCard } from "./pictureMaker.js";
import { spareMemory, watchMemory } from "./spareMemory.js";
import { builtLibraries, changedSinceBuilt, compileChanged } from "./unrealCompileCheck.js";

// An Unreal project in the workspace: build it, run its automation tests, open the game.
//
// The assistant could only look at a running editor. "Build my game", "run its
// tests" and "open it" had no tool behind them, so the answer was either a
// refusal or a description of a build that never happened. None of these needs
// a model to get anything right: the engine, the build target and the test
// names are all written down in the project.
//
// Building or opening a project runs that project's own code, so the tests are
// held for a yes like any project's (run_tests), and only a request that names
// the game builds or opens it.

export type UnrealProject = {
  dir: string;
  file: string;
  name: string;
  association: string;
  editorTarget: string | null;
  tests: string[];
  /** Those of them marked for the editor only, which a running game cannot find. */
  editorTests: string[];
};

/** `shortOfMemory` is the spare, in GB, at which a run was stopped to spare the programs that are open. */
export type ProcessResult = { code: number | null; output: string; timedOut: boolean; shortOfMemory?: number };

export type UnrealRunner = {
  /** A program run to the end: the build, or the tests. */
  run(program: string, args: string[], options: { cwd: string; timeoutMs: number }): Promise<ProcessResult>;
  /** The game, left running. */
  open(program: string, args: string[], options: { cwd: string }): GameProcess;
  /** Bytes Windows can still hand out; free RAM when a stand-in does not say. */
  spare?(): Promise<number>;
  /** Lets go of the loaded chat model, to make room. It loads again with the next question. */
  makeRoom?(): Promise<void>;
  /** Watches the spare while a game runs; returns what stops the watching. */
  watch?: typeof watchMemory;
};

export type GameProcess = { pid: number | undefined; exited: () => boolean; stop: () => void };

const keptOutput = 400_000;

// The arguments are quoted here, as Unreal and cmd want them, so Node must not quote again - and
// then it does not quote the program either, which under "Program Files" would split in two.
const asWritten = (program: string) => ({ windowsVerbatimArguments: true, argv0: `"${program}"` });

const gigabyte = 1024 ** 3;

/** The spare, in GB, below which a run of Unreal's is stopped. */
const stopBelow = (): number => Number(process.env.TRHAI_UNREAL_STOP_BELOW_GB ?? 3);
/** Measured on a copy of CATFIGHT, 2027-01-02: each compiler takes 2.3 GB as soon as it starts. */
const perCompiler = 2.5;

export const realUnrealRunner: UnrealRunner = {
  spare: spareMemory,
  watch: watchMemory,
  async makeRoom() {
    await freeTheCard().catch(() => {});
    // The model's process takes a moment to end, and the memory to come back.
    await new Promise((resolve) => setTimeout(resolve, 3000));
  },
  run(program, args, { cwd, timeoutMs }) {
    return new Promise((resolve) => {
      const child = spawn(program, args, {
        cwd, env: childEnvironment(), windowsHide: true, ...asWritten(program), stdio: ["ignore", "pipe", "pipe"]
      });
      // Compilers use every core: below normal, so the PC stays usable (politeProcess.ts).
      lowerPriority(child.pid);
      let output = "";
      const take = (chunk: Buffer) => {
        output += chunk.toString("utf8");
        if (output.length > keptOutput) output = output.slice(-keptOutput);
      };
      child.stdout?.on("data", take);
      child.stderr?.on("data", take);
      let timedOut = false;
      let settled = false;
      const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
      // Only what this run started is stopped; the person's programs are never touched.
      let shortOfMemory: number | undefined;
      const floor = stopBelow() * gigabyte;
      const unwatch = watchMemory(floor, (spare) => { shortOfMemory = spare / gigabyte; killTree(child); }, timeoutMs);
      const done = (code: number | null, extra = "") => {
        clearTimeout(timer);
        unwatch();
        if (settled) return;
        settled = true;
        resolve({ code, output: output + extra, timedOut, ...(shortOfMemory === undefined ? {} : { shortOfMemory }) });
      };
      child.on("error", (error) => done(null, `\n${error.message}`));
      child.on("close", (code) => done(code));
    });
  },
  open(program, args, { cwd }) {
    // Its own window, so no windowsHide; its own life, so closing the app does not close the game.
    const child = spawn(program, args, {
      cwd, env: childEnvironment(), ...asWritten(program), stdio: "ignore", detached: true
    });
    let gone = false;
    child.on("error", () => { gone = true; });
    child.on("exit", () => { gone = true; });
    child.unref();
    lowerPriority(child.pid);
    return { pid: child.pid, exited: () => gone, stop: () => killTree(child) };
  }
};

let runner: UnrealRunner = realUnrealRunner;

/** Test seam: stand in for Unreal. Returns a function that puts the real one back. */
export function useUnrealRunner(replacement: UnrealRunner): () => void {
  runner = replacement;
  return () => { runner = realUnrealRunner; games.clear(); };
}

const safeName = /^[A-Za-z0-9_]+$/;
const testDeclaration = /IMPLEMENT_(?:SIMPLE|COMPLEX)_AUTOMATION_TEST\s*\(\s*\w+\s*,\s*"([^"]+)"\s*,([^)]*)\)/g;

function sourceFiles(dir: string, depth = 8): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return depth > 0 ? sourceFiles(full, depth - 1) : [];
    return /\.cpp$/i.test(entry.name) ? [full] : [];
  });
}

/**
 * The automation tests written in the project's own Source folder. A test that
 * declares NonNullRHI needs a graphics card; these run without one, so it is
 * left out rather than reported as a failure.
 */
function automationTests(dir: string): { tests: string[]; editorTests: string[] } {
  const found: string[] = [];
  const editorOnly: string[] = [];
  for (const file of sourceFiles(path.join(dir, "Source"))) {
    const text = readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    for (const [, name, flags] of text.matchAll(testDeclaration)) {
      // The name goes on Unreal's command line, where these would start another command.
      if (/[;,+"%]/.test(name) || flags.includes("NonNullRHI")) continue;
      if (found.includes(name)) continue;
      found.push(name);
      // VEILFALL's tests are editor tests: started as a game, Unreal said "No automation tests matched".
      if (/EditorContext/.test(flags) && !/ClientContext|ApplicationContextMask/.test(flags)) editorOnly.push(name);
    }
  }
  return { tests: found.sort(), editorTests: editorOnly.sort() };
}

/** The Unreal project in a folder, or null when it is not one. */
export function unrealProject(dir: string): UnrealProject | null {
  let file: string | undefined;
  try {
    file = readdirSync(dir).find((name) => name.toLowerCase().endsWith(".uproject"));
  } catch {
    return null;
  }
  if (!file) return null;
  let association = "";
  try {
    const read = JSON.parse(readFileSync(path.join(dir, file), "utf8").replace(/^\uFEFF/, "")) as { EngineAssociation?: unknown };
    association = typeof read.EngineAssociation === "string" ? read.EngineAssociation : "";
  } catch {
    // An unreadable project file is still an Unreal project; the engine will say what is wrong with it.
  }
  let target: string | null = null;
  try {
    const found = readdirSync(path.join(dir, "Source")).find((name) => /Editor\.Target\.cs$/i.test(name));
    const name = found?.replace(/\.Target\.cs$/i, "") ?? "";
    target = safeName.test(name) ? name : null;
  } catch {
    // No Source folder: a Blueprint project, with nothing to compile.
  }
  return { dir, file: path.join(dir, file), name: file.replace(/\.uproject$/i, ""), association, editorTarget: target, ...automationTests(dir) };
}

function registryValue(key: string, value: string): string | null {
  try {
    const out = execFileSync("reg", ["query", key, "/v", value], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    return /REG_SZ\s+(.+?)\s*$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The installed engine a project asks for, or null. */
export function unrealEngineDir(association: string): string | null {
  const usable = (dir: string | null | undefined): dir is string =>
    Boolean(dir) && existsSync(path.join(dir as string, "Engine", "Binaries", "Win64", "UnrealEditor-Cmd.exe"));
  if (process.env.TRHAI_UNREAL_ROOT) return process.env.TRHAI_UNREAL_ROOT;
  if (process.platform !== "win32" || !/^[\w.{}-]+$/.test(association)) return null;
  const recorded = [
    registryValue("HKCU\\SOFTWARE\\Epic Games\\Unreal Engine\\Builds", association),
    registryValue(`HKLM\\SOFTWARE\\EpicGames\\Unreal Engine\\${association}`, "InstalledDirectory")
  ];
  const usual = ["C", "D", "E", "F", "G"].flatMap((drive) =>
    ["", "Epic Games\\", "Program Files\\Epic Games\\"].map((under) => `${drive}:\\${under}UE_${association}`));
  return [...recorded, ...usual].find(usable) ?? null;
}

/** Why the PC should not take on an engine just now, or null. Running out of memory takes other programs down with it. */
export function memoryShortage(freeBytes = os.freemem(), firstBuild = false, compiling = true): string | null {
  // Measured on CATFIGHT, 2026-12-31: a rebuild started with 6.5 GB spare did not fit, and a first
  // build, which makes the engine's large precompiled header, took more than 7. Opening a game that
  // is already built needs less.
  const needed = Number(process.env.TRHAI_UNREAL_MIN_FREE_GB ?? (firstBuild ? 12 : compiling ? 9 : 6));
  const free = freeBytes / 1024 ** 3;
  if (free >= needed) return null;
  return `only ${free.toFixed(1)} GB of memory is free and Unreal needs about ${needed}. Close a game or another heavy program and ask again`;
}

export type BuildResult = { ok: true } | { ok: false; problem: string; lines: string[]; memory?: boolean };

const buildTimeoutMs = Number(process.env.TRHAI_UNREAL_BUILD_TIMEOUT_MS ?? 40 * 60_000);
const testTimeoutMs = Number(process.env.TRHAI_UNREAL_TEST_TIMEOUT_MS ?? 20 * 60_000);

/** No built library yet: everything, the large precompiled header included, is still to be compiled. */
function neverBuilt(dir: string): boolean {
  try {
    return !readdirSync(path.join(dir, "Binaries", "Win64")).some((name) => name.toLowerCase().endsWith(".dll"));
  } catch {
    return true;
  }
}

const spareNow = async (): Promise<number> => runner.spare ? runner.spare() : os.freemem();

/** The spare, after letting the chat model go when there would not be room for a rebuild otherwise. */
async function spareForUnreal(): Promise<number> {
  const spare = await spareNow();
  if (!runner.makeRoom || !memoryShortage(spare)) return spare;
  await runner.makeRoom();
  return spareNow();
}

const stoppedShort = (gigabytes: number) =>
  `Windows was down to ${gigabytes.toFixed(1)} GB of spare memory, so I stopped my own work before it could crash the programs that are open. `
  + "Nothing of yours was closed. Ask again when less is running";

const lastLines = (text: string, count: number) =>
  text.replace(/\r/g, "").split("\n").map((line) => line.trimEnd()).filter((line) => line.trim()).slice(-count);

/** Compiles the project's editor module; nothing to do, and quickly said so, when it is already up to date. */
export async function buildUnreal(project: UnrealProject, engine: string): Promise<BuildResult> {
  if (!project.editorTarget) return { ok: true };
  const script = path.join(engine, "Engine", "Build", "BatchFiles", "Build.bat");
  // cmd expands %NAME% even inside quotes.
  if ([script, project.file].some((value) => /[%"]/.test(value))) {
    return { ok: false, problem: "the project or engine folder has a % in its name, which the build script cannot take", lines: [] };
  }
  // Unreal's own limit counts only free RAM. What the compilers may take is what is left above the
  // point where this is stopped, less about 1 GB for the build tool itself: five of them on 13 GB
  // spare took it to nothing in two seconds, and the build was stopped every time.
  const room = Math.floor(((await spareNow()) / gigabyte - stopBelow() - 1) / perCompiler);
  const jobs = Math.max(1, Math.min(Math.floor(os.cpus().length / 2), room));
  const command = `""${script}" ${project.editorTarget} Win64 Development -Project="${project.file}" -WaitMutex -MaxParallelActions=${jobs}"`;
  const result = await runner.run("cmd.exe", ["/d", "/s", "/c", command], { cwd: project.dir, timeoutMs: buildTimeoutMs });
  if (result.shortOfMemory !== undefined) return { ok: false, problem: stoppedShort(result.shortOfMemory), lines: [], memory: true };
  if (result.code === 0 && !result.timedOut) return { ok: true };
  if (result.timedOut) return { ok: false, problem: "the build was stopped because it ran too long", lines: lastLines(result.output, 8) };
  if (/LNK1104|Unable to delete .*\.dll|Live Coding is active|because it is being used by another process/i.test(result.output)) {
    return { ok: false, problem: "the game or the Unreal editor is still open, so its files cannot be replaced. Close it and ask again", lines: [] };
  }
  const errors = lastLines(result.output, 2000).filter((line) => /\berror\b[^:]*:|\bfatal error\b/i.test(line)).slice(0, 8);
  return { ok: false, problem: "the code did not compile", lines: errors.length > 0 ? errors : lastLines(result.output, 8) };
}

export type UnrealTestResult =
  | { ran: false; reason: string }
  | { ran: true; built: true; passed: string[]; failed: string[]; errors: string[]; timedOut: boolean; partial?: string }
  | { ran: true; built: false; problem: string; lines: string[] };

/** Said whenever only the changed files were compiled: nothing may read such a run as a built game. */
export const notBuiltWords = "The game itself has not been built or tested.";

/** Past this many, the reply gives a count and not the names. */
const namedFiles = 8;

/** A whole build does not fit: compile what changed, so an error is still found and nothing is claimed that was not done. */
async function compileOnly(project: UnrealProject, engine: string, why: string): Promise<UnrealTestResult> {
  const needed = Number(process.env.TRHAI_UNREAL_CHECK_MIN_FREE_GB ?? 4.5);
  if (!project.editorTarget || (await spareForUnreal()) / gigabyte < needed) return { ran: false, reason: why };
  const check = await compileChanged(project, engine, (program, args, options) => runner.run(program, args, options), buildTimeoutMs);
  if (check.outcome === "failed") return { ran: true, built: false, problem: "the code did not compile", lines: check.lines };
  if (check.outcome === "stopped") return { ran: false, reason: stoppedShort(check.shortOfMemory) };
  if (check.outcome === "impossible") return { ran: false, reason: `${why}. Its changed files could not be checked either: ${check.reason}` };
  // A project never built has every file changed: fifty names would bury what matters.
  const compiled = check.files.length > namedFiles
    ? `Its ${check.files.length} changed files do compile.`
    : check.files.length > 0
      ? `Its changed files do compile: ${check.files.join(", ")}.`
      : "Nothing in its code has changed since it was last built.";
  return {
    ran: true, built: true, passed: [], failed: [], errors: [], timedOut: false,
    partial: `The whole game was not rebuilt, because there is not enough spare memory. ${compiled} ${notBuiltWords}`
  };
}

const headless = ["-nullrhi", "-unattended", "-nosplash", "-nosound", "-nopause", "-DisablePlugins=AethqorinBridge"];

/** Builds the project, then runs its automation tests with no window and no graphics card. */
export async function testUnreal(dir: string): Promise<UnrealTestResult> {
  const project = unrealProject(dir);
  if (!project) return { ran: false, reason: "there is no .uproject file in it" };
  const engine = unrealEngineDir(project.association);
  if (!engine) return { ran: false, reason: `Unreal Engine ${project.association || "for this project"} is not installed on this PC` };
  const short = memoryShortage(await spareForUnreal(), Boolean(project.editorTarget) && neverBuilt(dir));
  if (short) return compileOnly(project, engine, short);

  const build = await buildUnreal(project, engine);
  // Stopped for memory says nothing about the code, so it is not a failed build.
  if (!build.ok) return build.memory ? compileOnly(project, engine, build.problem) : { ran: true, built: false, problem: build.problem, lines: build.lines };
  if (project.tests.length === 0) return { ran: true, built: true, passed: [], failed: [], errors: [], timedOut: false };

  const passed: string[] = [];
  const failed: string[] = [];
  const errors: string[] = [];
  let timedOut = false;
  // One start of the engine for those that run in a game, one for those that only the editor knows.
  const passes = [
    { names: project.tests.filter((name) => !project.editorTests.includes(name)), as: ["-game"] },
    { names: project.editorTests, as: [] }
  ].filter((pass) => pass.names.length > 0);
  for (const pass of passes) {
    const folder = mkdtempSync(path.join(os.tmpdir(), "trhai-unreal-"));
    const log = path.join(folder, "tests.log");
    try {
      const result = await runner.run(
        path.join(engine, "Engine", "Binaries", "Win64", "UnrealEditor-Cmd.exe"),
        [`"${project.file}"`, ...pass.as, ...headless,
          `-ExecCmds="Automation RunTests ${pass.names.join("+")}"`, "-testexit=\"Automation Test Queue Empty\"", `-abslog="${log}"`],
        { cwd: project.dir, timeoutMs: testTimeoutMs });
      if (result.shortOfMemory !== undefined) return { ran: false, reason: stoppedShort(result.shortOfMemory) };
      timedOut ||= result.timedOut;
      const text = existsSync(log) ? readFileSync(log, "utf8") : result.output;
      const before = passed.length + failed.length;
      for (const [, outcome, name] of text.matchAll(/Test Completed\. Result=\{([^}]*)\} Name=\{[^}]*\} Path=\{([^}]*)\}/g)) {
        (/^(?:Success|Passed)$/i.test(outcome) ? passed : failed).push(name);
      }
      const said = lastLines(text, 4000)
        .filter((line) => /LogAutomationController: Error:|Fatal error/i.test(line))
        .map((line) => line.replace(/^\[[^\]]*\]\[[^\]]*\]/, ""));
      // A test that was started and never finished is the one that hung or crashed: name it.
      for (const [, name] of text.matchAll(/Test Started\. Name=\{[^}]*\} Path=\{([^}]*)\}/g)) {
        if (!passed.includes(name) && !failed.includes(name)) failed.push(`${name} (started and never finished)`);
      }
      // Nothing reported is not a pass: say what the engine said instead.
      if (passed.length + failed.length === before && said.length === 0) said.push(...lastLines(text, 6));
      errors.push(...said);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
  return { ran: true, built: true, passed, failed, errors: errors.slice(0, 8), timedOut };
}

const games = new Map<string, GameProcess & { log: string }>();

/** `note` says so when what was opened is the last built version, not a fresh build. */
export type OpenResult = { ok: true; alreadyOpen: boolean; loading: boolean; note?: string } | { ok: false; reason: string };

function lastBuiltNote(dir: string): string {
  const changed = changedSinceBuilt(dir);
  return "There is not enough spare memory to rebuild it, so this is the last built version. "
    + (changed.length > 0
      ? `Your newest code changes (${changed.slice(0, 3).join(", ")}${changed.length > 3 ? ` and ${changed.length - 3} more` : ""}) are not in it.`
      : "No code has changed since it was built.");
}

const untouched = (before: Map<string, number>, after: Map<string, number>) =>
  before.size > 0 && [...before].every(([name, made]) => after.get(name) === made);

const openWaitMs = Number(process.env.TRHAI_UNREAL_OPEN_WAIT_MS ?? 3 * 60_000);

/** Builds the project and opens the game in a window of its own. */
export async function openUnrealGame(dir: string): Promise<OpenResult> {
  // What it compiles, if anything, is watched as it runs; the check here is for the game itself.
  const project = unrealProject(dir);
  if (!project) return { ok: false, reason: "there is no .uproject file in it" };
  const key = path.resolve(dir).toLowerCase();
  const running = games.get(key);
  if (running && !running.exited()) return { ok: true, alreadyOpen: true, loading: false };
  const engine = unrealEngineDir(project.association);
  if (!engine) return { ok: false, reason: `Unreal Engine ${project.association || "for this project"} is not installed on this PC` };
  const spare = await spareForUnreal();
  const short = memoryShortage(spare, Boolean(project.editorTarget) && neverBuilt(dir), false);
  if (short) return { ok: false, reason: short };
  const built = builtLibraries(dir);
  let note: string | undefined;
  // A rebuild that cannot fit would only be stopped part way, leaving the project's build files changed.
  if (project.editorTarget && built.size > 0 && memoryShortage(spare)) {
    note = lastBuiltNote(dir);
  } else {
    const build = await buildUnreal(project, engine);
    if (!build.ok) {
      if (!build.memory || !untouched(built, builtLibraries(dir))) return { ok: false, reason: [`${build.problem}.`, ...build.lines].join("\n") };
      note = lastBuiltNote(dir);
    }
  }

  // One log per game, cleared first: an old "Engine is initialized" must not speak for this start.
  const log = path.join(os.tmpdir(), `trhai-unreal-${squash(project.name)}-game.log`);
  try {
    rmSync(log, { force: true });
  } catch {
    // Still held by a game started elsewhere; the engine sets it aside and writes a new one.
  }
  const game = runner.open(
    path.join(engine, "Engine", "Binaries", "Win64", "UnrealEditor.exe"),
    [`"${project.file}"`, "-game", "-windowed", "-ResX=1280", "-ResY=720", "-nosplash", "-DisablePlugins=AethqorinBridge",
      "-ExecCmds=\"t.MaxFPS 60\"", `-abslog="${log}"`],
    { cwd: project.dir });
  games.set(key, { ...game, log });
  const lastTime = closedForMemory.get(key);
  closedForMemory.delete(key);
  if (lastTime) note = [lastTime, note].filter(Boolean).join(" ");
  watchGame(dir, key, game);

  // Say it is open only once the engine has; a game that dies on the way up says so.
  const until = Date.now() + openWaitMs;
  for (;;) {
    if (game.exited()) {
      games.delete(key);
      return { ok: false, reason: "the game closed again while starting" };
    }
    if (existsSync(log) && /Engine is initialized|Bringing up level|Game Engine Initialized/i.test(readFileSync(log, "utf8"))) {
      return { ok: true, alreadyOpen: false, loading: false, ...(note ? { note } : {}) };
    }
    if (Date.now() >= until) return { ok: true, alreadyOpen: false, loading: true, ...(note ? { note } : {}) };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** Why a game was closed under its player, kept to be said the next time it is asked for. */
const closedForMemory = new Map<string, string>();

/**
 * A running game grows as it is played (CatfightUE took 4.5 GB), and Windows running out takes
 * other programs down with it. So the game this app opened is closed first, and only that one.
 * The floor is lower than a build's: a game that is in play is worth more than a build that can wait.
 */
function watchGame(dir: string, key: string, game: { exited(): boolean }): void {
  if (!runner.watch) return;
  const floor = Number(process.env.TRHAI_UNREAL_GAME_STOP_BELOW_GB ?? 1.2) * gigabyte;
  const over = setInterval(() => { if (game.exited()) done(); }, 5000);
  over.unref?.();
  const done = () => {
    clearInterval(over);
    stopWatching();
  };
  const stopWatching = runner.watch(floor, (spare) => {
    closedForMemory.set(key, `I closed the game last time because Windows was down to ${(spare / gigabyte).toFixed(1)} GB of spare memory, `
      + "which could have crashed your other programs.");
    stopUnrealGame(dir);
    done();
  }, 12 * 60 * 60_000);
}

/** Whether a game this app opened is still running. */
export function isUnrealGameOpen(dir: string): boolean {
  const game = games.get(path.resolve(dir).toLowerCase());
  return Boolean(game && !game.exited());
}

/** Closes a game this app opened. Returns whether one was open. */
export function stopUnrealGame(dir: string): boolean {
  const key = path.resolve(dir).toLowerCase();
  const game = games.get(key);
  games.delete(key);
  if (!game || game.exited()) return false;
  game.stop();
  return true;
}

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * A request that is only to build or open an Unreal game: "build CatfightUE",
 * "open my game", "build and play the game". The whole message has to be that;
 * anything more is the model's to read. `projects` are the workspace folders
 * that hold an Unreal project; "the game" means one only when there is one, and
 * nothing else is being worked on.
 */
export function unrealRequest(
  message: string,
  projects: string[],
  active: string | null | undefined
): { action: "build" | "open"; project: string } | null {
  const found = /^\s*(?:(?:please|can you|could you|now)\s+)*((?:re)?build (?:and|then) (?:open|play|launch|start|run)|build|compile|rebuild|open|play|launch|start|run)(?: up)?\s+(.+?)(?:\s+(?:please|now|for me))*\s*[.!?]*\s*$/i.exec(message ?? "");
  if (!found) return null;
  const verb = found[1].toLowerCase();
  const action = /open|play|launch|start|run/.test(verb) ? "open" : "build";
  const said = found[2].toLowerCase().replace(/^(?:the|my)\s+/, "");
  const names = [said, said.replace(/\s+(?:game|project)$/, "")].map(squash);
  const named = projects.find((project) => names.includes(squash(project)));
  if (named) return { action, project: named };
  const theGame = /^(?:unreal )?(?:game|project)$/.test(said) && /^(?:the|my)\s/i.test(found[2]);
  if (theGame && projects.length === 1 && (!active || active === projects[0])) return { action, project: projects[0] };
  return null;
}
