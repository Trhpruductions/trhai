import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/server.js";
import { unrealBridgeSecret } from "../src/services/unrealBridgeAuth.js";
import { submitUnrealInspection } from "../src/services/unrealInspectionQueue.js";

async function startTestServer() {
  const server = createApp().listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

function bridgeHeaders() {
  return {
    "Content-Type": "application/json",
    "x-aethqorin-bridge-key": unrealBridgeSecret()
  };
}

test("bridge poll and completion reject requests without valid credentials", async () => {
  const server = await startTestServer();

  try {
    const missing = await fetch(`${server.baseUrl}/v1/unreal/bridge/poll`, {
      method: "POST"
    });

    assert.equal(missing.status, 401);

    const invalid = await fetch(`${server.baseUrl}/v1/unreal/bridge/poll`, {
      method: "POST",
      headers: {
        "x-aethqorin-bridge-key": "invalid-credential"
      }
    });

    assert.equal(invalid.status, 401);
  } finally {
    await server.close();
  }
});

test("authenticated poll returns null when no inspection is queued", async () => {
  const server = await startTestServer();

  try {
    const response = await fetch(`${server.baseUrl}/v1/unreal/bridge/poll`, {
      method: "POST",
      headers: bridgeHeaders()
    });

    assert.equal(response.status, 200);

    const payload = await response.json() as {
      data?: { claim?: unknown };
    };

    assert.equal(payload.data?.claim, null);
  } finally {
    await server.close();
  }
});

test("authenticated poll claims queued work and completion settles its request", async () => {
  const server = await startTestServer();

  try {
    const outcomePromise = submitUnrealInspection({
      scope: "selected_actor",
      query: "BP_Kat"
    });

    const poll = await fetch(`${server.baseUrl}/v1/unreal/bridge/poll`, {
      method: "POST",
      headers: bridgeHeaders()
    });

    assert.equal(poll.status, 200);

    const pollPayload = await poll.json() as {
      data?: {
        claim?: {
          id: string;
          claimToken: string;
          scope: string;
          query: string;
        } | null;
      };
    };

    const claim = pollPayload.data?.claim;
    assert.ok(claim);
    assert.equal(claim.scope, "selected_actor");
    assert.equal(claim.query, "BP_Kat");
    assert.ok(claim.id.length > 0);
    assert.ok(claim.claimToken.length > 0);

    const malformed = await fetch(`${server.baseUrl}/v1/unreal/bridge/complete`, {
      method: "POST",
      headers: bridgeHeaders(),
      body: JSON.stringify({
        id: claim.id,
        claimToken: claim.claimToken,
        text: "Actor details",
        unexpected: true
      })
    });

    assert.equal(malformed.status, 400);

    const rejected = await fetch(`${server.baseUrl}/v1/unreal/bridge/complete`, {
      method: "POST",
      headers: bridgeHeaders(),
      body: JSON.stringify({
        id: claim.id,
        claimToken: "wrong-token",
        text: "Actor details"
      })
    });

    assert.equal(rejected.status, 409);

    const completed = await fetch(`${server.baseUrl}/v1/unreal/bridge/complete`, {
      method: "POST",
      headers: bridgeHeaders(),
      body: JSON.stringify({
        id: claim.id,
        claimToken: claim.claimToken,
        text: "BP_Kat: selected actor inspection result."
      })
    });

    assert.equal(completed.status, 200);

    const completedPayload = await completed.json() as {
      data?: { completed?: boolean };
    };

    assert.equal(completedPayload.data?.completed, true);
    assert.deepEqual(await outcomePromise, {
      ok: true,
      text: "BP_Kat: selected actor inspection result."
    });
  } finally {
    await server.close();
  }
});
