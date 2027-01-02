import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import os from "node:os";
import path from "node:path";

// The workspace is a folder of its own, made before anything reads where it is. Unreal itself is
// stood in for: these check what the app asks of it and what it says afterwards.
const workspace = mkdtempSync(path.join(tmpdir(), "trhai-unreal-test-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.TRHAI_UNREAL_ROOT = path.join(workspace, "..", "no-engine");
process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";

const { watchMemory } = await import("../src/services/spareMemory.js");
const { changedSinceBuilt } = await import("../src/services/unrealCompileCheck.js");
const { openUnrealGame: openUnrealGameNow, stopUnrealGame, isUnrealGameOpen, memoryShortage, testUnreal, realUnrealRunner, unrealProject, unrealRequest, useUnrealRunner } = await import("../src/services/unrealProject.js");
const { detectTestCommand, runProjectTests, describeTestRun } = await import("../src/services/testRunner.js");
const { runTool } = await import("../src/services/agentTools.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { resetPendingConfirmations } = await import("../src/services/pendingConfirmation.js");
const { disarmCommands } = await import("../src/services/commandRunner.js");

function project(name: string, files: Record<string, string>): string {
  const dir = path.join(workspace, name);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

const game = project("MyFighter", {
  "MyFighter.uproject": '{ "EngineAssociation": "5.8" }',
  "Source/MyFighterEditor.Target.cs": "// target",
  "Source/MyFighter/Tests/Match.cpp": `
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FMatchTest, "MyFighter.Match.Plays",
  EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FPictures, "Shots.Arena",
  EAutomationTestFlags::NonNullRHI | EAutomationTestFlags::ProductFilter)
// IMPLEMENT_SIMPLE_AUTOMATION_TEST(FOld, "MyFighter.Old", 0)
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNasty, "A;Quit", 0)
`
});

const results = (outcome: string) =>
  `LogAutomationController: Display: Test Completed. Result={${outcome}} Name={Plays} Path={MyFighter.Match.Plays}\n`;

type Call = { program: string; args: string[] };

/** Unreal, stood in for: the build answers `build`, the tests write `log` where they were told to. */
function engine(build: { code: number; output: string }, log = results("Success")) {
  const calls: Call[] = [];
  const restore = useUnrealRunner({
    async run(program, args) {
      calls.push({ program, args });
      if (program === "cmd.exe") return { ...build, timedOut: false };
      const file = /-abslog="(.+)"$/.exec(args.find((arg) => arg.startsWith("-abslog=")) ?? "")?.[1];
      if (file) writeFileSync(file, log);
      return { code: 0, output: "", timedOut: false };
    },
    open(program, args) {
      calls.push({ program, args });
      const file = /-abslog="(.+)"$/.exec(args.find((arg) => arg.startsWith("-abslog=")) ?? "")?.[1];
      if (file) writeFileSync(file, "LogInit: Display: Engine is initialized. Leaving FEngineLoop::Init()\n");
      let closed = false;
      return { pid: 1, exited: () => closed, stop: () => { closed = true; } };
    }
  });
  return { calls, restore };
}

test("an Unreal project's engine, build target and tests are read from the project itself", () => {
  const found = unrealProject(game);
  assert.equal(found?.association, "5.8");
  assert.equal(found?.editorTarget, "MyFighterEditor");
  // The one needing a graphics card, the commented-out one and the name that would start a command are left out.
  assert.deepEqual(found?.tests, ["MyFighter.Match.Plays"]);
  assert.equal(unrealProject(project("web", { "index.js": "" })), null);
  assert.deepEqual(detectTestCommand(game), { ok: true, command: { label: "Unreal build, then its automation tests", kind: "unreal" } });
});

test("running an Unreal project's tests builds first, runs them without a window, and reads the result", async () => {
  const unreal = engine({ code: 0, output: "Result: Succeeded" });
  try {
    const command = { label: "Unreal build, then its automation tests", kind: "unreal" } as const;
    const said = describeTestRun("MyFighter", command, await runProjectTests(game, command));
    assert.match(said.content, /^All tests passed: 1 passed, 0 failed \(1 in all\)/);
    assert.equal(unreal.calls.length, 2);
    assert.match(unreal.calls[0].args.at(-1) ?? "", /Build\.bat" MyFighterEditor Win64 Development -Project=".+MyFighter\.uproject"/);
    assert.ok(unreal.calls[1].args.includes('-ExecCmds="Automation RunTests MyFighter.Match.Plays"'));
    assert.ok(unreal.calls[1].args.includes("-nullrhi"));
  } finally {
    unreal.restore();
  }
});

test("a failed test, a failed build and a locked file are each said for what they are", async () => {
  const command = { label: "Unreal build, then its automation tests", kind: "unreal" } as const;
  const say = async (build: { code: number; output: string }, log?: string) => {
    const unreal = engine(build, log);
    try {
      return { said: describeTestRun("MyFighter", command, await runProjectTests(game, command)).content, runs: unreal.calls.length };
    } finally {
      unreal.restore();
    }
  };
  assert.match((await say({ code: 0, output: "" }, results("Fail"))).said, /^Tests FAILED: 0 passed, 1 failed[\s\S]*- MyFighter\.Match\.Plays/);
  const broken = await say({ code: 6, output: "D:\\x\\Game.cpp(3): error C2065: 'Nope': undeclared identifier\n" });
  assert.match(broken.said, /^The build of MyFighter FAILED: the code did not compile[\s\S]*error C2065/);
  assert.equal(broken.runs, 1, "no tests are run on a build that failed");
  assert.match((await say({ code: 6, output: "LINK : fatal error LNK1104: cannot open file 'x.dll'" })).said, /still open/);
  const hung = await say({ code: 0, output: "" },
    `${results("Success")}LogAutomationController: Display: Test Started. Name={Stuck} Path={MyFighter.Stuck}\n`);
  assert.match(hung.said, /^Tests FAILED: 1 passed, 1 failed[\s\S]*MyFighter\.Stuck \(started and never finished\)/);
  // An engine that reported nothing did not pass.
  assert.doesNotMatch((await say({ code: 0, output: "" }, "LogInit: nothing here\n")).said, /passed: the command|All tests passed|built without errors/);
});

test("a program installed where the path has spaces is started whole, with its quoted arguments", { skip: process.platform !== "win32" }, async () => {
  // Node itself lives under "Program Files" on most PCs; a copy in a folder with a space makes sure of it here.
  const folder = path.join(mkdtempSync(path.join(tmpdir(), "trhai-spaces-")), "Program Files");
  mkdirSync(folder, { recursive: true });
  const program = path.join(folder, "node.exe");
  copyFileSync(process.execPath, program);
  const result = await realUnrealRunner.run(program,
    ["-e", "\"console.log(JSON.stringify(process.argv.slice(1)))\"", "\"two words\""], { cwd: folder, timeoutMs: 30_000 });
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(JSON.parse(result.output), ["two words"]);
});

test("short of memory, Unreal is not started", () => {
  process.env.TRHAI_UNREAL_MIN_FREE_GB = "6";
  try {
    assert.match(memoryShortage(2 * 1024 ** 3) ?? "", /only 2\.0 GB of memory is free/);
    assert.equal(memoryShortage(12 * 1024 ** 3), null);
    delete process.env.TRHAI_UNREAL_MIN_FREE_GB;
    assert.equal(memoryShortage(10 * 1024 ** 3), null);
    assert.match(memoryShortage(8 * 1024 ** 3) ?? "", /needs about 9/);
    assert.equal(memoryShortage(8 * 1024 ** 3, false, false), null, "opening a built game needs less");
    assert.match(memoryShortage(10 * 1024 ** 3, true) ?? "", /needs about 12/);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
  }
});

test("only a message that is just a build or open request is taken for one", () => {
  const projects = ["MyFighter"];
  for (const asked of ["open MyFighter", "Please open my game.", "can you play the game?", "launch my fighter", "open the MyFighter game", "build and play my game"]) {
    assert.equal(unrealRequest(asked, projects, null)?.action, asked === "launch my fighter" ? undefined : "open", asked);
  }
  assert.deepEqual(unrealRequest("build MyFighter", projects, null), { action: "build", project: "MyFighter" });
  assert.deepEqual(unrealRequest("compile my game please", projects, null), { action: "build", project: "MyFighter" });
  for (const other of ["how do I build MyFighter?", "open the MyFighter folder", "build me a game", "build a game called MyFighter",
    "open a game", "open MyFighter and add a pause", "run the tests"]) {
    assert.equal(unrealRequest(other, projects, null), null, other);
  }
  // With two games, or something else being worked on, "my game" names neither.
  assert.equal(unrealRequest("open my game", ["MyFighter", "Other"], null), null);
  assert.equal(unrealRequest("open my game", projects, "todo-app"), null);
});

const chat = (userMessage: string, sessionId: string) => runAssistantOrchestrator({ mode: "general", sessionId, userMessage });

test("asked in chat: the game opens, and a build is held for a yes and then run", async () => {
  resetPendingConfirmations();
  // Machine access off, so that running a project's code has to be asked about.
  disarmCommands();
  const unreal = engine({ code: 0, output: "" });
  try {
    const opened = await chat("open MyFighter", "unreal-open");
    assert.equal(opened.assistantMessage, "MyFighter is open in its own window.");
    assert.match(unreal.calls.at(-1)?.program ?? "", /UnrealEditor\.exe$/);
    assert.match((await chat("open my game", "unreal-open")).assistantMessage, /already open/);
    const closed = await runTool({ name: "stop_app", arguments: { project: "MyFighter" } }, { memories: [], knowledge: [], sessionId: "unreal-open" });
    assert.equal(closed.content, "Closed MyFighter.");

    unreal.calls.length = 0;
    const asked = await chat("build MyFighter", "unreal-build");
    assert.match(asked.assistantMessage, /This would run `Unreal build, then its automation tests` in MyFighter/);
    assert.equal(unreal.calls.length, 0, "nothing runs before the yes");
    assert.match((await chat("yes", "unreal-build")).assistantMessage, /^All tests passed: 1 passed/);
    assert.equal(unreal.calls.length, 2);
  } finally {
    unreal.restore();
    resetPendingConfirmations();
  }
});

test("when memory is tight fewer compilers run, and a build that runs it down says so", async () => {
  const commands: string[] = [];
  let spare = 8;
  let shortOfMemory: number | undefined;
  const restore = useUnrealRunner({
    spare: async () => spare * 1024 ** 3,
    async run(_program, args) {
      commands.push(args.join(" "));
      return { code: shortOfMemory === undefined ? 0 : 1, output: "", timedOut: false, ...(shortOfMemory === undefined ? {} : { shortOfMemory }) };
    },
    open: () => ({ pid: 1, exited: () => false, stop: () => {} })
  });
  try {
    await testUnreal(game);
    assert.match(commands[0], /-MaxParallelActions=1"/, "8 GB spare has room for one compiler above where it stops");
    // 13 GB had five started, at 2.3 GB each, and the build was stopped for it.
    spare = 13;
    commands.length = 0;
    await testUnreal(game);
    assert.match(commands[0], new RegExp(`-MaxParallelActions=${Math.max(1, Math.min(Math.floor(os.cpus().length / 2), 3))}"`));
    spare = 8;
    shortOfMemory = 1.4;
    const stopped = await testUnreal(game);
    assert.equal(stopped.ran, false, "it says nothing about the code");
    assert.match(stopped.ran ? "" : stopped.reason, /1\.4 GB of spare memory[\s\S]*Nothing of yours was closed/);
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "6";
    spare = 3;
    const refused = await testUnreal(game);
    assert.match(refused.ran ? "" : refused.reason, /only 3\.0 GB of memory is free/);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
    restore();
  }
});

test("the watch on spare memory speaks once when it falls below the floor", async () => {
  let calls = 0;
  const stop = watchMemory(Number.MAX_SAFE_INTEGER, () => { calls += 1; }, 30_000);
  try {
    for (let waited = 0; calls === 0 && waited < 20_000; waited += 250) await new Promise((resolve) => setTimeout(resolve, 250));
    await new Promise((resolve) => setTimeout(resolve, 3000));
    assert.equal(calls, 1);
  } finally {
    stop();
  }
});

test("when a whole build does not fit, the changed files are compiled in a copy, and nothing is called built", async () => {
  const dir = project("Tight", {
    "Tight.uproject": '{ "EngineAssociation": "5.8" }',
    "Source/TightEditor.Target.cs": "// target",
    "Source/Tight/Hud.h": "#pragma once",
    "Source/Tight/Hud.cpp": '#include "Hud.h"',
    "Source/Tight/Other.cpp": "// untouched",
    "Content/Big.uasset": "content",
    "Binaries/Win64/UnrealEditor-Tight.dll": "built"
  });
  const old = new Date(Date.now() - 3_600_000);
  const made = new Date(Date.now() - 1_800_000);
  for (const file of ["Source/TightEditor.Target.cs", "Source/Tight/Hud.h", "Source/Tight/Hud.cpp", "Source/Tight/Other.cpp"]) utimesSync(path.join(dir, file), old, old);
  utimesSync(path.join(dir, "Binaries/Win64/UnrealEditor-Tight.dll"), made, made);
  assert.deepEqual(changedSinceBuilt(dir), []);
  writeFileSync(path.join(dir, "Source/Tight/Hud.h"), "#pragma once\n// changed");

  const runs: { command: string; cwd: string; content: boolean }[] = [];
  const compiledLine = "[1/1] Compile [x64] Hud.cpp";
  let answer = { code: 0, output: compiledLine, timedOut: false };
  const restore = useUnrealRunner({
    spare: async () => 6 * 1024 ** 3,
    async run(_program, args) {
      const cwd = path.dirname(/-Project="([^"]+)"/.exec(args.join(" "))![1]);
      runs.push({ command: args.join(" "), cwd, content: existsSync(path.join(cwd, "Content")) });
      return args.join(" ").includes("-SingleFile")
        ? { ...answer, output: answer.output.replace("COPY", cwd) }
        : { code: 0, output: "", timedOut: false };
    },
    open: () => ({ pid: 1, exited: () => true, stop: () => {} })
  });
  process.env.TRHAI_UNREAL_MIN_FREE_GB = "9";
  try {
    const passed = await testUnreal(dir);
    assert.ok(passed.ran && passed.built && passed.partial, JSON.stringify(passed));
    assert.match(passed.partial, /changed files do compile: Source\/Tight\/Hud\.cpp\. The game itself has not been built or tested\./);
    assert.equal(runs.length, 2, "the engine's headers, then the one file that includes the changed header");
    assert.match(runs[1].command, /-MaxParallelActions=1 -NoPCH -NoSharedPCH -SingleFile="[^"]+Hud\.cpp"/);
    assert.ok(runs.every((run) => run.cwd !== dir && !run.content), "in a copy without the content");
    assert.ok(!existsSync(runs[0].cwd), "and the copy is gone afterwards");

    answer = { code: 0, output: "", timedOut: false };
    const passedOver = await testUnreal(dir);
    assert.ok(!passedOver.ran && /did not reach every changed file/.test(passedOver.reason), "a file the compiler never compiled is not called compiled");

    // "Not declared" may only be an include the shared header gives: looked at again with it.
    answer = { code: 1, output: `${path.join("COPY", "Source", "Tight", "Hud.cpp")}(2,1): error C2065: 'GWhiteTexture': undeclared identifier`, timedOut: false };
    runs.length = 0;
    const still = await testUnreal(dir);
    assert.ok(still.ran && !still.built, "it is still there with the header, so it is real");
    assert.equal(runs.length, 3, "headers, the file, and the file again with the shared header");

    answer = { code: 1, output: `${path.join("COPY", "Source", "Tight", "Hud.cpp")}(3,1): error C2143: syntax error`, timedOut: false };
    runs.length = 0;
    const failed = await testUnreal(dir);
    assert.ok(failed.ran && !failed.built);
    const line = failed.ran && !failed.built ? failed.lines[0] : "";
    assert.match(line, /Hud\.cpp\(3,1\): error C2143/);
    assert.ok(line.startsWith(dir), `the path is the game's, not the copy's: ${line}`);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
    restore();
  }
});

test("with many changed files the reply says how many compile, not every name", async () => {
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Source/Many/Part${i}.cpp`, "// new"]));
  const dir = project("Many", { "Many.uproject": '{ "EngineAssociation": "5.8" }', "Source/ManyEditor.Target.cs": "// target", ...files });
  const restore = useUnrealRunner({
    spare: async () => 6 * 1024 ** 3,
    async run(_program, args) {
      const one = args.join(" ").includes("-SingleFile");
      return { code: 0, output: one ? Array.from({ length: 12 }, (_, i) => `[${i + 1}/12] Compile [x64] Part${i}.cpp`).join("\n") : "", timedOut: false };
    },
    open: () => ({ pid: 1, exited: () => true, stop: () => {} })
  });
  process.env.TRHAI_UNREAL_MIN_FREE_GB = "9";
  try {
    const built = await testUnreal(dir);
    assert.ok(built.ran && built.built && built.partial, JSON.stringify(built));
    assert.match(built.partial, /Its 12 changed files do compile\. The game itself has not been built or tested\./);
    assert.doesNotMatch(built.partial, /Part3\.cpp/);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
    restore();
  }
});

test("with no room to rebuild, the last built game is opened and said to be that", async () => {
  const dir = path.join(workspace, "Tight");
  const opened: string[][] = [];
  const restore = useUnrealRunner({
    spare: async () => 7 * 1024 ** 3,
    run: async () => { throw new Error("nothing is built"); },
    open: (_program, args) => {
      opened.push(args);
      const log = /-abslog="(.+)"$/.exec(args.find((arg) => arg.startsWith("-abslog=")) ?? "")?.[1];
      if (log) writeFileSync(log, "LogInit: Display: Engine is initialized.\n");
      return { pid: 1, exited: () => false, stop: () => {} };
    }
  });
  delete process.env.TRHAI_UNREAL_MIN_FREE_GB;
  try {
    const result = await openUnrealGameNow(dir);
    assert.ok(result.ok, JSON.stringify(result));
    assert.match(result.ok ? result.note ?? "" : "", /last built version\. Your newest code changes \(Source\/Tight\/Hud\.h\) are not in it\./);
    assert.equal(opened.length, 1);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
    restore();
  }
});

test("a running game is closed before memory runs out, and the next opening says why", async () => {
  const dir = path.join(workspace, "Tight");
  let short: ((spare: number) => void) | undefined;
  let stopped = 0;
  let watching = 0;
  const restore = useUnrealRunner({
    spare: async () => 7 * 1024 ** 3,
    run: async () => ({ code: 0, output: "", timedOut: false }),
    watch: (floor, onShort) => {
      assert.equal(floor, 1.2 * 1024 ** 3);
      short = onShort;
      watching += 1;
      return () => { watching -= 1; };
    },
    open: (_program, args) => {
      const log = /-abslog="(.+)"$/.exec(args.find((arg) => arg.startsWith("-abslog=")) ?? "")?.[1];
      if (log) writeFileSync(log, "LogInit: Display: Engine is initialized.\n");
      let gone = false;
      return { pid: 1, exited: () => gone, stop: () => { gone = true; stopped += 1; } };
    }
  });
  delete process.env.TRHAI_UNREAL_MIN_FREE_GB;
  try {
    stopUnrealGame(dir);
    stopped = 0;
    assert.ok((await openUnrealGameNow(dir)).ok);
    short!(0.9 * 1024 ** 3);
    assert.equal(stopped, 1, "only the game the app opened is stopped");
    assert.equal(isUnrealGameOpen(dir), false);
    assert.equal(watching, 0, "and the watching ends with it");
    const again = await openUnrealGameNow(dir);
    assert.match(again.ok ? again.note ?? "" : "", /closed the game last time because Windows was down to 0\.9 GB/);
    stopUnrealGame(dir);
  } finally {
    process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";
    restore();
  }
});
