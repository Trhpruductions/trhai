import path from "node:path";
import { readChangeJournal } from "./changeJournal.js";
import { workspaceRoot } from "./workspace.js";

// "Did you actually change any files?", answered from what was written.
//
// Seen live in 0.1.20: after a reply that claimed a pause had been added and had
// added nothing, that question was answered by quoting two old saved memories.
// Left to the model it would be answered from what it had just claimed. Every
// write and edit goes in the change journal, so the answer is there to read.

type Turn = { from: number; to: number; tools: string[] };

const lastTurns = new Map<string, Turn>();
const kept = 100;

/** Tools that can change a file. A command can do it without the journal knowing which. */
const mayWrite = /^(?:write_|edit_|change_|build_|save_|restore_|undo_|run_command|run_tests|make_|create_|convert_|package_|game_project)/;

export function noteTurn(sessionId: string, from: number, tools: readonly string[], to: number = Date.now()): void {
  lastTurns.delete(sessionId);
  lastTurns.set(sessionId, { from, to, tools: [...tools] });
  const oldest = lastTurns.keys().next().value;
  if (lastTurns.size > kept && oldest !== undefined) lastTurns.delete(oldest);
}

/** Whether the message asks what the assistant itself just changed in files. */
export function asksWhatItChanged(message: string): boolean {
  const text = (message ?? "").trim();
  const lead = "^(?:(?:so|and|wait|ok|okay|but)[, ]+)?";
  return new RegExp(`${lead}(?:did you|have you)\\s+(?:actually\\s+|really\\s+|even\\s+|just\\s+)?(?:change|edit|modify|update|write|create|save|make changes to)d?\\s+(?:(?:any|the|some|my|a)\\s+)?(?:files?|anything|code|game|project)\\b`, "i").test(text)
    || new RegExp(`${lead}(?:what|which)\\s+(?:files?\\s+)?(?:did you|have you)\\s+(?:actually\\s+|just\\s+)?(?:change|edit|modify|update|write|create|save)`, "i").test(text);
}

/**
 * The answer, or null where the record cannot give one: nothing has been asked
 * yet, or something ran that can change files without the journal saying which.
 */
export function whatItChanged(sessionId: string): string | null {
  const turn = lastTurns.get(sessionId);
  if (!turn) return null;
  const root = workspaceRoot();
  const files = [...new Set(readChangeJournal()
    .filter((change) => {
      const at = Date.parse(change.at);
      return at >= turn.from && at <= turn.to;
    })
    .map((change) => {
      const inside = path.relative(root, change.path);
      return inside && !inside.startsWith("..") && !path.isAbsolute(inside) ? inside.replace(/\\/g, "/") : change.path;
    }))];
  if (files.length > 0) {
    return `Yes. My last reply wrote ${files.length === 1 ? "this file" : `these ${files.length} files`}:\n\n${files.map((file) => `- ${file}`).join("\n")}`;
  }
  if (turn.tools.some((tool) => mayWrite.test(tool))) return null;
  return "No. My last reply did not write or edit any file.";
}

/** For tests. */
export function resetTurns(): void {
  lastTurns.clear();
}
