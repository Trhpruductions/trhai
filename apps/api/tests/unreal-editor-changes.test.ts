import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/server.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { unrealBridgeSecret } from "../src/services/unrealBridgeAuth.js";
import { ownsUnrealBridge, unrealBridgeCredentialFile } from "../src/services/unrealBridgeCredential.js";
import { claimNextUnrealInspection } from "../src/services/unrealInspectionQueue.js";
import {
  allowEditorChanges, claimEditorChange, completeEditorChange, editorChangeRequest, editorChangesAllowed,
  editorChangesOff, editorPluginTooOld, resetEditorChanges, submitEditorChange
} from "../src/services/unrealEditorChanges.js";

const root = workspaceRoot();
mkdirSync(path.join(root, "editor-game"), { recursive: true });
writeFileSync(path.join(root, "editor-game", "editor-game.uproject"), JSON.stringify({ FileVersion: 3 }), "utf8");

test("only a message that is a change to the editor is read as one", () => {
  assert.deepEqual(editorChangeRequest("add a cube to the level at 0 0 100"), { action: "add", item: "cube", at: [0, 0, 100] });
  assert.deepEqual(editorChangeRequest("Please put a point light called Lamp in my map."), { action: "add", item: "point_light", name: "Lamp" });
  assert.deepEqual(editorChangeRequest("can you place a player start into the editor at -100, 0, 90"), { action: "add", item: "player_start", at: [-100, 0, 90] });
  assert.deepEqual(editorChangeRequest("move Lamp in the level to 200 0 300"), { action: "move", name: "Lamp", at: [200, 0, 300] });
  assert.deepEqual(editorChangeRequest("remove Lamp from the level"), { action: "remove", name: "Lamp" });
  assert.deepEqual(editorChangeRequest("make a character blueprint called Hero"), { action: "blueprint", name: "Hero", parent: "character" });
  assert.deepEqual(editorChangeRequest("create a new game mode blueprint named ArenaMode"), { action: "blueprint", name: "ArenaMode", parent: "game_mode" });
  assert.deepEqual(editorChangeRequest("undo that in the editor"), { action: "undo" });
  assert.deepEqual(editorChangeRequest("undo the level change"), { action: "undo" });
  for (const other of [
    "undo that", "undo the task",
    "add a sphere to my web page", "add a light theme to the app", "move the button to 10 20 30",
    "delete Lamp", "what is in the level?", "how do I add a cube to the level", "add a cube to the level and then build the game"
  ]) assert.equal(editorChangeRequest(other), null, other);
});

const ask = (sessionId: string, userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId, userMessage });

/** The plugin: asks for inspections and for changes, as it does each second. */
function pluginAsks() {
  claimNextUnrealInspection();
  return claimEditorChange();
}

test("changing is off until it is switched on, and needs an editor whose plugin can do it", async () => {
  resetEditorChanges();
  allowEditorChanges(false);
  assert.equal(editorChangesAllowed(), false);
  assert.equal((await ask("off", "add a cube to the level")).assistantMessage, editorChangesOff);

  allowEditorChanges(true);
  assert.match((await ask("closed", "add a cube to the level")).assistantMessage ?? "", /No Unreal Editor is connected.*Nothing was changed\./);
  claimNextUnrealInspection();
  assert.equal((await ask("old", "add a cube to the level")).assistantMessage, editorPluginTooOld);
});

test("a change is held for a yes, made once, and only the one that was shown", async () => {
  resetEditorChanges();
  allowEditorChanges(true);
  assert.equal(pluginAsks(), null);

  const asked = await ask("yes", "add a point light called Lamp to the level at 0 0 200");
  assert.match(asked.assistantMessage ?? "", /^This would add a point light called Lamp at 0, 0, 200 to the level/);
  assert.equal(pluginAsks(), null, "nothing is sent before the yes");

  const answering = ask("yes", "yes");
  let claim = null;
  for (let tries = 0; tries < 100 && !claim; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    claim = pluginAsks();
  }
  assert.ok(claim);
  assert.deepEqual({ action: claim.action, item: (claim as { item?: string }).item, at: (claim as { at?: number[] }).at }, { action: "add", item: "point_light", at: [0, 0, 200] });
  assert.equal(claimEditorChange(), null, "handed out once");
  assert.equal(completeEditorChange(claim.id, "wrong", true, "x"), false);
  assert.equal(completeEditorChange(claim.id, claim.claimToken, true, "Added Lamp."), true);
  assert.equal((await answering).assistantMessage, "Added Lamp.");
  assert.doesNotMatch((await ask("yes", "yes")).assistantMessage ?? "", /Added Lamp/, "a second yes does nothing");
});

test("a no makes no change, and switching off stops one already waiting from being handed out", async () => {
  resetEditorChanges();
  allowEditorChanges(true);
  pluginAsks();
  await ask("no", "remove Lamp from the level");
  assert.equal((await ask("no", "no")).assistantMessage, "Not done. Nothing in the editor was changed.");
  assert.equal(pluginAsks(), null);

  const waiting = submitEditorChange({ action: "remove", name: "Lamp" }, 300);
  allowEditorChanges(false);
  assert.equal(claimEditorChange(), null);
  assert.deepEqual(await waiting, { ok: false, text: "Unreal Editor did not take the change in time. Nothing was changed." });
});

test("the plugin's change endpoints need its key, and the switch is the app's own", async () => {
  resetEditorChanges();
  allowEditorChanges(false);
  const server = createApp().listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (url: string, body: unknown, key?: string) => fetch(base + url, {
    method: "POST", headers: { "content-type": "application/json", ...(key ? { "x-aethqorin-bridge-key": key } : {}) }, body: JSON.stringify(body)
  });
  try {
    assert.equal((await post("/v1/unreal/changes/poll", {})).status, 401);
    assert.equal((await post("/v1/unreal/changes/complete", {})).status, 401);
    const polled = await post("/v1/unreal/changes/poll", {}, unrealBridgeSecret());
    assert.deepEqual((await polled.json() as { data: { change: unknown } }).data, { change: null });
    assert.equal((await post("/v1/unreal/changes/complete", { id: "a", claimToken: "b", ok: true, text: "x" }, unrealBridgeSecret())).status, 409);
    assert.equal((await post("/v1/unreal/changes", { allowed: "yes" })).status, 400);
    assert.equal((await post("/v1/unreal/changes", { allowed: true })).status, 200);
    const status = await (await fetch(`${base}/v1/unreal/status`)).json() as { data: { changesAllowed: boolean; takesChanges: boolean } };
    assert.equal(status.data.changesAllowed, true);
    assert.equal(status.data.takesChanges, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a test copy writes a credential of its own, never the real one", () => {
  const env = { LOCALAPPDATA: "C:\\somewhere", PORT: "4390", TRHAI_UNREAL_BRIDGE_FILE: path.join(root, "bridge.dpapi") };
  assert.equal(ownsUnrealBridge({ platform: "win32", env }), true);
  assert.equal(unrealBridgeCredentialFile(env), path.join(root, "bridge.dpapi"));
  assert.equal(ownsUnrealBridge({ platform: "win32", env: { LOCALAPPDATA: "C:\\somewhere", PORT: "4390" } }), false);
});
