import test from "node:test";
import assert from "node:assert/strict";

import { ownsUnrealBridge, refreshUnrealBridgeCredential, unrealBridgePort } from "../src/services/unrealBridgeCredential.js";
import { claimNextUnrealInspection, inspectUnrealEditor, unrealEditorConnected, unrealNotConnected } from "../src/services/unrealInspectionQueue.js";

test("only the app on the plugin's port writes the credential the plugin reads", () => {
  const windows = (env: NodeJS.ProcessEnv) => ownsUnrealBridge({ platform: "win32", env });
  assert.equal(windows({}), true, "no PORT means the usual one");
  assert.equal(windows({ PORT: String(unrealBridgePort) }), true);
  // A second copy with its own data must not replace the real credential with its own.
  assert.equal(windows({ PORT: "4414" }), false);
  assert.equal(windows({ PORT: "4000", TRHAI_UNREAL_BRIDGE: "off" }), false);
  assert.equal(windows({ NODE_TEST_CONTEXT: "child" }), false, "a test never writes it");
  assert.equal(ownsUnrealBridge({ platform: "linux", env: {} }), false);
});

test("a start writes nothing for someone who has never used the bridge", async () => {
  const wrote = await refreshUnrealBridgeCredential({
    platform: "win32",
    env: { LOCALAPPDATA: "Z:\\nobody-has-this-folder", PORT: "4000" }
  });
  assert.equal(wrote, false);
});

test("with no editor asking, a request is answered at once and says nothing was inspected", async () => {
  assert.equal(unrealEditorConnected(), false);
  let prepared = 0;
  const started = Date.now();
  const outcome = await inspectUnrealEditor({ scope: "editor_status" }, undefined, async () => { prepared += 1; });
  assert.deepEqual(outcome, { ok: false, reason: unrealNotConnected });
  assert.ok(Date.now() - started < 1000, "it did not wait out the request");
  assert.equal(prepared, 1, "the credential is made ready for the editor's next start");
});

test("once the editor has asked for work it counts as connected, and stops counting when it goes quiet", () => {
  assert.equal(claimNextUnrealInspection(), null);
  assert.equal(unrealEditorConnected(), true);
  assert.equal(unrealEditorConnected(Date.now() + 60_000), false);
});
