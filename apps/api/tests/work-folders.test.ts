import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { driveLetterOf, type Drive } from "../src/services/storagePlacement.js";
import { bigWorkDir, sweepOldWork, workParent } from "../src/services/workFolders.js";
import { createRenderWorkDir } from "../src/services/frameRenderer.js";

// Everything here happens in this run's own temp folder: the "other drive" is a folder there, which
// rootOf points a drive letter at. Nothing is read from or written to the PC's real drives.

const GB = 1024 ** 3;
const home = driveLetterOf(tmpdir()) ?? "C";
const other = home === "Q" ? "R" : "Q";
const windows = "win32";

function scene(homeFree = 2 * GB, otherFree = 900 * GB) {
  const root = mkdtempSync(path.join(tmpdir(), "work-folders-"));
  const temp = path.join(root, "temp");
  const otherRoot = path.join(root, `drive-${other.toLowerCase()}`);
  mkdirSync(temp, { recursive: true });
  mkdirSync(otherRoot, { recursive: true });
  const drives: Drive[] = [
    { letter: home, freeBytes: homeFree, totalBytes: 1000 * GB },
    { letter: other, freeBytes: otherFree, totalBytes: 4000 * GB }
  ];
  const rootOf = (letter: string) => (letter === other ? otherRoot : path.join(root, `drive-${letter.toLowerCase()}`));
  return { root, temp, otherRoot, drives, rootOf };
}

test("a big job's working folder goes on the roomiest drive, in TRHAI-Storage\\work", () => {
  const { temp, otherRoot, drives, rootOf } = scene();
  const parent = workParent({ temp, drives, rootOf, platform: windows });
  assert.equal(parent, path.join(otherRoot, "TRHAI-Storage", "work"));
  const made = bigWorkDir("video-1234", { temp, drives, rootOf, platform: windows });
  assert.equal(path.dirname(made), parent);
  assert.match(path.basename(made), /^trhai-video-1234-/);
  assert.equal(existsSync(made), true);
});

test("it stays in the temp folder when no drive is roomier by 10 GB, off Windows, or when the drives are not known", () => {
  const close = scene(900 * GB, 905 * GB);
  assert.equal(workParent({ temp: close.temp, drives: close.drives, rootOf: close.rootOf, platform: windows }), close.temp);
  const linux = scene();
  assert.equal(workParent({ temp: linux.temp, drives: linux.drives, rootOf: linux.rootOf, platform: "linux" }), linux.temp);
  const none = scene();
  assert.equal(workParent({ temp: none.temp, drives: [], rootOf: none.rootOf, platform: windows }), none.temp);
});

test("a drive whose folder cannot be made is no reason to fail the job: the temp folder is used", () => {
  const { root, temp, drives } = scene();
  // A file where the drive's root folder should be: nothing can be made inside it.
  const blocked = path.join(root, "a-file");
  writeFileSync(blocked, "not a folder");
  assert.equal(workParent({ temp, drives, rootOf: () => blocked, platform: windows }), temp);
});

test("in the tests the drives are none, so a render's frames go in this run's own temp folder", () => {
  const made = createRenderWorkDir();
  assert.equal(path.dirname(made), tmpdir());
  assert.match(path.basename(made), /^trhai-video-[0-9a-f]{8}-/);
});

test("a crash's leftovers are removed after a day; a running job's folder, other names, files and links are not", () => {
  const { root, temp, drives, rootOf } = scene();
  const deps = { temp, drives, rootOf, platform: windows };
  const parent = workParent(deps);
  const now = Date.now();
  const dayAgo = (now - 25 * 60 * 60 * 1000) / 1000;

  const leftover = bigWorkDir("video-old", deps);
  mkdirSync(path.join(leftover, "frames"));
  writeFileSync(path.join(leftover, "frames", "frame000001.png"), "png");
  utimesSync(leftover, dayAgo, dayAgo);

  const running = bigWorkDir("music-video", deps);

  const notOurs = path.join(parent, "someone-elses");
  mkdirSync(notOurs);
  utimesSync(notOurs, dayAgo, dayAgo);

  const ourNameButAFile = path.join(parent, "trhai-note.txt");
  writeFileSync(ourNameButAFile, "x");
  utimesSync(ourNameButAFile, dayAgo, dayAgo);

  // A link with our name, pointing somewhere that must survive.
  const precious = path.join(root, "precious");
  mkdirSync(precious);
  writeFileSync(path.join(precious, "keep.txt"), "keep");
  const link = path.join(parent, "trhai-link");
  symlinkSync(precious, link, "junction");

  const removed = sweepOldWork(deps, now);

  assert.deepEqual(removed, [leftover]);
  assert.equal(existsSync(leftover), false);
  assert.equal(existsSync(running), true);
  assert.equal(existsSync(notOurs), true);
  assert.equal(existsSync(ourNameButAFile), true);
  assert.equal(existsSync(path.join(precious, "keep.txt")), true);
  assert.equal(existsSync(link), true);
});

test("the sweep does nothing off Windows or where there is no work folder", () => {
  const { temp, drives, rootOf } = scene();
  assert.deepEqual(sweepOldWork({ temp, drives, rootOf, platform: "linux" }), []);
  assert.deepEqual(sweepOldWork({ temp, drives, rootOf, platform: windows }), []);
});
