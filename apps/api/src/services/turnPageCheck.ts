// The page check (pageOpen.ts) for changes made outside a development task: a single edit asked for in
// chat, or an app built from it. What the turn wrote is in the change journal with what was there
// before, so the page as it was can be put together again beside the page as it is.

import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readChangeJournal, type ChangeRecord } from "./changeJournal.js";
import { commandsArmed } from "./commandRunner.js";
import { checkPage, checkedSince, filesOf, pageBrowser } from "./pageOpen.js";
import { workspaceRoot } from "./workspace.js";

const ofAPage = /\.(?:html?|[cm]?js|css|json)$/i;

export type TurnCheck = {
  /** Something is broken or looks wrong: to be said before the reply's own words. */
  warning: string;
  /** What to say after them when nothing is. */
  note: string;
};

const textOf = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** A copy of the project with the turn's writes taken back out, the last one first. */
function asItWas(folder: string, records: ChangeRecord[]): { folder: string; remove: () => void } {
  const holder = mkdtempSync(path.join(os.tmpdir(), "trhai-was-"));
  const copy = path.join(holder, "project");
  mkdirSync(copy);
  for (const relative of filesOf(folder)) {
    mkdirSync(path.dirname(path.join(copy, relative)), { recursive: true });
    copyFileSync(path.join(folder, relative), path.join(copy, relative));
  }
  const inCopy = (file: string): string => path.join(copy, path.relative(folder, file));
  for (const record of [...records].reverse()) {
    const here = inCopy(record.path);
    if (record.kind === "move") {
      const from = record.from ? inCopy(record.from) : null;
      if (from && from.startsWith(copy + path.sep) && existsSync(here)) cpSync(here, from);
      rmSync(here, { force: true, recursive: true });
    } else if (record.beforeHash === null) {
      rmSync(here, { force: true });
    } else if (record.beforeText !== null) {
      mkdirSync(path.dirname(here), { recursive: true });
      writeFileSync(here, record.beforeText, "utf8");
    }
  }
  return { folder: copy, remove: () => rmSync(holder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }) };
}

/** Opens the pages that this turn's writes touched. Null when there was nothing to open. */
export async function checkTurnPages(since: string): Promise<TurnCheck | null> {
  if (!pageBrowser()) return null;
  const root = path.resolve(workspaceRoot());
  const projects = new Map<string, ChangeRecord[]>();
  for (const record of readChangeJournal()) {
    if (record.at < since) continue;
    const parts = path.relative(root, path.resolve(record.path)).split(path.sep);
    // A file in a project's folder, not one lying loose in the workspace or outside it.
    if (parts.length < 2 || parts[0] === ".." || path.isAbsolute(parts[0]) || !ofAPage.test(record.path)) continue;
    const list = projects.get(parts[0]) ?? [];
    list.push(record);
    projects.set(parts[0], list);
  }

  const warnings: string[] = [];
  const notes: string[] = [];
  for (const [project, records] of [...projects].slice(0, 2)) {
    const folder = path.join(root, project);
    // A development task has already opened it in this turn.
    if (!existsSync(folder) || checkedSince(folder, since) || !filesOf(folder).some((file) => /\.html?$/i.test(file))) continue;
    let was: ReturnType<typeof asItWas> | null = null;
    try {
      was = asItWas(folder, records);
      if (records.every((record) => textOf(record.path) === textOf(path.join(was!.folder, path.relative(folder, record.path))))) continue;
      // The page that was changed is the one to open, when it is a page.
      const changed = records.map((record) => path.relative(folder, path.resolve(record.path)).split(path.sep).join("/")).find((file) => /\.html?$/i.test(file));
      const isNew = changed !== undefined && !existsSync(path.join(was.folder, changed));
      const seen = await checkPage(isNew ? path.join(was.folder, "not-there") : was.folder, folder, { mayRun: commandsArmed(), ...(changed ? { page: changed } : {}) });
      const wrong = [...seen.broken, ...seen.doubts];
      if (wrong.length > 0) warnings.push(`I opened ${project}'s page and it is not right:\n${wrong.map((one) => `- ${one}`).join("\n")}\nSo this is not done. Say "undo that" to take the last change back.`);
      else if (seen.note) notes.push(seen.note);
    } catch {
      // The reply stands without a check rather than the turn failing over one.
    } finally {
      try { was?.remove(); } catch { /* left in the temp folder */ }
    }
  }
  return warnings.length + notes.length === 0 ? null : { warning: warnings.join("\n\n"), note: notes.join("\n") };
}
