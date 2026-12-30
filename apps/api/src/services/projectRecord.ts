import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// A project's own record, kept in the project's folder (aethqorin-project.json) so it travels with the project, can be
// read and mended by the person, and is there however the assistant is run: what the project is, its stack, what is
// done, what is still to do, what is known to be wrong, and what was decided and why.
//
// Memory holds what the person said; this holds the state of the work. It is small on purpose: a line each, the newest
// last, with a hard limit so a long-lived project does not crowd the conversation when the record is recalled.

export const projectRecordFile = "aethqorin-project.json";

export type ProjectItem = { n: number; text: string; on: string; closed?: string };
export type ProjectDecision = { on: string; text: string };
export type ProjectCheck = { on: string; passed: boolean; said: string };

export type ProjectRecord = {
  version: 1;
  name: string;
  purpose: string;
  stack: string;
  done: ProjectItem[];
  open: ProjectItem[];
  issues: ProjectItem[];
  decisions: ProjectDecision[];
  /** How the last build and test run went, kept by the development tasks. */
  check?: ProjectCheck;
  created: string;
  updated: string;
};

export const maxItems = 60;
const maxLine = 300;

export const emptyProject = (name: string, now: string): ProjectRecord => ({
  version: 1, name, purpose: "", stack: "", done: [], open: [], issues: [], decisions: [], created: now, updated: now
});

export function readProjectRecord(folder: string): { ok: true; record: ProjectRecord } | { ok: false; missing: boolean; reason: string } {
  const file = path.join(folder, projectRecordFile);
  if (!existsSync(file)) return { ok: false, missing: true, reason: `There is no project record in ${path.basename(folder)} yet.` };
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Partial<ProjectRecord> | null;
    if (!value || typeof value !== "object" || typeof value.name !== "string") return { ok: false, missing: false, reason: `${projectRecordFile} is not a project record, so it was left alone.` };
    const text = (item: unknown): string => (typeof item === "string" ? item : "");
    const items = (list: unknown): ProjectItem[] => Array.isArray(list)
      ? list.filter((entry): entry is ProjectItem => !!entry && typeof entry.n === "number" && typeof entry.text === "string" && typeof entry.on === "string")
      : [];
    return {
      ok: true,
      record: {
        version: 1, name: value.name, purpose: text(value.purpose), stack: text(value.stack),
        done: items(value.done), open: items(value.open), issues: items(value.issues),
        decisions: Array.isArray(value.decisions) ? value.decisions.filter((entry): entry is ProjectDecision => !!entry && typeof entry.on === "string" && typeof entry.text === "string") : [],
        ...(value.check && typeof value.check.on === "string" && typeof value.check.passed === "boolean" && typeof value.check.said === "string"
          ? { check: { on: value.check.on, passed: value.check.passed, said: value.check.said } }
          : {}),
        created: text(value.created), updated: text(value.updated)
      }
    };
  } catch {
    return { ok: false, missing: false, reason: `${projectRecordFile} could not be read, so it was left alone. If you edited it by hand, check it is valid JSON.` };
  }
}

export function writeProjectRecord(folder: string, record: ProjectRecord): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, projectRecordFile), `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

const clean = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, maxLine);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Numbers run on across the whole record, so "item 4" means one thing wherever it is. */
function nextNumber(record: ProjectRecord): number {
  return Math.max(0, ...[...record.done, ...record.open, ...record.issues].map((item) => item.n)) + 1;
}

/** One item by its number ("4", "#4", "T4") or its words (the one containing them), in one list. */
export function findItem(list: ProjectItem[], reference: string): { kind: "one"; item: ProjectItem } | { kind: "several"; items: ProjectItem[] } | { kind: "none" } {
  const text = reference.trim();
  const numbered = /^[a-z]?\s*#?(\d{1,5})$/i.exec(text);
  if (numbered) {
    const item = list.find((entry) => entry.n === Number(numbered[1]));
    return item ? { kind: "one", item } : { kind: "none" };
  }
  const wanted = flat(text);
  if (!wanted) return { kind: "none" };
  const exact = list.filter((entry) => flat(entry.text) === wanted);
  if (exact.length === 1) return { kind: "one", item: exact[0] };
  const partial = list.filter((entry) => flat(entry.text).includes(wanted));
  if (partial.length === 1) return { kind: "one", item: partial[0] };
  return partial.length > 1 ? { kind: "several", items: partial } : { kind: "none" };
}

export function addItem(record: ProjectRecord, list: "done" | "open" | "issues", text: string, now: string): ProjectItem | { refused: string } {
  const line = clean(text);
  if (!line) return { refused: "There was nothing to write." };
  if (record[list].some((entry) => flat(entry.text) === flat(line))) return { refused: `"${line}" is already in the ${list === "issues" ? "known issues" : list} list.` };
  if (record[list].length >= maxItems) return { refused: `The ${list === "issues" ? "known issues" : list} list is full (${maxItems}). Close or remove some first.` };
  const item: ProjectItem = { n: nextNumber(record), text: line, on: now };
  record[list].push(item);
  return item;
}

export function addDecision(record: ProjectRecord, text: string, now: string): ProjectDecision | { refused: string } {
  const line = clean(text);
  if (!line) return { refused: "There was nothing to write." };
  if (record.decisions.length >= maxItems) return { refused: `There are already ${maxItems} decisions; the record keeps that many.` };
  const decision = { on: now, text: line };
  record.decisions.push(decision);
  return decision;
}

/**
 * Notes how a build and test run went. A record that cannot be read is left as it is: the person
 * edited it, and writing over it would lose what they wrote.
 */
export function noteCheck(folder: string, passed: boolean, said: string, now: string): void {
  const read = readProjectRecord(folder);
  if (!read.ok && !read.missing) return;
  const record = read.ok ? read.record : emptyProject(path.basename(folder), now);
  writeProjectRecord(folder, { ...record, check: { on: now, passed, said: clean(said) }, updated: now });
}

const checkLine = (check: ProjectCheck): string =>
  `Last build and test (${check.on.slice(0, 10)}): ${check.passed ? "passed" : "FAILED"}. ${check.said}`;

/** What the person sees: the whole record, kept short. */
export function describeProject(record: ProjectRecord): string {
  const lines: string[] = [`${record.name}${record.stack ? ` (${record.stack})` : ""}`];
  if (record.purpose) lines.push(`What it is: ${record.purpose}`);
  const section = (label: string, items: ProjectItem[]) => {
    if (items.length === 0) { lines.push(`${label}: none.`); return; }
    lines.push(`${label} (${items.length}):`, ...items.map((item) => `  ${item.n}. ${item.text}`));
  };
  if (record.check) lines.push(checkLine(record.check));
  section("Still to do", record.open);
  section("Known issues", record.issues);
  section("Done", record.done.slice(-8));
  if (record.done.length > 8) lines.push(`  (and ${plural(record.done.length - 8, "earlier item")})`);
  lines.push(record.decisions.length === 0 ? "Decisions: none yet." : `Decisions (${record.decisions.length}):`, ...record.decisions.slice(-6).map((decision) => `  ${decision.on.slice(0, 10)}: ${decision.text}`));
  return lines.join("\n");
}

/** The lines given to the model with a request about the project: short, and only what is not empty. */
export function recallLines(record: ProjectRecord): string {
  const parts: string[] = [];
  if (record.purpose) parts.push(`purpose: ${record.purpose}`);
  if (record.stack) parts.push(`stack: ${record.stack}`);
  if (record.check) parts.push(checkLine(record.check));
  if (record.open.length > 0) parts.push(`still to do: ${record.open.slice(0, 6).map((item) => item.text).join("; ")}${record.open.length > 6 ? ` (and ${record.open.length - 6} more)` : ""}`);
  if (record.issues.length > 0) parts.push(`known issues: ${record.issues.slice(0, 5).map((item) => item.text).join("; ")}${record.issues.length > 5 ? ` (and ${record.issues.length - 5} more)` : ""}`);
  if (record.done.length > 0) parts.push(`done so far: ${record.done.slice(-4).map((item) => item.text).join("; ")}`);
  if (record.decisions.length > 0) parts.push(`decisions: ${record.decisions.slice(-3).map((decision) => decision.text).join("; ")}`);
  if (parts.length === 0) return "";
  return `The record kept in the project's folder (${projectRecordFile}), what is true of the work now. Use it where it helps; do not recite it unless asked:\n${parts.map((part) => `- ${part}`).join("\n")}`.slice(0, 1800);
}
