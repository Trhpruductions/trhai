import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  dependencyTree, formatNotices, mergePackages, packageRoot, packagesUnder, readPackage, statedLicence
} from "../../../scripts/third-party-notices.mjs";

// The installer's THIRD-PARTY-NOTICES.txt (KNOWN_ISSUES #14): every open-source
// package the installed app carries, with its licence text. Run here against a
// made-up node_modules; the real one is written by scripts/package-win.ps1.

const scratch = mkdtempSync(path.join(tmpdir(), "trhai-notices-"));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

function makePackage(dir: string, pkg: Record<string, unknown>, files: Record<string, string> = {}): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
}

test("a bundled file is traced to its package, a scoped one and a nested one included", () => {
  assert.equal(packageRoot("node_modules/express/lib/router/index.js"), "node_modules/express");
  assert.equal(packageRoot("node_modules/@scope/name/dist/x.js"), "node_modules/@scope/name");
  assert.equal(packageRoot("node_modules/a/node_modules/b/index.js"), "node_modules/a/node_modules/b");
  assert.equal(packageRoot("node_modules\\debug\\src\\index.js"), "node_modules/debug", "Windows separators");
  assert.equal(packageRoot("src/services/x.ts"), null, "this project's own code");
  assert.equal(packageRoot("node_modules/@scope"), null);
});

test("a licence is read however the package states it", () => {
  assert.equal(statedLicence({ license: "MIT" }), "MIT");
  assert.equal(statedLicence({ license: { type: "BSD-3-Clause" } }), "BSD-3-Clause");
  assert.equal(statedLicence({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] }), "MIT OR Apache-2.0");
  assert.equal(statedLicence({}), null);
});

test("every package in a node_modules tree is found once with its licence and notice texts, this project's own left out", () => {
  const modules = path.join(scratch, "web", "node_modules");
  makePackage(path.join(modules, "react"), { name: "react", version: "19.0.0", license: "MIT" }, { LICENSE: "MIT License\nCopyright Meta" });
  makePackage(path.join(modules, "@img", "sharp"), { name: "@img/sharp", version: "0.34.0", license: "Apache-2.0" }, { LICENSE: "Apache", NOTICE: "sharp notice" });
  makePackage(path.join(modules, "next"), { name: "next", version: "16.0.0", license: "MIT" }, { "license.md": "next licence" });
  // A library next carries compiled inside it, with a package.json of its own.
  makePackage(path.join(modules, "next", "dist", "compiled", "zod"), { name: "zod", version: "3.0.0", license: "MIT" }, { LICENSE: "zod licence" });
  // A folder's package.json that only sets the module type is not a package.
  makePackage(path.join(modules, "next", "dist", "esm"), { type: "module" });
  makePackage(path.join(modules, "@ascend", "shared"), { name: "@ascend/shared", version: "0.1.0" });
  makePackage(path.join(modules, "bare"), { name: "bare", version: "1.0.0" });

  const found = packagesUnder(modules).sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(found.map((entry) => `${entry.name}@${entry.version}`), ["@img/sharp@0.34.0", "bare@1.0.0", "next@16.0.0", "react@19.0.0", "zod@3.0.0"]);
  const sharp = found.find((entry) => entry.name === "@img/sharp")!;
  assert.deepEqual(sharp.texts.map((entry) => entry.file), ["LICENSE", "NOTICE"], "an Apache NOTICE goes with the licence");
  assert.equal(found.find((entry) => entry.name === "bare")!.licence, null);
  assert.equal(readPackage(path.join(scratch, "nothing")), null);
});

test("a trimmed build takes each licence from the whole copy at the same place, and lists what next carries compiled", () => {
  // Next's standalone build keeps only the files the server loads: no licence files at all.
  const trimmed = path.join(scratch, "standalone", "node_modules");
  const whole = path.join(scratch, "repo", "node_modules");
  makePackage(path.join(trimmed, "react"), { name: "react", version: "19.0.0", license: "MIT" });
  makePackage(path.join(whole, "react"), { name: "react", version: "19.0.0", license: "MIT" }, { LICENSE: "react licence" });
  // A whole copy of another version is not this package's licence.
  makePackage(path.join(trimmed, "semver"), { name: "semver", version: "6.3.1", license: "ISC" });
  makePackage(path.join(whole, "semver"), { name: "semver", version: "7.8.5", license: "ISC" }, { LICENSE: "semver 7 licence" });
  // Compiled inside next: a name and a licence, no version.
  makePackage(path.join(trimmed, "next"), { name: "next", version: "16.0.0", license: "MIT" });
  makePackage(path.join(trimmed, "next", "dist", "compiled", "busboy"), { name: "busboy", license: "MIT" });
  makePackage(path.join(whole, "next", "dist", "compiled", "busboy"), { name: "busboy", license: "MIT" }, { LICENSE: "busboy licence" });

  const found = new Map(packagesUnder(trimmed, { fullCopies: [whole] }).map((entry) => [entry.name, entry]));
  assert.deepEqual(found.get("react")!.texts.map((entry) => entry.text), ["react licence"]);
  assert.deepEqual(found.get("semver")!.texts, [], "not another version's text");
  assert.equal(found.get("busboy")!.version, "(bundled in next)");
  assert.deepEqual(found.get("busboy")!.texts.map((entry) => entry.text), ["busboy licence"]);
  assert.deepEqual(packagesUnder(path.join(whole, "..", "elsewhere")), [], "no folder, nothing found");
});

test("a package's dependencies are found the way Node finds them, nearest copy first", () => {
  const root = path.join(scratch, "tree");
  const app = path.join(root, "apps", "desktop");
  makePackage(app, { name: "@ascend/desktop", version: "0.1.12", dependencies: { updater: "1" } });
  makePackage(path.join(root, "node_modules", "updater"), { name: "updater", version: "1.0.0", license: "MIT", dependencies: { semver: "7", "@ascend/shared": "*" } });
  makePackage(path.join(root, "node_modules", "semver"), { name: "semver", version: "6.0.0", license: "ISC" });
  // The updater's own, newer semver, beside it: the one it would load.
  makePackage(path.join(root, "node_modules", "updater", "node_modules", "semver"), { name: "semver", version: "7.0.0", license: "ISC" });
  const found = dependencyTree(app, ["updater", "missing-one"]);
  assert.deepEqual(found.map((entry) => `${entry.name}@${entry.version}`), ["updater@1.0.0", "semver@7.0.0"]);
});

test("the notices list each package once, say which parts carry it, and carry each text whole", () => {
  const react = { name: "react", version: "19.0.0", licence: "MIT", texts: [{ file: "LICENSE", text: "MIT License\nCopyright Meta" }] };
  const merged = mergePackages([
    ["the service", [react]],
    ["the screens", [react, { name: "bare", version: "1.0.0", licence: null, texts: [] }]]
  ]);
  assert.deepEqual(merged.map((entry) => [entry.name, entry.parts]), [["bare", ["the screens"]], ["react", ["the service", "the screens"]]]);

  const text = formatNotices(merged, { fontsNotice: "SIL Open Font License 1.1" });
  assert.match(text, /^THIRD-PARTY NOTICES\n/);
  assert.match(text, /2 packages\./);
  assert.match(text, /react 19\.0\.0\nLicence: MIT\nCarried by: the service, the screens\n/);
  assert.match(text, /--- LICENSE ---\nMIT License\nCopyright Meta\n/);
  assert.match(text, /bare 1\.0\.0\nLicence: not stated in the package\n[^]*\(The package ships no licence text\.\)/);
  assert.match(text, /LICENSES\.chromium\.html/, "says where Electron's and Chromium's notices are");
  assert.match(text, /SIL Open Font License 1\.1\n+$/);
});
