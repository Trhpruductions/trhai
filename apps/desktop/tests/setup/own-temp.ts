import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// One temp folder for each test process, removed when the process ends.
//
// These tests make throwaway folders and leave most of them: seventeen a run, over a thousand
// on the PC this is built on. The API tests have the same set-up, and the reasons, in
// apps/api/tests/setup/isolate-state.ts. Nothing here writes as the process ends, so a plain
// "exit" listener is enough.
//
// Only the folder made here is removed, by the path this process was given for it.
const runTemp = mkdtempSync(path.join(tmpdir(), "trhai-t-"));
process.env.TEMP = runTemp;
process.env.TMP = runTemp;
process.env.TMPDIR = runTemp;
process.on("exit", () => {
  try {
    rmSync(runTemp, { recursive: true, force: true, maxRetries: 2 });
  } catch {
    // Something in it is still in use. It stays.
  }
});
