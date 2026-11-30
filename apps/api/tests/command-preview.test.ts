import test from "node:test";
import assert from "node:assert/strict";
import { previewCommand } from "../src/services/commandRunner.js";

test("recognized read/build/test commands are low risk", () => {
  for (const command of ["node --version", "npm test", "git status", "Get-Process", "curl http://127.0.0.1:4000/health"]) {
    const preview = previewCommand(command);
    assert.equal(preview.risk, "low", command);
    assert.equal(preview.preview, command);
  }
});

test("destructive and unknown commands require confirmation", () => {
  for (const command of [
    "Remove-Item C:\\temp\\data -Recurse -Force",
    "git reset --hard HEAD~1",
    "DROP TABLE users",
    "powershell -c 'whoami'"
  ]) {
    const preview = previewCommand(command);
    assert.equal(preview.risk, "high", command);
  }
});
