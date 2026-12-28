import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { builtAppFolder, listBuiltApps } from "../src/services/appRunner.js";
import { detectProject } from "../src/services/projectDetect.js";
import { workspaceRoot } from "../src/services/workspace.js";

// The Code page's "Project details" reads a folder by name, so only an app it lists may be named.

test("a built app's folder is found by its name, and nothing else is", () => {
  const name = "inspect-route-app";
  const folder = path.join(path.resolve(workspaceRoot()), name);
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name, scripts: { start: "node server.js", test: "node --test" } }));
    writeFileSync(path.join(folder, "server.js"), "console.log(1);\n");
    assert.ok(listBuiltApps().some((entry) => entry.name === name));
    assert.equal(builtAppFolder(name), folder);
    assert.ok(detectProject(folder).commands.length > 0);
    for (const other of ["..", "../" + name, name + "/..", "no-such-app", ""]) assert.equal(builtAppFolder(other), null, other);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
