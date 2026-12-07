import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

// The set-up in tests/setup/own-temp.ts gives each test process a temp folder of its own and
// removes it when the process ends. If the test script stops loading it, the tests go back to
// leaving their folders behind and nothing else would say so.
test("the temp folder these tests see is the run's own", () => {
  assert.match(path.basename(tmpdir()), /^trhai-t-/);
  assert.equal(process.env.TEMP, tmpdir());
});
