import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// The command center has one button family, os-btn. A second one drifts in size, corners and colour.

const src = path.resolve(import.meta.dirname, "..", "src");
const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(directory, entry.name);
  return entry.isDirectory() ? files(full) : /\.(tsx|css)$/.test(entry.name) ? [full] : [];
});

test("the older Settings button style is gone", () => {
  const all = files(src);
  assert.ok(all.length > 50, `only ${all.length} files read`);
  assert.deepEqual(all.filter((file) => readFileSync(file, "utf8").includes("account-button")).map((file) => path.basename(file)), []);
});
