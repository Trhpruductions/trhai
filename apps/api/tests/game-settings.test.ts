import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-game-settings-test-"));
process.env.ASCEND_WORKSPACE = workspace;

const { gameSettingRequest, readGameSettings, refusedValue, withSetting } = await import("../src/services/gameSettings.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { readChangeJournal } = await import("../src/services/changeJournal.js");

const ini = [
  "[/Script/EngineSettings.GeneralProjectSettings]",
  "ProjectVersion=1",
  "",
  "[/Script/Fight.FightGameMode]",
  "; Change these here or by asking.",
  "; also: round time, round length (10 to 999)",
  "RoundSeconds=99",
  "; also: rounds to win (1 to 5)",
  "RoundsToWin=2",
  "; also: kat health, my health (1 to 100)",
  "KatHealth=10",
  "bShowHints=True",
  "Title=Catfight",
  ""
].join("\r\n");

const dir = path.join(workspace, "Fight");
for (const [file, body] of [["Fight.uproject", "{}"], ["Source/Fight/Fight.cpp", ""], ["Config/DefaultGame.ini", ini]]) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), body);
}
const fresh = () => writeFileSync(path.join(dir, "Config/DefaultGame.ini"), ini);
const settings = () => readGameSettings(dir);
const games = () => [{ project: "Fight", settings: settings() }];

test("only the numbers and switches under the project's own classes are settings", () => {
  assert.deepEqual(settings().map((one) => [one.key, one.value, one.label]), [
    ["RoundSeconds", "99", "round time"], ["RoundsToWin", "2", "rounds to win"], ["KatHealth", "10", "kat health"], ["bShowHints", "True", "b show hints"]
  ]);
});

test("changing one value leaves every other character as it was", () => {
  fresh();
  const changed = withSetting(dir, settings()[0], "60");
  assert.equal(changed, ini.replace("RoundSeconds=99", "RoundSeconds=60"));
});

test("a value the game would not take is refused with what it does take", () => {
  const [seconds, rounds] = settings();
  assert.equal(refusedValue(seconds, "60"), null);
  assert.match(refusedValue(seconds, "5000") ?? "", /can be 10 to 999/);
  assert.match(refusedValue(rounds, "2.5") ?? "", /whole number/);
  assert.match(refusedValue(seconds, "true") ?? "", /takes a number/);
});

test("the ways people ask for a setting are understood, and other messages are left alone", () => {
  const asked = (message: string, active: string | null = null) => {
    const found = gameSettingRequest(message, games(), active);
    return found?.action === "set" ? `${found.setting.key}=${found.value}` : found?.action ?? null;
  };
  assert.equal(asked("set the round time to 60"), "RoundSeconds=60");
  assert.equal(asked("Set round time to 60 seconds in Fight."), "RoundSeconds=60");
  assert.equal(asked("please change the rounds to win to 3"), "RoundsToWin=3");
  assert.equal(asked("make rounds to win 3"), "RoundsToWin=3");
  assert.equal(asked("set Kat health to 20 in my game"), "KatHealth=20");
  assert.equal(asked("set my game's round length to 45"), "RoundSeconds=45");
  assert.equal(asked("set the round time in the game to 30"), "RoundSeconds=30");
  assert.equal(asked("make my health 25"), "KatHealth=25");
  assert.equal(asked("what can I change in my game?"), "list");
  assert.equal(asked("show me the game settings in Fight"), "list");
  assert.equal(asked("set jump height to 4 in Fight"), "unknown");
  assert.equal(asked("what can I change in my game settings?"), "list");
  assert.equal(asked("what can I change in the Fight settings?"), "list");
  assert.equal(asked("what is the round time?"), "read");
  assert.equal(asked("what's Kat health set to in my game?"), "read");
  assert.equal(asked("how many rounds to win?"), "read");
  assert.equal(asked("can you give Kat 15 health"), "KatHealth=15");
  for (const question of ["what is the time?", "what is a round?", "how long is the build?", "give me 5 ideas", "give Kat a hug"]) {
    assert.equal(asked(question), null, question);
  }
  for (const other of ["set a timer to 5", "set the volume to 5", "set round time to 60 in the budget app", "how do I change the round time?",
    "set round time to 60 and add a pause", "what can I change?in the app", "what did I change in my game?"]) {
    assert.equal(asked(other), null, other);
  }
  // Something else being worked on: the game has to be named.
  assert.equal(asked("set the round time to 60", "todo-app"), null);
  assert.equal(asked("set the round time to 60 in Fight", "todo-app"), "RoundSeconds=60");
});

test("asked in chat: the file is changed, said as it happened, and can be undone", async () => {
  fresh();
  const chat = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "settings", userMessage });
  const read = () => readFileSync(path.join(dir, "Config/DefaultGame.ini"), "utf8");
  assert.match((await chat("what can I change in my game?")).assistantMessage, /- round time: 99 \(10 to 999\)/);
  assert.equal((await chat("set the round time to 60")).assistantMessage,
    "Round time in Fight is now 60 (it was 99). It counts from the next time the game starts.");
  assert.equal(read(), ini.replace("RoundSeconds=99", "RoundSeconds=60"));
  assert.equal(readChangeJournal().at(-1)?.beforeText, ini);
  assert.match((await chat("set the round time to 5000")).assistantMessage, /^Nothing was changed: round time can be 10 to 999\./);
  assert.match((await chat("set the round time to 60")).assistantMessage, /already 60/);
  assert.equal(read(), ini.replace("RoundSeconds=99", "RoundSeconds=60"));
});
