// A new C++ class from chat, and what an Unreal game wrote down. The engine is a stand-in: what is
// checked here is the files, the requests that lead to them and the words that come back.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { disarmCommands } from "../src/services/commandRunner.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { createUnrealClass, unrealClassRequest } from "../src/services/unrealClass.js";
import { logEntries, readUnrealLog, unrealLogRequest } from "../src/services/unrealLog.js";
import { testUnreal, useUnrealRunner } from "../src/services/unrealProject.js";
import { workspaceRoot } from "../src/services/workspace.js";

const root = workspaceRoot();
process.env.TRHAI_UNREAL_ROOT = path.join(root, "..", "no-engine");
process.env.TRHAI_UNREAL_MIN_FREE_GB = "0";

const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const there = (file: string) => existsSync(path.join(root, file));

const buildFile = 'public class TP_Game : ModuleRules { public TP_Game(ReadOnlyTargetRules T) : base(T) { PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine" }); } }\n';
put("Brawl/Brawl.uproject", '{ "EngineAssociation": "5.8" }');
put("Brawl/Source/TP_GameEditor.Target.cs", "// editor\n");
put("Brawl/Source/TP_Game/TP_Game.Build.cs", buildFile);
put("Brawl/Source/TP_Game/Brawl/BrawlFighter.h", "#pragma once\nUCLASS()\nclass TP_GAME_API ABrawlFighter : public ACharacter\n{\n};\n");

const builds: string[][] = [];
useUnrealRunner({
  run: async (_program, args) => { builds.push(args); return { code: 0, output: "", timedOut: false }; },
  open: () => ({ pid: 1, exited: () => false, stop: () => {} })
});

test("asking for a C++ class is told from asking for anything else", () => {
  const asks = (message: string) => unrealClassRequest(message, ["Brawl"], null);
  assert.deepEqual(asks("Create a C++ actor class called HealthPickup in Brawl"), { project: "Brawl", name: "HealthPickup", parent: "actor" });
  assert.deepEqual(asks("add a new Unreal character class named Boss to my game"), { project: "Brawl", name: "Boss", parent: "character" });
  assert.deepEqual(asks("make a c++ class called Score"), { project: "Brawl", name: "Score", parent: "actor" });
  assert.equal(asks("create a class called Animal"), null, "could be any language");
  assert.equal(asks("create a class called Animal in pet-app"), null);
  assert.equal(asks("add a health pickup to Brawl"), null);
  assert.equal(asks("create an actor class called Pickup that heals the player"), null, "more than the shape of it is the model's");
});

test("the files are the engine's shape, a taken name is refused and a needed module is added", () => {
  const dir = path.join(root, "Brawl");
  const made = createUnrealClass(dir, "AHealthPickup", "actor");
  assert.ok(made.ok, JSON.stringify(made));
  assert.deepEqual(made.files, ["Source/TP_Game/Brawl/HealthPickup.h", "Source/TP_Game/Brawl/HealthPickup.cpp"]);
  const header = read("Brawl/Source/TP_Game/Brawl/HealthPickup.h");
  assert.match(header, /#include "GameFramework\/Actor\.h"\n#include "HealthPickup\.generated\.h"/);
  assert.match(header, /class TP_GAME_API AHealthPickup : public AActor\n\{\n\tGENERATED_BODY\(\)/);
  assert.match(read("Brawl/Source/TP_Game/Brawl/HealthPickup.cpp"), /void AHealthPickup::BeginPlay\(\)\n\{\n\tSuper::BeginPlay\(\);/);
  for (const [name, reason] of [["HealthPickup", /already a HealthPickup class/], ["BrawlFighter", /already a BrawlFighter class/]] as const) {
    const again = createUnrealClass(dir, name, "actor");
    assert.ok(!again.ok && reason.test(again.reason));
  }
  const thinking = createUnrealClass(dir, "Brain", "ai controller");
  assert.ok(thinking.ok && thinking.added === "AIModule");
  assert.match(read("Brawl/Source/TP_Game/TP_Game.Build.cs"), /\{ "AIModule", "Core"/);
});

test("a class asked for in chat is written, built and noted, and can be taken back", async () => {
  disarmCommands();
  const say = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "unreal-class", userMessage });
  const asked = await say("create a C++ component class called Stamina in Brawl");
  assert.equal(asked.strategy, "confirm", asked.assistantMessage);
  assert.ok(!there("Brawl/Source/TP_Game/Brawl/Stamina.h"), "nothing before the yes");
  builds.length = 0;
  const done = await say("yes");
  assert.match(done.assistantMessage, /Changed: Brawl\/Source\/TP_Game\/Brawl\/Stamina\.h, Brawl\/Source\/TP_Game\/Brawl\/Stamina\.cpp/);
  assert.match(done.assistantMessage, /All steps are done\./);
  assert.equal(builds.length, 2, "built before and after");
  assert.match(read("Brawl/Source/TP_Game/Brawl/Stamina.h"), /class TP_GAME_API UStamina : public UActorComponent/);
  const undone = await say("undo the task");
  assert.match(undone.assistantMessage, /Taken out, because the task made it:/);
  assert.ok(!there("Brawl/Source/TP_Game/Brawl/Stamina.h") && !there("Brawl/Source/TP_Game/Brawl/Stamina.cpp"));
});

test("the log's errors are counted and shown, and the latest crash with them", async () => {
  const lines = [
    "[2026.12.31-10.00.00:001][  0]LogInit: Display: fine",
    "[2026.12.31-10.00.01:002][  1]LogScript: Warning: Accessed None reading 'Target'",
    "[2026.12.31-10.00.01:003][  2]LogScript: Warning: Accessed None reading 'Owner'",
    "[2026.12.31-10.00.02:004][  3]LogTemp: Error: could not load Arena 12",
    "[2026.12.31-10.00.02:005][  4]LogTemp: Error: could not load Arena 13",
    "[2026.12.31-10.00.03:006][  5]LogWindows: Error: Assertion failed: Fighter [File:D:\\x\\Brawl.cpp] [Line: 4]",
    "[2026.12.31-10.00.04:007][  6]LogHttp: Warning: verb=[POST] url=[https://example.test/data?SessionID=abc123]"
  ].join("\n");
  const entries = logEntries(lines);
  assert.deepEqual(entries.map((entry) => [entry.level, entry.times]), [["warning", 2], ["error", 2], ["crash", 1], ["warning", 1]]);
  assert.ok(!entries.some((entry) => entry.text.includes("abc123")));
  put("Brawl/Saved/Logs/Brawl.log", lines);
  put("Brawl/Saved/Logs/Brawl-backup-2026.12.30-10.00.00.log", "LogTemp: Error: an earlier run\n");
  put("Brawl/Saved/Crashes/UECC-1/CrashContext.runtime-xml", "<FGenericCrashContext><ErrorMessage>Unhandled Exception: &apos;null&apos; fighter</ErrorMessage></FGenericCrashContext>");
  const read = readUnrealLog(path.join(root, "Brawl"));
  assert.match(read.crash!.message, /Unhandled Exception: 'null' fighter/);
  const answer = await runAssistantOrchestrator({ mode: "general", sessionId: "unreal-log", userMessage: "why did my game crash?" });
  assert.match(answer.assistantMessage, /Latest crash report[\s\S]*null' fighter[\s\S]*Crashes and failed checks \(1 different\)[\s\S]*could not load Arena 12 \(2 of these\)/);
  assert.ok(!answer.assistantMessage.includes("an earlier run"));
});

test("a log is read only when the message means the game's", () => {
  const asks = (message: string, active: string | null = null) => unrealLogRequest(message, ["Brawl"], active);
  for (const message of ["why did my game crash", "read the unreal log", "what does the log say for Brawl?", "show me the crash report", "why does Brawl keep crashing"]) {
    assert.equal(asks(message), "Brawl", message);
  }
  assert.equal(asks("read the log"), null);
  assert.equal(asks("read the log", "Brawl"), "Brawl");
  assert.equal(asks("why did the stock market crash"), null);
  assert.equal(asks("show me the log of my git repo"), null);
});

test("tests marked for the editor are run in the editor, the rest in a game", async () => {
  const declare = (name: string, flags: string) => `IMPLEMENT_SIMPLE_AUTOMATION_TEST(F${name.replace(/\W/g, "")}, "${name}",\n\t${flags} | EAutomationTestFlags::ProductFilter)\n`;
  put("Vault/Vault.uproject", '{ "EngineAssociation": "5.8" }');
  put("Vault/Source/VaultEditor.Target.cs", "// editor\n");
  put("Vault/Source/Vault/Tests.cpp", declare("Vault.Items", "EAutomationTestFlags::EditorContext")
    + declare("Vault.Arena", "EAutomationTestFlags::ClientContext | EAutomationTestFlags::EditorContext"));
  const runs: { game: boolean; names: string }[] = [];
  const restore = useUnrealRunner({
    run: async (_program, args) => {
      const names = /RunTests ([^"]+)"/.exec(args.join(" "))?.[1];
      if (!names) return { code: 0, output: "", timedOut: false };
      runs.push({ game: args.includes("-game"), names });
      return { code: 0, output: names.split("+").map((name) => `Test Completed. Result={Success} Name={x} Path={${name}}`).join("\n"), timedOut: false };
    },
    open: () => ({ pid: 1, exited: () => false, stop: () => {} })
  });
  try {
    const result = await testUnreal(path.join(root, "Vault"));
    assert.ok(result.ran && result.built, JSON.stringify(result));
    assert.deepEqual(result.passed.sort(), ["Vault.Arena", "Vault.Items"]);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(runs, [{ game: true, names: "Vault.Arena" }, { game: false, names: "Vault.Items" }]);
  } finally {
    restore();
  }
});
