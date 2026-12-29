import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// What moves when nothing is happening costs something on every screen, so it is kept still.

const shell = readFileSync(new URL("../src/os/shell/shell.css", import.meta.url), "utf8");

test("the sidebar's dot does not pulse while standing by", () => {
  assert.match(shell, /\.os-core-orb\.idle \{ animation: none; \}/);
  assert.doesNotMatch(shell, /\.os-core-orb\.(think|listen|speak)[^{]*\{[^}]*animation: none/, "it still moves when something is happening");
});
