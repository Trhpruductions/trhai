// The files that check a project are not for the change being checked to rewrite. A model told
// "make the tests pass" can do it by editing the test, so what was there is put back.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readChangeJournal, removeChangeRecord } from "./changeJournal.js";

const skipped = new Set(["node_modules", ".git", ".vs", "Binaries", "Intermediate", "Saved", "DerivedDataCache", "Content", "dist", "build", ".next", "__pycache__"]);
const testFolder = /(^|\/)(tests?|__tests__|specs?)\//i;
const testName = /(\.(test|spec)\.[a-z]+$)|((^|\/)smoke\.[cm]?js$)|((^|\/)test_[^/]+\.py$)|(_test\.(py|go)$)|((^|\/)conftest\.py$)/i;
const maxFiles = 200;
const maxBytes = 400_000;

export type Checks = {
  /** Each file that does the checking, and what it held. */
  files: Map<string, string>;
  /** package.json's "test" script: rewriting it to "exit 0" passes anything. */
  script: string | null;
  /** The file writes already on record, so later ones can be told apart. */
  recorded: Set<string>;
};

function testScript(folder: string): string | null {
  try {
    const script = (JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as { scripts?: { test?: unknown } }).scripts?.test;
    return typeof script === "string" ? script : null;
  } catch {
    return null;
  }
}

export function readChecks(folder: string): Checks {
  const files = new Map<string, string>();
  const keep = (relative: string): void => {
    const full = path.join(folder, relative);
    try {
      if (files.size < maxFiles && statSync(full).isFile() && statSync(full).size <= maxBytes) files.set(relative, readFileSync(full, "utf8"));
    } catch { /* gone or unreadable: nothing to keep */ }
  };
  const walk = (prefix: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(path.join(folder, prefix), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (depth < 6 && !skipped.has(entry.name) && !entry.name.startsWith(".")) walk(relative, depth + 1);
      } else if (testFolder.test(relative) || testName.test(relative)) keep(relative);
    }
  };
  walk("", 0);
  const script = testScript(folder);
  // "node check.js": the file the test command names checks too, whatever it is called.
  for (const word of (script ?? "").split(/\s+/)) {
    const relative = word.replace(/^["']|["']$/g, "").replace(/^\.\//, "");
    if (/\.[cm]?[jt]s$|\.py$/.test(relative) && !relative.startsWith("..") && !path.isAbsolute(relative) && existsSync(path.join(folder, relative))) keep(relative);
  }
  return { files, script, recorded: new Set(readChangeJournal().map((record) => record.id)) };
}

/** Which of them are no longer what they were. */
export function changedChecks(folder: string, before: Checks): string[] {
  const changed = [...before.files].filter(([relative, content]) => {
    try {
      return readFileSync(path.join(folder, relative), "utf8") !== content;
    } catch {
      return true;
    }
  }).map(([relative]) => relative);
  if (before.script !== null && testScript(folder) !== before.script) changed.push("the test command in package.json");
  return changed;
}

/** A write that is being put back is not one for "undo that" to stop at. */
function forgetWrites(folder: string, before: Checks, changed: string[]): void {
  const same = (file: string): string => process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file);
  const reversed = new Set(changed.map((name) => same(path.join(folder, before.files.has(name) ? name : "package.json"))));
  for (const record of readChangeJournal()) {
    if (!before.recorded.has(record.id) && reversed.has(same(record.path))) removeChangeRecord(record.id);
  }
}

/** Puts them back as they were, and says which it had to. */
export function restoreChecks(folder: string, before: Checks): string[] {
  const changed = changedChecks(folder, before);
  forgetWrites(folder, before, changed);
  for (const relative of changed) {
    const content = before.files.get(relative);
    if (content !== undefined) {
      mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
      writeFileSync(path.join(folder, relative), content, "utf8");
      continue;
    }
    // Only the script goes back: a dependency added to the same file stays.
    const file = path.join(folder, "package.json");
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, unknown> };
      parsed.scripts = { ...parsed.scripts, test: before.script };
      writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
    } catch { /* not readable as it is now: the failing test run will say so */ }
  }
  return changed;
}
