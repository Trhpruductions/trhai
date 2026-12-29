import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/server.js";
import { claimNextUnrealInspection, completeUnrealInspection } from "../src/services/unrealInspectionQueue.js";

// The app's Unreal panel: whether an editor is there, and one read-only look at a time.

async function start() {
  const server = createApp().listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const look = async (scope: string) => {
    const response = await fetch(`${base}/v1/unreal/inspect`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope })
    });
    return { status: response.status, body: await response.json() as { data?: { ok: boolean; text?: string; reason?: string } } };
  };
  const status = async () => (await (await fetch(`${base}/v1/unreal/status`)).json() as { data: { connected: boolean; servesPlugin: boolean } }).data;
  return { look, status, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test("the panel says there is no editor, refuses other things, and returns what an editor answers", async () => {
  const server = await start();
  try {
    assert.equal((await server.status()).connected, false);
    assert.equal((await server.status()).servesPlugin, false, "a test run never serves the plugin");
    const none = await server.look("selection");
    assert.equal(none.body.data?.ok, false);
    assert.match(none.body.data?.reason ?? "", /No Unreal Editor is connected/);
    assert.equal((await server.look("delete_everything")).status, 400);

    claimNextUnrealInspection(); // an editor asking for work
    assert.equal((await server.status()).connected, true);
    const asked = server.look("selection");
    let claim = claimNextUnrealInspection();
    for (let tries = 0; !claim && tries < 100; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      claim = claimNextUnrealInspection();
    }
    assert.ok(claim);
    assert.equal(claim.scope, "selection");
    completeUnrealInspection(claim.id, claim.claimToken, "2 actors selected: Floor, Lamp");
    assert.deepEqual((await asked).body.data, { ok: true, text: "2 actors selected: Floor, Lamp" });
  } finally {
    await server.close();
  }
});
