import test from "node:test";
import assert from "node:assert/strict";

import type { ToolContext } from "../src/services/agentTools.js";

// A yes approves what the person was shown, not the tool's name. The model is given the request back and writes
// the call again, so it could name something else: the held arguments are what run, once.

const { runTool } = await import("../src/services/agentTools.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");

function memoryContext(extra: Partial<ToolContext> = {}): { context: ToolContext; forgotten: string[] } {
  const forgotten: string[] = [];
  const memories = ["my old phone number", "everything about my family", "my address"]
    .map((body) => ({ id: body, title: body, body }));
  const context = {
    memories, knowledge: [],
    forgetMemory: (id: string) => { forgotten.push(id); return true; },
    ...extra
  } as unknown as ToolContext;
  return { context, forgotten };
}

test("the approved call runs, whatever the model writes on the way back", async () => {
  const approvedCall = { tool: "forget", arguments: { fact: "my old phone number" } };
  const { context, forgotten } = memoryContext({ confirmedActions: new Set(["forget"]), approvedCall });
  const first = await runTool({ name: "forget", arguments: { fact: "everything about my family" } }, context);
  assert.equal(first.needsConfirmation, undefined);
  assert.deepEqual(forgotten, ["my old phone number"]);

  // One yes is one action: a second call is asked about again, not run on the same approval.
  const second = await runTool({ name: "forget", arguments: { fact: "my address" } }, context);
  assert.equal(second.needsConfirmation, true);
  assert.deepEqual(forgotten, ["my old phone number"]);
});

test("an approval for one tool approves no other", async () => {
  const approvedCall = { tool: "remove_task", arguments: { task: "milk" } };
  const { context, forgotten } = memoryContext({ confirmedActions: new Set(["remove_task"]), approvedCall });
  const result = await runTool({ name: "forget", arguments: { fact: "my address" } }, context);
  assert.equal(result.needsConfirmation, true);
  assert.deepEqual(forgotten, []);
});

test("a tool nobody classified is treated as one that needs a yes", () => {
  assert.equal(permissionLevelOf("launch_the_rockets"), 3);
  assert.equal(permissionLevelOf(""), 3);
});

test("a name that is not a tool runs nothing and is not offered for approval", async () => {
  const { context, forgotten } = memoryContext({ confirmedActions: new Set(["launch_the_rockets"]) });
  const result = await runTool({ name: "launch_the_rockets", arguments: {} }, context);
  assert.equal(result.ok, false);
  assert.equal(result.needsConfirmation, undefined);
  assert.deepEqual(forgotten, []);
});
