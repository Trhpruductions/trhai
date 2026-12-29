import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// A workspace picture, sound or video comes from the service on another port of this PC, marked
// "same-site". Chromium cannot name a site for an address like 127.0.0.1, so a plain element is
// refused it and shows nothing. Asked for in CORS mode, the service checks it is the app and allows it.

const src = path.resolve(import.meta.dirname, "..", "src");
const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(directory, entry.name);
  return entry.isDirectory() ? files(full) : entry.name.endsWith(".tsx") ? [full] : [];
});

test("every element showing a workspace file asks for it in CORS mode", () => {
  const elements = files(src).flatMap((file) => readFileSync(file, "utf8").split("\n")
    .flatMap((line) => line.match(/<(img|video|audio)\b.*?(mediaUrl|rawUrl|files\/raw).*/g) ?? [])
    .map((element) => ({ file: path.basename(file), element })));
  assert.ok(elements.length >= 6, `only ${elements.length} found: is the check reading the pages?`);
  assert.deepEqual(elements.filter(({ element }) => !element.includes('crossOrigin="anonymous"')).map(({ file }) => file), []);
});
