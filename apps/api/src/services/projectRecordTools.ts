import { existsSync, statSync } from "node:fs";
import path from "node:path";
import {
  addDecision, addItem, describeProject, emptyProject, findItem, maxItems, projectRecordFile, readProjectRecord, writeProjectRecord,
  type ProjectItem, type ProjectRecord
} from "./projectRecord.js";

// The assistant's hands on a project's record (projectRecord.ts): one tool, a few actions, each leaving the record in
// the project's own folder.
//   show      the record: what it is, still to do, known issues, done, decisions
//   set       what the project is (purpose) and what it is made with (stack)
//   add       a line to do, a known issue or a finished item (list: open, issue or done)
//   finish    a to-do line done, or an issue fixed: it moves to the done list with a note
//   drop      a line taken off the to-do list or the issues, for good (the person decided against it)
//   decide    a decision, with the date
//
// It keeps what is true of the work; it does not do the work, and it does not claim a line is finished unless told.

export const projectToolNames = ["project_notes"] as const;
export type ProjectToolName = (typeof projectToolNames)[number];
export type ProjectResult = { ok: boolean; content: string };

export type ProjectFolders = {
  /** A project folder as the person named it, placed where this run may write; or why not. */
  resolve: (project: string) => { ok: true; path: string } | { ok: false; reason: string };
  /** The project the conversation is working in, if any, as the short name to give back to `resolve`. */
  current: () => string | null;
  /** The projects that already have a record (short names). */
  withRecords: () => string[];
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function locate(args: Record<string, unknown>, folders: ProjectFolders): { ok: true; root: string; shown: string } | { ok: false; content: string } {
  let shown = text(args.project ?? args.folder);
  if (!shown) {
    const now = folders.current();
    if (now) shown = now;
    else {
      const found = folders.withRecords();
      if (found.length === 1) shown = found[0];
      else if (found.length === 0) return { ok: false, content: "Say which project, in project (its folder in the workspace). No project has a record yet." };
      else return { ok: false, content: `Say which project, in project. Those with a record: ${found.join(", ")}.` };
    }
  }
  const placed = folders.resolve(shown);
  if (!placed.ok) return { ok: false, content: `${placed.reason} Nothing was changed.` };
  if (!existsSync(placed.path) || !statSync(placed.path).isDirectory()) {
    return { ok: false, content: `There is no project folder called ${shown} in the workspace, so no record was made. Nothing was changed.` };
  }
  return { ok: true, root: placed.path, shown };
}

const listOf = (word: string): "open" | "issues" | "done" | null => {
  const wanted = word.toLowerCase();
  if (/^(?:open|todo|to-do|to do|task|tasks|next|still)/.test(wanted)) return "open";
  if (/^(?:issue|issues|bug|bugs|problem|known)/.test(wanted)) return "issues";
  if (/^(?:done|finished|complete|completed)/.test(wanted)) return "done";
  return null;
};

export function runProjectTool(name: ProjectToolName, args: Record<string, unknown>, folders: ProjectFolders, now: Date): ProjectResult {
  if (name !== "project_notes") return { ok: false, content: `${name} is not a project tool.` };
  const action = text(args.action).toLowerCase();
  const stamp = now.toISOString();
  const where = locate(args, folders);
  if (!where.ok) return { ok: false, content: where.content };

  const loaded = readProjectRecord(where.root);
  if (!loaded.ok && !loaded.missing) return { ok: false, content: loaded.reason };
  const existed = loaded.ok;
  const record: ProjectRecord = loaded.ok ? loaded.record : emptyProject(text(args.title ?? args.name) || path.basename(where.root), stamp);
  const save = () => { record.updated = stamp; writeProjectRecord(where.root, record); };
  const file = path.posix.join(where.shown.replace(/\\/g, "/"), projectRecordFile);

  if (action === "show" || action === "" || action === "status" || action === "list") {
    if (!existed) return { ok: true, content: `${where.shown} has no record yet. Start one by setting what it is (action set, purpose and stack) or adding a line (action add).` };
    return { ok: true, content: describeProject(record) };
  }

  if (action === "set" || action === "update") {
    const changed: string[] = [];
    const purpose = text(args.purpose);
    const stack = text(args.stack);
    const given = text(args.title ?? args.name);
    if (purpose && purpose !== record.purpose) { record.purpose = purpose.slice(0, 400); changed.push("purpose"); }
    if (stack && stack !== record.stack) { record.stack = stack.slice(0, 200); changed.push("stack"); }
    if (given && given !== record.name) { record.name = given.slice(0, 80); changed.push("name"); }
    if (changed.length === 0) return { ok: false, content: "Nothing to change: give a purpose, a stack or a title. Nothing was changed." };
    save();
    return { ok: true, content: `${existed ? "Updated" : "Started the record with"} ${changed.join(", ")} in ${file}.` };
  }

  if (action === "add" || action === "note") {
    const list = listOf(text(args.list) || "open");
    if (!list) return { ok: false, content: `list is open (still to do), issue (known issue) or done; "${text(args.list)}" is not. Nothing was changed.` };
    const made = addItem(record, list, text(args.text ?? args.item ?? args.note), stamp);
    if ("refused" in made) return { ok: false, content: `${made.refused} Nothing was changed.` };
    save();
    const label = list === "open" ? "still to do" : list === "issues" ? "known issues" : "done";
    return { ok: true, content: `Added to ${label} as ${made.n}: ${made.text}${existed ? "" : ` (and started the record in ${file})`}.` };
  }

  if (action === "finish" || action === "close" || action === "fix" || action === "resolve" || action === "complete") {
    if (!existed) return { ok: false, content: `${where.shown} has no record yet, so there is nothing to finish. Nothing was changed.` };
    const reference = text(args.item ?? args.text);
    if (!reference) return { ok: false, content: "finish needs the item, by its number or words, in item. Nothing was changed." };
    const wanted = listOf(text(args.list));
    const pools: Array<["open" | "issues", ProjectItem[]]> = wanted === "open" ? [["open", record.open]] : wanted === "issues" ? [["issues", record.issues]] : [["open", record.open], ["issues", record.issues]];
    const hits: Array<{ from: "open" | "issues"; item: ProjectItem }> = [];
    for (const [from, pool] of pools) {
      const found = findItem(pool, reference);
      if (found.kind === "one") hits.push({ from, item: found.item });
      else if (found.kind === "several") hits.push(...found.items.map((item) => ({ from, item })));
    }
    if (hits.length === 0) return { ok: false, content: `Nothing on the to-do or issues list matches "${reference}". Nothing was changed.` };
    if (hits.length > 1) return { ok: false, content: `"${reference}" could mean any of these - name one by its number: ${hits.map((hit) => `${hit.item.n}. ${hit.item.text}`).join("; ")}. Nothing was changed.` };
    const { from, item } = hits[0];
    const pool = from === "open" ? record.open : record.issues;
    pool.splice(pool.indexOf(item), 1);
    const note = text(args.note);
    const line = from === "issues" ? `Fixed: ${item.text}` : item.text;
    const moved: ProjectItem = { n: item.n, text: note ? `${line} (${note.slice(0, 120)})` : line, on: item.on, closed: stamp };
    record.done.push(moved);
    if (record.done.length > maxItems) record.done.splice(0, record.done.length - maxItems);
    save();
    return { ok: true, content: `Moved to done: ${moved.n}. ${moved.text}. ${plural(record.open.length, "to-do line")} and ${plural(record.issues.length, "known issue")} remain.` };
  }

  if (action === "drop" || action === "remove") {
    if (!existed) return { ok: false, content: `${where.shown} has no record yet. Nothing was changed.` };
    const reference = text(args.item ?? args.text);
    if (!reference) return { ok: false, content: "drop needs the item, by its number or words, in item. Nothing was changed." };
    const wanted = listOf(text(args.list));
    const pools: Array<["open" | "issues", ProjectItem[]]> = wanted === "open" ? [["open", record.open]] : wanted === "issues" ? [["issues", record.issues]] : [["open", record.open], ["issues", record.issues]];
    const hits: Array<{ pool: ProjectItem[]; item: ProjectItem }> = [];
    for (const [, pool] of pools) {
      const found = findItem(pool, reference);
      if (found.kind === "one") hits.push({ pool, item: found.item });
      else if (found.kind === "several") hits.push(...found.items.map((item) => ({ pool, item })));
    }
    if (hits.length === 0) return { ok: false, content: `Nothing on the to-do or issues list matches "${reference}". Nothing was changed.` };
    if (hits.length > 1) return { ok: false, content: `"${reference}" could mean any of these - name one by its number: ${hits.map((hit) => `${hit.item.n}. ${hit.item.text}`).join("; ")}. Nothing was changed.` };
    hits[0].pool.splice(hits[0].pool.indexOf(hits[0].item), 1);
    save();
    return { ok: true, content: `Took off the list: ${hits[0].item.n}. ${hits[0].item.text}. It was not marked done.` };
  }

  if (action === "decide" || action === "decision") {
    const made = addDecision(record, text(args.decision ?? args.text ?? args.note), stamp);
    if ("refused" in made) return { ok: false, content: `${made.refused} Nothing was recorded.` };
    save();
    return { ok: true, content: `Recorded the decision: ${made.text} (${plural(record.decisions.length, "decision")} so far).` };
  }

  return { ok: false, content: `Unknown action "${action}". The actions are: show, set, add, finish, drop, decide.` };
}
