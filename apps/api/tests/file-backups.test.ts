import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The workspace and a folder outside it, made before anything reads where the workspace is.
const workspace = mkdtempSync(path.join(tmpdir(), "trhai-backups-ws-"));
const outside = mkdtempSync(path.join(tmpdir(), "trhai-backups-outside-"));
process.env.ASCEND_WORKSPACE = workspace;

const { runTool } = await import("../src/services/agentTools.js");
const { armCommands } = await import("../src/services/commandRunner.js");
const { backUpBeforeChange, backupsRoot, listBackups, pruneBackups } = await import("../src/services/fileBackups.js");
const { dataInventory } = await import("../src/services/dataInventory.js");
const { eraseSubject, heldBy } = await import("../src/services/privacy.js");
const { readChangeJournal } = await import("../src/services/changeJournal.js");

// Inside the workspace every change can be undone from the Files screen. Outside it - a
// project or a server config reached with machine access - nothing could put a file
// back. Now the version there is copied first, the reply says where, and without a copy
// the file is not changed.

const context = (request = "") => ({ memories: [], knowledge: [], request });
const keptAt = (content: string): string | null => /The version before is kept at (.+)\.$/.exec(content)?.[1] ?? null;

test.beforeEach(() => {
  armCommands();
  rmSync(backupsRoot(), { recursive: true, force: true });
});

test("writing over a file outside the workspace keeps the version before, and says where", async () => {
  const target = path.join(outside, "server.cfg");
  writeFileSync(target, "hostname = Old Name\nmaxPlayers = 60\n");

  const result = await runTool({ name: "write_file", arguments: { path: target, content: "hostname = New Name\nmaxPlayers = 60\n" } },
    context(`write the new hostname into ${target}`));
  assert.equal(result.ok, true, result.content);
  const copy = keptAt(result.content);
  assert.ok(copy, result.content);
  assert.equal(readFileSync(copy, "utf8"), "hostname = Old Name\nmaxPlayers = 60\n", "the copy is the file as it was");
  assert.equal(readFileSync(target, "utf8"), "hostname = New Name\nmaxPlayers = 60\n");
  assert.ok(copy.startsWith(backupsRoot()), "kept in the app's data folder, not beside the person's file");
  assert.deepEqual(listBackups().map((backup) => backup.original), [path.resolve(target)]);

  // Restorable: putting the copy back gives exactly the original bytes.
  writeFileSync(target, readFileSync(copy));
  assert.equal(readFileSync(target, "utf8"), "hostname = Old Name\nmaxPlayers = 60\n");
});

test("an edit or an append outside the workspace keeps the version before it too", async () => {
  const target = path.join(outside, "notes.md");
  writeFileSync(target, "# Notes\nfirst line\n");

  const edited = await runTool({ name: "edit_file", arguments: { path: target, old_text: "first line", new_text: "changed line" } },
    context(`in ${target} change first line to changed line`));
  assert.equal(edited.ok, true, edited.content);
  assert.equal(readFileSync(keptAt(edited.content)!, "utf8"), "# Notes\nfirst line\n");

  const appended = await runTool({ name: "edit_file", arguments: { path: target, append: "last line" } },
    context(`add last line to the end of ${target}`));
  assert.equal(appended.ok, true, appended.content);
  assert.equal(readFileSync(keptAt(appended.content)!, "utf8"), "# Notes\nchanged line\n");
  assert.equal(listBackups().length, 2);
});

test("a new file outside, and any file in the workspace, needs no copy", async () => {
  const fresh = path.join(outside, "brand-new.txt");
  const made = await runTool({ name: "write_file", arguments: { path: fresh, content: "hello\n" } }, context(`write hello to ${fresh}`));
  assert.equal(made.ok, true, made.content);
  assert.equal(keptAt(made.content), null);

  writeFileSync(path.join(workspace, "inside.txt"), "before\n");
  const inside = await runTool({ name: "write_file", arguments: { path: "inside.txt", content: "after\n" } }, context("write after to inside.txt"));
  assert.equal(inside.ok, true, inside.content);
  assert.equal(keptAt(inside.content), null, "the workspace has its own undo");
  assert.equal(listBackups().length, 0);
});

test("when no copy can be kept, the file outside is not changed", async () => {
  const target = path.join(outside, "precious.txt");
  writeFileSync(target, "irreplaceable\n");
  // A file where the backups folder should be: no copy can be made under it.
  mkdirSync(path.dirname(backupsRoot()), { recursive: true });
  writeFileSync(backupsRoot(), "in the way");
  try {
    const result = await runTool({ name: "write_file", arguments: { path: target, content: "overwritten\n" } }, context(`overwrite ${target}`));
    assert.equal(result.ok, false);
    assert.match(result.content, /could not be kept .* it is not changed without one\. Nothing was written\./);
    assert.equal(readFileSync(target, "utf8"), "irreplaceable\n");
  } finally {
    rmSync(backupsRoot(), { force: true });
  }
});

test("copies older than 30 days, and the oldest beyond the limit, are removed", () => {
  const target = path.join(outside, "rotating.txt");
  const day = 24 * 60 * 60 * 1000;
  const now = new Date();
  for (const [index, age] of [40, 20, 10, 1].entries()) {
    writeFileSync(target, `version ${index}\n`);
    backUpBeforeChange(target, new Date(now.getTime() - age * day));
  }
  assert.equal(listBackups().length, 3, "the 40-day-old copy went when the next was made");
  assert.equal(pruneBackups(now, { copies: 2 }), 1);
  const left = listBackups();
  assert.deepEqual(left.map((backup) => readFileSync(backup.copy, "utf8")), ["version 3\n", "version 2\n"], "newest first, oldest out");
});

test("the copies are listed in Data and privacy, and erasing the whole copy removes them and the file history", () => {
  const target = path.join(outside, "listed.txt");
  writeFileSync(target, "a\n");
  backUpBeforeChange(target);
  const listed = dataInventory().files.find((file) => file.name === "file-backups/");
  assert.ok(listed, "listed");
  assert.match(listed.about, /1 copy of files outside the workspace/);
  assert.equal(listed.bytes, 2);

  const subject = { key: "backups-test", account: null };
  const held = heldBy(subject, { wholeCopy: true });
  assert.equal(held.thisCopy?.fileBackups, 1);

  const report = eraseSubject(subject, { ownData: false, wholeCopy: true, license: false, account: false });
  const step = report.steps.find((entry) => entry.step === "file history");
  assert.ok(step?.ok, JSON.stringify(report.steps));
  assert.match(step.detail, /1 backup copy removed; the files themselves were not touched/);
  assert.equal(listBackups().length, 0);
  assert.equal(readChangeJournal().length, 0);
  assert.equal(existsSync(target), true, "the person's own file stays");
});
