import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { runTool } from "../src/services/agentTools.js";
import { workspaceRoot } from "../src/services/workspace.js";

test("an empty folder is listed as empty, not reported as a step that failed", async () => {
  mkdirSync(path.join(workspaceRoot(), "nothing-here"), { recursive: true });
  const result = await runTool({ name: "list_files", arguments: { directory: "nothing-here" } }, { memories: [], knowledge: [] });
  assert.deepEqual([result.ok, result.content], [true, "nothing-here is empty."]);
  const missing = await runTool({ name: "list_files", arguments: { directory: "not-made" } }, { memories: [], knowledge: [] });
  assert.equal(missing.ok, false);
});
