// What an Unreal game wrote down: the errors and warnings of its latest run, and its latest crash.
//
// "Why did my game crash" had no answer the app could stand behind. The engine writes a log of
// thousands of lines; the few that matter are picked out here, counted, and shown with the line of
// the game's own code where the log names one. Nothing is left out without saying how much.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { unrealProject } from "./unrealProject.js";

export type LogEntry = { level: "crash" | "error" | "warning"; text: string; times: number };

export type UnrealLog = {
  file: string | null;
  when: Date | null;
  entries: LogEntry[];
  crash: { when: Date; message: string } | null;
};

const stamp = /^\[[\d.:-]+\]\[\s*\d+\]/;
const crashLine = /Fatal error|Assertion failed|Unhandled Exception|=== Handled ensure|^Ensure condition failed|LogWindows: Error:|appError called/i;
const errorLine = /^\s*(?:Log\w+|PIE|Script): Error:|\b(?:fatal )?error (?:C|LNK)\d{4}\b|\): error:/;
const warningLine = /^\s*(?:Log\w+|PIE|Script): Warning:/;

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The newest log of this project: the editor's and game's own, or the one kept for a game this app opened. */
function newestLog(dir: string, name: string): { file: string; when: Date } | null {
  const candidates = [path.join(os.tmpdir(), `trhai-unreal-${squash(name)}-game.log`)];
  try {
    const folder = path.join(dir, "Saved", "Logs");
    for (const entry of readdirSync(folder)) {
      // "-backup-" files are earlier runs; other logs in there are tools', not the game's.
      if (entry.toLowerCase().startsWith(name.toLowerCase()) && /^[^-]*(?:_\d+)?\.log$/i.test(entry)) candidates.push(path.join(folder, entry));
    }
  } catch {
    // Never run from the editor: only the app's own log can be there.
  }
  let best: { file: string; when: Date } | null = null;
  for (const file of candidates) {
    try {
      const when = statSync(file).mtime;
      if (!best || when > best.when) best = { file, when };
    } catch {
      // Not there.
    }
  }
  return best;
}

function newestCrash(dir: string): UnrealLog["crash"] {
  const folder = path.join(dir, "Saved", "Crashes");
  let best: UnrealLog["crash"] = null;
  try {
    for (const entry of readdirSync(folder)) {
      const report = path.join(folder, entry, "CrashContext.runtime-xml");
      if (!existsSync(report)) continue;
      const when = statSync(report).mtime;
      if (best && when <= best.when) continue;
      const message = /<ErrorMessage>([\s\S]*?)<\/ErrorMessage>/.exec(readFileSync(report, "utf8"))?.[1] ?? "";
      best = {
        when,
        message: message.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&")
          .trim().slice(0, 600) || "the report gives no message"
      };
    }
  } catch {
    // No crash has been reported.
  }
  return best;
}

export function logEntries(text: string): LogEntry[] {
  const counted = new Map<string, LogEntry>();
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(stamp, "");
    const level = crashLine.test(line) ? "crash" : errorLine.test(line) ? "error" : warningLine.test(line) ? "warning" : null;
    if (!level) continue;
    // Web addresses carry session ids and run to hundreds of characters.
    const shown = line.trim().replace(/(https?:\/\/[^\s?\]]+)\?[^\s\]]*/g, "$1").slice(0, 260);
    // The same complaint every frame differs only in its numbers; a warning repeated for a list of
    // things differs only in the name in quotes. Errors keep their names: which one failed matters.
    const plain = shown.replace(/0x[0-9a-f]+|\d+/gi, "#");
    const key = `${level}:${level === "warning" ? plain.replace(/'[^']*'|"[^"]*"/g, "'…'") : plain}`;
    const before = counted.get(key);
    if (before) before.times += 1;
    else counted.set(key, { level, text: shown, times: 1 });
  }
  return [...counted.values()];
}

export function readUnrealLog(dir: string): UnrealLog {
  const project = unrealProject(dir);
  const log = project ? newestLog(dir, project.name) : null;
  let entries: LogEntry[] = [];
  if (log) {
    try {
      entries = logEntries(readFileSync(log.file, "utf8"));
    } catch {
      // Held by a running engine in a way that refuses a read.
    }
  }
  return { file: log?.file ?? null, when: log?.when ?? null, entries, crash: project ? newestCrash(dir) : null };
}

const day = (when: Date) => `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")} ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;

/** What the person is told. */
export function describeUnrealLog(project: string, read: UnrealLog): string {
  if (!read.file && !read.crash) return `${project} has no log yet. It gets one when the game or the editor is run.`;
  const lines: string[] = [];
  if (read.crash) {
    const older = read.when && read.crash.when.getTime() < read.when.getTime() - 3_600_000;
    lines.push(`Latest crash report (${day(read.crash.when)}${older ? ", from before the latest run" : ""}):`, read.crash.message, "");
  }
  if (read.file && read.when) {
    const of = (level: LogEntry["level"]) => read.entries.filter((entry) => entry.level === level);
    const [crashes, errors, warnings] = [of("crash"), of("error"), of("warning")];
    lines.push(`Log of the latest run (${day(read.when)}, ${path.basename(read.file)}):`);
    const list = (title: string, entries: LogEntry[], most: number) => {
      if (entries.length === 0) return;
      lines.push("", `${title} (${entries.length} different):`);
      for (const entry of entries.slice(0, most)) lines.push(`- ${entry.text}${entry.times > 1 ? ` (${entry.times} of these)` : ""}`);
      if (entries.length > most) lines.push(`- and ${entries.length - most} more not shown`);
    };
    list("Crashes and failed checks", crashes, 5);
    list("Errors", errors, 8);
    list("Warnings", warnings, errors.length + crashes.length > 0 ? 3 : 8);
    if (read.entries.length === 0) lines.push("No errors or warnings in it.");
    else if (crashes.length + errors.length === 0) lines.push("", "No errors in it.");
  }
  return lines.join("\n").trim();
}

/** "what does the log say for CatfightUE", "why did my game crash", "read the Unreal log". */
export function unrealLogRequest(message: string, projects: string[], active: string | null | undefined): string | null {
  const text = (message ?? "").trim().replace(/[.?!]+$/, "");
  if (text.length > 160 || projects.length === 0) return null;
  const open = String.raw`(?:(?:please|can you|could you)\s+)*`;
  const found = new RegExp(`^${open}why (?:did|does|is) (.+?) (?:crash(?:ed|ing)?|keep crashing|close by itself)$`, "i").exec(text)
    ?? new RegExp(`^${open}(?:read|check|show(?: me)?|look at|open|summarise|summarize) (?:the |my )?(?:unreal |game |editor |crash )?(?:log|logs|crash report|crash log)(?: (?:of|for|from|in) (.+?))?$`, "i").exec(text)
    ?? new RegExp(`^${open}what(?:'s| is| does)? (?:in )?(?:the |my )?(?:unreal |game |editor )?(?:log|logs|crash report)(?: say)?(?: (?:of|for|from|in) (.+?))?$`, "i").exec(text);
  if (!found) return null;
  const only = projects.find((project) => project === active) ?? (projects.length === 1 ? projects[0] : null);
  const where = found[1]?.replace(/^(?:the|my)\s+/i, "");
  if (where) {
    const said = squash(where);
    const named = projects.find((project) => squash(project) === said || squash(project) === said.replace(/(?:game|project)$/, ""));
    if (named) return named;
    return /^(?:unreal)?(?:game|project|editor|it)$/.test(said) ? only : null;
  }
  // "read the log" alone could be any program's: only the Unreal words, or work already on the game, say which.
  return /unreal|game|editor|crash/i.test(text) || projects.includes(active ?? "") ? only : null;
}
