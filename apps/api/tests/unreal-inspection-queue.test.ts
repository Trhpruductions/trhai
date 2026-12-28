import test from "node:test";
import assert from "node:assert/strict";

import {
  claimNextUnrealInspection,
  completeUnrealInspection,
  submitUnrealInspection,
  unrealInspectionQueueStatus
} from "../src/services/unrealInspectionQueue.js";

test("rejects unsupported scopes and malformed queries", async () => {
  assert.deepEqual(
    await submitUnrealInspection({ scope: "write_file" }),
    { ok: false, reason: "Invalid Unreal inspection request." }
  );

  assert.deepEqual(
    await submitUnrealInspection({ scope: "selection", query: "   " }),
    { ok: false, reason: "Invalid Unreal inspection request." }
  );

  assert.deepEqual(
    await submitUnrealInspection({ scope: "selection", query: "x".repeat(501) }),
    { ok: false, reason: "Invalid Unreal inspection request." }
  );

  assert.deepEqual(unrealInspectionQueueStatus(), {
    pending: 0,
    active: false,
    total: 0
  });
});

test("claims one request at a time and requires the current claim token", async () => {
  const resultPromise = submitUnrealInspection({
    scope: "selected_actor",
    query: "BP_Kat"
  });

  const claim = claimNextUnrealInspection();
  assert.ok(claim);
  assert.equal(claim.scope, "selected_actor");
  assert.equal(claim.query, "BP_Kat");
  assert.equal(typeof claim.claimToken, "string");
  assert.equal(claimNextUnrealInspection(), null);

  assert.deepEqual(
    completeUnrealInspection(claim.id, "wrong-token", "Actor details"),
    { ok: false, reason: "Unknown or inactive Unreal inspection claim." }
  );

  assert.deepEqual(
    completeUnrealInspection(claim.id, claim.claimToken, "Actor details"),
    { ok: true }
  );

  assert.deepEqual(await resultPromise, { ok: true, text: "Actor details" });
  assert.deepEqual(unrealInspectionQueueStatus(), {
    pending: 0,
    active: false,
    total: 0
  });
});

test("rejects duplicate completion after a request has settled", async () => {
  const resultPromise = submitUnrealInspection({ scope: "editor_status" });
  const claim = claimNextUnrealInspection();
  assert.ok(claim);

  assert.deepEqual(
    completeUnrealInspection(claim.id, claim.claimToken, "Editor ready"),
    { ok: true }
  );
  assert.deepEqual(await resultPromise, { ok: true, text: "Editor ready" });

  assert.deepEqual(
    completeUnrealInspection(claim.id, claim.claimToken, "Late result"),
    { ok: false, reason: "Unknown or inactive Unreal inspection claim." }
  );
});

test("cancels a queued request and removes it from the queue", async () => {
  const controller = new AbortController();
  const resultPromise = submitUnrealInspection(
    { scope: "world_summary" },
    controller.signal
  );

  controller.abort();

  assert.deepEqual(await resultPromise, {
    ok: false,
    reason: "Unreal inspection was cancelled."
  });

  assert.equal(claimNextUnrealInspection(), null);
  assert.deepEqual(unrealInspectionQueueStatus(), {
    pending: 0,
    active: false,
    total: 0
  });
});

test("rejects an already-aborted signal without queueing", async () => {
  const controller = new AbortController();
  controller.abort();

  assert.deepEqual(
    await submitUnrealInspection({ scope: "selection" }, controller.signal),
    { ok: false, reason: "Unreal inspection was cancelled." }
  );

  assert.deepEqual(unrealInspectionQueueStatus(), {
    pending: 0,
    active: false,
    total: 0
  });
});

test("enforces the combined pending and active queue limit", async () => {
  const pending = Array.from({ length: 8 }, () =>
    submitUnrealInspection({ scope: "editor_status" })
  );

  assert.deepEqual(
    await submitUnrealInspection({ scope: "selection" }),
    { ok: false, reason: "The Unreal inspection queue is full." }
  );

  assert.equal(unrealInspectionQueueStatus().total, 8);

  // Cancel every request by claiming and completing it, keeping this test
  // independent of the queue timeout.
  for (let index = 0; index < 8; index += 1) {
    const claim = claimNextUnrealInspection();
    assert.ok(claim);
    assert.deepEqual(
      completeUnrealInspection(claim.id, claim.claimToken, "OK"),
      { ok: true }
    );
  }

  const outcomes = await Promise.all(pending);
  assert.equal(outcomes.length, 8);
  assert.ok(outcomes.every((outcome) => outcome.ok));
  assert.deepEqual(unrealInspectionQueueStatus(), {
    pending: 0,
    active: false,
    total: 0
  });
});
