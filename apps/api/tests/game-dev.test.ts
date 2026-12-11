import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { designFileName, designMarkdown, emptyRecord, findStep, gameSteps, generatedMarker, readRecord, recordFileName, scaffoldGodot, splitList } from "../src/services/gameDev.js";
import { runGameTool, type GameFolders } from "../src/services/gameDevTools.js";
import { asksForGameFiles, wantsGameDev } from "../src/services/actionIntent.js";
import { actionAskedFor } from "../src/services/requiredAction.js";

const day = new Date("2026-12-10T12:00:00Z");

function stage() {
  const base = mkdtempSync(path.join(tmpdir(), "game-dev-"));
  const folders: GameFolders = {
    resolve: (folder) => {
      if (folder.includes("..") || path.isAbsolute(folder)) return { ok: false, reason: "That folder is outside the workspace." };
      return { ok: true, path: path.join(base, folder) };
    },
    existing: () => {
      const games = path.join(base, "games");
      if (!existsSync(games)) return [];
      return readdirSync(games).filter((name) => existsSync(path.join(games, name, recordFileName))).map((name) => `games/${name}`);
    }
  };
  return { base, folders, done: () => rmSync(base, { recursive: true, force: true }) };
}

const run = (folders: GameFolders, args: Record<string, unknown>) => runGameTool("game_project", args, folders, day);

test("starting a game writes its record and names the first step", () => {
  const s = stage();
  try {
    const result = run(s.folders, { action: "start", name: "Space Miner", engine: "godot" });
    assert.equal(result.ok, true);
    assert.match(result.content, /games\/space-miner/);
    assert.match(result.content, /Write the one-sentence pitch/);
    const record = readRecord(path.join(s.base, "games", "space-miner"));
    assert.ok(record.ok);
    if (record.ok) { assert.equal(record.record.game, "Space Miner"); assert.equal(record.record.engine, "godot"); assert.equal(record.record.phase, "concept"); }
  } finally { s.done(); }
});

test("a second start in the same folder changes nothing", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", pitch: "Mine rocks, buy upgrades." });
    const again = run(s.folders, { action: "start", name: "Space Miner", pitch: "Something else." });
    assert.equal(again.ok, false);
    assert.match(again.content, /already has a game project/);
    const record = readRecord(path.join(s.base, "games", "space-miner"));
    assert.ok(record.ok && record.record.pitch === "Mine rocks, buy upgrades.");
  } finally { s.done(); }
});

test("a bad engine or folder is refused before anything is made", () => {
  const s = stage();
  try {
    assert.match(run(s.folders, { action: "start", name: "X", engine: "gamemaker" }).content, /engine is one of/);
    assert.match(run(s.folders, { action: "start", name: "X", folder: "../elsewhere" }).content, /outside the workspace/);
    assert.match(run(s.folders, { action: "start" }).content, /needs the game's name/);
    assert.equal(existsSync(path.join(s.base, "games")), false);
  } finally { s.done(); }
});

test("a step that needs something is not done until it is there", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner" });
    const early = run(s.folders, { action: "step", step: "pitch" });
    assert.equal(early.ok, false);
    assert.match(early.content, /pitch is empty/);
    run(s.folders, { action: "set", pitch: "Mine asteroids and outrun the tax collector." });
    const done = run(s.folders, { action: "step", step: "pitch" });
    assert.equal(done.ok, true);
    assert.match(done.content, /Marked done/);
    assert.match(done.content, /pillars/);
  } finally { s.done(); }
});

test("a step for the person needs what they saw, and is not taken on the assistant's word", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", engine: "godot" });
    const bare = run(s.folders, { action: "step", step: "run" });
    assert.equal(bare.ok, false);
    // the engine project step comes first in the sense of files; "run" is a person step and says so
    assert.match(bare.content, /for the person to do and confirm/);
    const noted = run(s.folders, { action: "step", step: "run", note: "The window opened and the square moved." });
    assert.equal(noted.ok, true);
  } finally { s.done(); }
});

test("lists add to what is there and do not repeat, or replace when told", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner" });
    run(s.folders, { action: "set", pillars: "Tension\nGreed" });
    run(s.folders, { action: "set", pillars: "greed; Escape" });
    const folder = path.join(s.base, "games", "space-miner");
    let record = readRecord(folder);
    assert.ok(record.ok && record.record.pillars.join("|") === "Tension|Greed|Escape");
    run(s.folders, { action: "set", pillars: "Only this", replace: true });
    record = readRecord(folder);
    assert.ok(record.ok && record.record.pillars.join("|") === "Only this");
    assert.match(run(s.folders, { action: "set" }).content, /Nothing to change/);
  } finally { s.done(); }
});

test("the design document is written from the record and says what is undecided", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", pitch: "Mine asteroids.", platform: "PC" });
    const result = run(s.folders, { action: "design" });
    assert.equal(result.ok, true);
    assert.match(result.content, /Still undecided/);
    const written = readFileSync(path.join(s.base, "games", "space-miner", designFileName), "utf8");
    assert.ok(written.startsWith(generatedMarker));
    assert.match(written, /## Pitch\r?\n\r?\nMine asteroids\./);
    assert.match(written, /_Not decided yet: What does the player do over and over/);
  } finally { s.done(); }
});

test("a design document the person wrote is never written over", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner" });
    const folder = path.join(s.base, "games", "space-miner");
    writeFileSync(path.join(folder, designFileName), "# My own design\nDo not touch.\n");
    const result = run(s.folders, { action: "design" });
    assert.match(result.content, /left alone/);
    assert.equal(readFileSync(path.join(folder, designFileName), "utf8"), "# My own design\nDo not touch.\n");
    assert.ok(existsSync(path.join(folder, "GAME_DESIGN.generated.md")));
    // a regeneration of its own file is allowed
    const second = run(s.folders, { action: "design" });
    assert.match(second.content, /GAME_DESIGN\.generated\.md/);
  } finally { s.done(); }
});

test("scaffolding Godot writes a project that checks out, and never replaces a file", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", engine: "godot" });
    const folder = path.join(s.base, "games", "space-miner");
    const first = run(s.folders, { action: "scaffold" });
    assert.equal(first.ok, true, first.content);
    for (const file of ["project.godot", "scenes/main.tscn", "scripts/player.gd", "icon.svg", ".gitignore", "README.md"]) assert.ok(existsSync(path.join(folder, file)), file);
    const config = readFileSync(path.join(folder, "project.godot"), "utf8");
    assert.match(config, /config_version=5/);
    assert.match(config, /config\/name="Space Miner"/);
    assert.match(config, /run\/main_scene="res:\/\/scenes\/main\.tscn"/);
    assert.match(first.content, /Checked:/);
    assert.match(first.content, /not run it|I have not run it/);

    writeFileSync(path.join(folder, "scripts/player.gd"), "# mine\n");
    const second = run(s.folders, { action: "scaffold" });
    assert.equal(second.ok, true);
    assert.equal(readFileSync(path.join(folder, "scripts/player.gd"), "utf8"), "# mine\n");
    assert.match(second.content, /Left as they were: .*player\.gd/);
  } finally { s.done(); }
});

test("the scaffold's own check catches a scene that points at a missing file", () => {
  const s = stage();
  try {
    const folder = path.join(s.base, "g");
    mkdirSync(folder, { recursive: true });
    const first = scaffoldGodot(folder, "G");
    assert.ok(first.ok);
    rmSync(path.join(folder, "icon.svg"));
    // icon.svg is rewritten by a second scaffold because it is missing, so break the scene instead
    writeFileSync(path.join(folder, "scenes/main.tscn"), '[ext_resource type="Script" path="res://scripts/gone.gd" id="1"]\n');
    const second = scaffoldGodot(folder, "G");
    assert.equal(second.ok, false);
    if (!second.ok) assert.match(second.reason, /gone\.gd/);
  } finally { s.done(); }
});

test("a file that is not a Godot 4 project is refused and left as it is", () => {
  const s = stage();
  try {
    const folder = path.join(s.base, "g");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "project.godot"), "config_version=4\n");
    const result = scaffoldGodot(folder, "G");
    assert.equal(result.ok, false);
    assert.equal(readFileSync(path.join(folder, "project.godot"), "utf8"), "config_version=4\n");
  } finally { s.done(); }
});

test("only Godot is made here; another engine is said plainly and nothing is written", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", engine: "unity" });
    const result = run(s.folders, { action: "scaffold" });
    assert.equal(result.ok, false);
    assert.match(result.content, /Godot only/);
    assert.equal(existsSync(path.join(s.base, "games", "space-miner", "project.godot")), false);
    assert.match(run(s.folders, { action: "start", name: "Other" }).content, /Started/);
    assert.match(run(s.folders, { action: "scaffold", folder: "games/other" }).content, /No engine is chosen/);
  } finally { s.done(); }
});

test("the engine-project step is done only when the engine's file is on disk", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", engine: "godot" });
    assert.match(run(s.folders, { action: "step", step: "project" }).content, /No godot project is in the folder/);
    run(s.folders, { action: "scaffold" });
    assert.equal(run(s.folders, { action: "step", step: "project" }).ok, true);
  } finally { s.done(); }
});

test("a phase moves on only when every step of it is done", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner" });
    const early = run(s.folders, { action: "advance" });
    assert.equal(early.ok, false);
    assert.match(early.content, /not finished/);
    assert.match(early.content, /pitch/);
    run(s.folders, { action: "set", pitch: "Mine rocks.", pillars: "Tension\nGreed", audience: "Players who like idle games", platform: "PC" });
    for (const step of ["pitch", "pillars", "audience"]) assert.equal(run(s.folders, { action: "step", step }).ok, true, step);
    const moved = run(s.folders, { action: "advance" });
    assert.equal(moved.ok, true);
    assert.match(moved.content, /design phase/);
    const record = readRecord(path.join(s.base, "games", "space-miner"));
    assert.ok(record.ok && record.record.phase === "design");
  } finally { s.done(); }
});

test("show gives progress, the next step with how to test it, and the open questions", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner", pitch: "Mine rocks." });
    const shown = run(s.folders, { action: "show" });
    assert.equal(shown.ok, true);
    assert.match(shown.content, /> concept: 0\/3/);
    assert.match(shown.content, /How to test it:/);
    assert.match(shown.content, /design questions? still open/);
  } finally { s.done(); }
});

test("with two games, the folder must be named; with one it is found", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "One" });
    assert.match(run(s.folders, { action: "show" }).content, /^One/);
    run(s.folders, { action: "start", name: "Two" });
    const ambiguous = run(s.folders, { action: "show" });
    assert.equal(ambiguous.ok, false);
    assert.match(ambiguous.content, /more than one game project/);
    assert.match(run(s.folders, { action: "show", folder: "games/two" }).content, /^Two/);
  } finally { s.done(); }
});

test("decisions are kept with the date", () => {
  const s = stage();
  try {
    run(s.folders, { action: "start", name: "Space Miner" });
    assert.equal(run(s.folders, { action: "decide" }).ok, false);
    const result = run(s.folders, { action: "decide", decision: "No multiplayer in the first version." });
    assert.match(result.content, /1 decision so far/);
    const record = readRecord(path.join(s.base, "games", "space-miner"));
    assert.ok(record.ok && record.record.decisions[0].on.startsWith("2026-12-10"));
  } finally { s.done(); }
});

test("a record that is not valid is left alone and said so", () => {
  const s = stage();
  try {
    const folder = path.join(s.base, "games", "broken");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, recordFileName), "{ not json");
    const result = run(s.folders, { action: "show", folder: "games/broken" });
    assert.equal(result.ok, false);
    assert.match(result.content, /could not be read/);
    assert.equal(readFileSync(path.join(folder, recordFileName), "utf8"), "{ not json");
  } finally { s.done(); }
});

test("steps are found by id or by words, and an unclear word asks", () => {
  assert.equal(findStep("pitch").ok, true);
  const byWords = findStep("core loop");
  assert.ok(byWords.ok && byWords.step.id === "loop");
  assert.equal(findStep("zzz").ok, false);
  assert.equal(findStep("").ok, false);
  const many = findStep("the");
  assert.equal(many.ok, false);
  assert.equal(new Set(gameSteps.map((step) => step.id)).size, gameSteps.length);
});

test("lists typed as text are split on lines, semicolons and bars, bullets removed", () => {
  assert.deepEqual(splitList("- one\n2. two; three | four"), ["one", "two", "three", "four"]);
  assert.deepEqual(splitList(""), []);
});

test("the design text for an empty record asks every question and lists none as answered", () => {
  const { text, unanswered } = designMarkdown(emptyRecord("Blank", day.toISOString()));
  assert.equal(unanswered.length, 13);
  assert.ok(text.startsWith(generatedMarker));
});

test("requests about making a game with the person offer the tool; games to play or build as apps do not", () => {
  for (const yes of [
    "help me make a game", "I want to make a survival game in Godot", "write a game design document for my game",
    "start a game project called Space Miner", "where am I in my game?", "what is the next step in my game", "teach me to make a platformer game",
    "make a Godot project for me", "I want to learn to make games", "can you write me a GDD"
  ]) assert.equal(wantsGameDev(yes), true, yes);
  for (const no of [
    "build me a snake game in the browser", "make an html game", "what is a game design document?", "game night at 8 on the calendar",
    "what time does the game start", "explain what godot is", "play a game with me", "my goals for the year"
  ]) assert.equal(wantsGameDev(no), false, no);
});

test("only a plain ask for the game's files forces the tool", () => {
  assert.equal(asksForGameFiles("write me a game design document"), true);
  assert.equal(asksForGameFiles("scaffold a godot project"), true);
  assert.equal(asksForGameFiles("start a game project for Space Miner"), true);
  assert.equal(asksForGameFiles("help me learn to make games"), false);
  assert.equal(asksForGameFiles("what is a game design document"), false);
  assert.deepEqual(actionAskedFor("write me a game design document")?.tools, ["game_project"]);
  assert.equal(actionAskedFor("I want to make a game"), null);
});

test("the schema's own parameter names do not take add_schedule's distinguishing key, so a schedule written as bare arguments is still read", async () => {
  const { availableTools } = await import("../src/services/agentTools.js");
  const owners = availableTools(true).filter((definition) => Object.keys((definition.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}).includes("name")).map((definition) => definition.function.name);
  assert.deepEqual(owners, ["add_schedule"]);
});
