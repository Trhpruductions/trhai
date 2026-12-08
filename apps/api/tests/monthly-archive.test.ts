import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Where a store puts what it no longer holds itself (monthlyArchive.ts): the owner, 2026-12-08,
// "remember everything". Activity, finished work and schedule runs all keep theirs here.

const { createMonthlyArchive } = await import("../src/services/monthlyArchive.js");
const { looksEncrypted } = await import("../src/services/dataInventory.js");

type Entry = { at: string; note: string };
const isEntry = (value: unknown): value is Entry =>
  Boolean(value) && typeof (value as Entry).at === "string" && typeof (value as Entry).note === "string";

function make(persist: boolean) {
  const root = path.join(mkdtempSync(path.join(tmpdir(), "archive-")), "kept");
  return { root, archive: createMonthlyArchive<Entry>({ root, label: "test archive", persist, isEntry, monthOf: (entry) => entry.at.slice(0, 7) }) };
}

for (const persist of [true, false]) {
  test(`entries are filed by month, read back newest month first, and removed or erased on request (${persist ? "on disk" : "in memory"})`, () => {
    const { root, archive } = make(persist);
    archive.add("../../person one", [
      { at: "2026-10-03T00:00:00Z", note: "october" },
      { at: "2026-11-01T00:00:00Z", note: "november a" },
      { at: "not a time", note: "undated" }
    ]);
    archive.add("../../person one", [{ at: "2026-11-02T00:00:00Z", note: "november b" }]);

    assert.deepEqual(archive.months("../../person one"), ["2026-11", "2026-10", "undated"], "newest first, undated last");
    assert.deepEqual(archive.read("../../person one", "2026-11").map((entry) => entry.note), ["november a", "november b"], "in the order added");
    assert.deepEqual(archive.all("../../person one").map((entry) => entry.note), ["undated", "october", "november a", "november b"]);
    assert.deepEqual(archive.months("someone else"), []);

    if (persist) {
      const [folder] = readdirSync(root);
      assert.match(folder, /^[0-9a-f]{24}$/, "a key never names a path");
      for (const name of readdirSync(path.join(root, folder))) {
        assert.equal(looksEncrypted(path.join(root, folder, name)), true);
        assert.equal(readFileSync(path.join(root, folder, name), "utf8").includes("november"), false);
      }
    }

    assert.deepEqual(archive.remove("../../person one", (entry) => entry.note === "october").map((entry) => entry.note), ["october"]);
    assert.deepEqual(archive.months("../../person one"), ["2026-11", "undated"], "an emptied month is gone");

    archive.erase("../../person one");
    assert.deepEqual(archive.all("../../person one"), []);
    if (persist) assert.deepEqual(readdirSync(root), []);
    archive.add("x", [{ at: "2026-01-01T00:00:00Z", note: "x" }]);
    archive.clear();
    assert.deepEqual(archive.all("x"), []);
    if (persist) assert.equal(existsSync(root), false);
  });
}
