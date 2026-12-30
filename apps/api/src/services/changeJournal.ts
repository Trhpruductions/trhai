import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { dataRoot } from "./dataDirectory.js";

export type ChangeRecord = {
  id: string;
  at: string;
  kind: "write" | "edit" | "move";
  /** Where it is now. */
  path: string;
  /** On a move: where it was. */
  from?: string;
  beforeHash: string | null;
  afterHash: string;
  beforeText: string | null;
  afterText: string;
};

function journalPath(): string {
  const root = dataRoot();
  mkdirSync(root, { recursive: true });
  return path.join(root, "change-journal.json");
}

function atomicJsonWrite(filePath: string, value: unknown): void {
  const temp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2), "utf8");
  renameSync(temp, filePath);
}

export function readChangeJournal(): ChangeRecord[] {
  const filePath = journalPath();
  if (!existsSync(filePath)) return [];
  try {
    const value = JSON.parse(readFileSync(filePath, "utf8"));
    return Array.isArray(value) ? value as ChangeRecord[] : [];
  } catch {
    return [];
  }
}

export function recordChange(record: Omit<ChangeRecord, "id" | "at">): ChangeRecord {
  const complete: ChangeRecord = {
    ...record,
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    at: new Date().toISOString()
  };
  const journal = readChangeJournal();
  atomicJsonWrite(journalPath(), [...journal.slice(-199), complete]);
  return complete;
}

/** Drop every record, and the text each holds. For erasing a whole copy; returns how many there were. */
export function clearChangeJournal(): number {
  const count = readChangeJournal().length;
  if (count > 0) atomicJsonWrite(journalPath(), []);
  return count;
}

export function removeChangeRecord(id: string): boolean {
  const journal = readChangeJournal();
  const remaining = journal.filter((entry) => entry.id !== id);
  if (remaining.length === journal.length) return false;
  atomicJsonWrite(journalPath(), remaining);
  return true;
}
