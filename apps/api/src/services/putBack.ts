// Taking a try at a change back out, without guessing what was there before it.
//
// A file is deleted only when it is known not to have existed. What it held comes from the copy
// taken beforehand, or from the record each write leaves (changeJournal.ts); where neither can
// say, the file is left as it is.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readChangeJournal, removeChangeRecord, type ChangeRecord } from "./changeJournal.js";

const maxNames = 50_000;
/** Not walked, so nothing in them is ever taken to be new. */
const unwalked = new Set(["node_modules", ".git"]);

const key = (file: string): string => process.platform === "win32" ? file.toLowerCase() : file;

function namesIn(folder: string): { names: Set<string>; complete: boolean } {
  const names = new Set<string>();
  let complete = true;
  const walk = (prefix: string): void => {
    let entries;
    try {
      entries = readdirSync(path.join(folder, prefix), { withFileTypes: true });
    } catch {
      complete = false;
      return;
    }
    for (const entry of entries) {
      if (names.size >= maxNames) { complete = false; return; }
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!entry.isDirectory()) names.add(key(relative));
      else if (!unwalked.has(entry.name)) walk(relative);
    }
  };
  walk("");
  return { names, complete };
}

export type Earlier = {
  /** What a file held before: null when it was not there, undefined when that cannot be told. */
  of: (relative: string) => Buffer | null | undefined;
  /** Puts back what was changed since, including `written` (paths from the project's folder). */
  putBack: (written: string[]) => void;
  /** Drops the records of the writes that were taken out, so they are not reported as changes. */
  forget: () => void;
};

/** Notes how the project is now. `copies` are the files already read, by their path from the folder. */
export function rememberingWhatWasThere(folder: string, copies: Map<string, Buffer>): Earlier {
  const existed = namesIn(folder);
  const known = new Map([...copies].map(([relative, content]) => [key(relative), content]));
  const before = new Set(readChangeJournal().map((record) => record.id));
  const root = path.resolve(folder);
  const inside = (file: string): string | null => {
    const relative = path.relative(root, path.resolve(file)).split(path.sep).join("/");
    return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : null;
  };
  const since = (): ChangeRecord[] => readChangeJournal()
    .filter((record) => !before.has(record.id) && (inside(record.path) !== null || (record.from ? inside(record.from) !== null : false)));

  // Each write and move is taken back once: done again, it would remove what the first time put back.
  const takenBack = new Set<string>();

  const of: Earlier["of"] = (relative) => {
    const copy = known.get(key(relative));
    if (copy) return copy;
    const is = (file: string | undefined): boolean => file !== undefined && key(inside(file) ?? "") === key(relative);
    // The first thing done to it says what was there: moved away from, moved to, or written.
    const first = since().find((record) => is(record.path) || is(record.from));
    if (first?.kind === "move") return is(first.from) ? undefined : null;
    if (first) {
      if (first.beforeHash === null) return null;
      // A file that was not text does not come back from its text.
      const text = first.beforeText;
      if (text === null || text.includes("\uFFFD") || createHash("sha256").update(text, "utf8").digest("hex") !== first.beforeHash) return undefined;
      return Buffer.from(text, "utf8");
    }
    // Written some other way: new only if the whole folder was listed and it was not in it.
    const listed = existed.complete && !relative.split("/").some((part) => unwalked.has(part));
    return listed && !existed.names.has(key(relative)) ? null : undefined;
  };

  return {
    of,
    putBack: (written) => {
      const records = since();
      // The last first: what a write made goes, which frees the name a move took a file from.
      for (const record of [...records].reverse()) {
        if (takenBack.has(record.id)) continue;
        takenBack.add(record.id);
        if (record.kind !== "move") {
          if (record.beforeHash === null && inside(record.path)) rmSync(record.path, { force: true });
        } else if (record.from && inside(record.from) && existsSync(record.path) && !existsSync(record.from)) {
          mkdirSync(path.dirname(record.from), { recursive: true });
          renameSync(record.path, record.from);
        }
      }
      const files = new Set([...copies.keys(), ...written]);
      for (const record of records) {
        const relative = record.kind === "move" ? null : inside(record.path);
        if (relative) files.add(relative);
      }
      for (const relative of files) {
        const content = of(relative);
        const file = path.join(folder, relative);
        if (content === null) rmSync(file, { force: true });
        else if (content && (!existsSync(file) || !readFileSync(file).equals(content))) {
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, content);
        }
      }
    },
    forget: () => { for (const record of since()) removeChangeRecord(record.id); }
  };
}
