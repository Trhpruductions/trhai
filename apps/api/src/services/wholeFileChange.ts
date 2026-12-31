// A change to a small project, asked for the way a small model can do it.
//
// Seen on 2026-12-31: the app's own model holds 8,192 tokens, and about 6,900 went on instructions
// and tool descriptions before it wrote a word. With room for a few lines it patched one half of a
// page and left the other. Here it is given the request and the files and nothing else, and writes
// each file it changes out whole; the app writes them. Files too big to be written back are shown
// without the rest of the project, and it sends the lines to find and what to put in their place.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { estimateTokens } from "./contextBudget.js";
import { contextWindow, generate, type LocalModelConfig } from "./localModel.js";
import { loadEngineModel } from "./modelEngine.js";
import { indexProject, matchFiles } from "./projectIndex.js";
import { unrealProject } from "./unrealProject.js";
import { workspaceRoot, writeWorkspaceFile } from "./workspace.js";

const shown = /\.(?:js|mjs|cjs|jsx|ts|tsx|html?|css|py|json)$/i;
const checks = /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[a-z]+$|(?:^|\/)smoke\.[cm]?js$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;
/** The record, the lock file, and what the project itself has saved: none is code to be rewritten. */
const kept = /(?:^|\/)(?:aethqorin-project|package-lock)\.json$|(?:^|\/)data\//i;
/** However large the window, this much is the most worth writing back in one reply. */
const mostFileTokens = 8_000;

export type ProjectFile = { path: string; text: string };

/** A reply's files: a line naming one, then its whole text in a fence. */
export function filesInReply(reply: string): ProjectFile[] {
  const header = /^\s*(?:={2,}|#{1,4}|File:|Path:)?\s*[`*]{0,3}([\w@.\/\\-]+\.[A-Za-z0-9]{1,6})[`*]{0,3}\s*(?:={2,}|:)?\s*$/i;
  const lines = reply.replace(/\r/g, "").split("\n");
  const files: ProjectFile[] = [];
  let named: string | null = null;
  for (let at = 0; at < lines.length; at += 1) {
    const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[at]);
    if (!fence) {
      const found = header.exec(lines[at]);
      if (found) named = found[1];
      else if (lines[at].trim()) named = null;
      continue;
    }
    const body: string[] = [];
    let end = at + 1;
    while (end < lines.length && !(lines[end].trim().startsWith(fence[1]) && /^\s*[`~]+\s*$/.test(lines[end]))) body.push(lines[end++]);
    // A reply that stops inside a file has not given the file.
    if (end >= lines.length) break;
    let name = named ?? /([\w@.\/\\-]+\.[A-Za-z0-9]{1,6})\s*$/.exec(fence[2])?.[1] ?? null;
    const first = header.exec(body[0] ?? "");
    if (first && /^\s*={2,}/.test(body[0])) {
      name ??= first[1];
      body.shift();
    }
    if (name) files.push({ path: name.replace(/\\/g, "/"), text: body.join("\n") });
    named = null;
    at = end;
  }
  return files;
}

const leftOut = /^\s*(?:\/\/|\/\*|<!--|#|\{\/\*)?\s*(?:\.{3}|…)\s*(?:\*\/\}?|-->)?\s*$|^\s*(?:\/\/|\/\*|<!--|#).{0,60}\b(?:rest of|remainder|existing (?:code|styles?|content|functions?)|unchanged|same as before|previous code)\b/i;

/** Why what was sent for a file cannot be written over it, or null when it can. */
export function onlyPartOf(before: string, after: string): string | null {
  const old = new Set(before.split("\n").map((line) => line.trim()));
  if (after.split("\n").some((line) => leftOut.test(line) && !old.has(line.trim()))) return "lines were left out of it";
  const was = before.trim().split("\n").length;
  if (/<(?:!doctype|html)\b/i.test(before) && !/<(?:!doctype|html)\b/i.test(after)) return "only a piece of the page was sent";
  if (was >= 20 && after.trim().split("\n").length < was * 0.4) return "only a small part of it was sent";
  return null;
}

export type Edit = { path: string; find: string; put: string };

/** A reply's edits: a line naming a file, then the lines to find in it and the lines to put there. */
export function editsInReply(reply: string): Edit[] {
  const header = /^\s*(?:={2,}|#{1,4}|File:|Path:)?\s*[`*]{0,3}([\w@.\/\\-]+\.[A-Za-z0-9]{1,6})[`*]{0,3}\s*(?:={2,}|:)?\s*$/i;
  const lines = reply.replace(/\r/g, "").split("\n");
  const edits: Edit[] = [];
  let named: string | null = null;
  for (let at = 0; at < lines.length; at += 1) {
    const found = header.exec(lines[at]);
    if (found) named = found[1].replace(/\\/g, "/");
    if (!/^<{5,}/.test(lines[at].trim()) || !named) continue;
    const find: string[] = [];
    const put: string[] = [];
    for (at += 1; at < lines.length && !/^={5,}$/.test(lines[at].trim()); at += 1) find.push(lines[at]);
    for (at += 1; at < lines.length && !/^>{5,}/.test(lines[at].trim()); at += 1) put.push(lines[at]);
    // A reply that stops inside an edit has not given it.
    if (at >= lines.length) break;
    edits.push({ path: named, find: find.join("\n"), put: put.join("\n") });
  }
  return edits;
}

/**
 * The file with the edit made, or why it cannot be. The lines are found as written, or failing that
 * with their indentation ignored, which small models seldom copy; either way they must be there once.
 */
export function applyEdit(text: string, edit: Edit): { text: string } | { why: string } {
  if (!edit.find.trim()) return { why: "the lines to find were empty" };
  const exact = text.indexOf(edit.find);
  if (exact >= 0 && text.indexOf(edit.find, exact + 1) < 0) return { text: text.slice(0, exact) + edit.put + text.slice(exact + edit.find.length) };
  const lines = text.split("\n");
  const wanted = edit.find.replace(/^\s*\n|\n\s*$/g, "").split("\n").map((line) => line.trim());
  const at = lines.map((_, index) => index).filter((index) => wanted.every((line, offset) => lines[index + offset]?.trim() === line));
  if (at.length === 0) return { why: `these lines are not in it: ${wanted.slice(0, 3).join(" / ").slice(0, 160)}` };
  if (at.length > 1) return { why: `these lines are in it ${at.length} times, so more of them are needed: ${wanted[0].slice(0, 100)}` };
  lines.splice(at[0], wanted.length, ...edit.put.split("\n"));
  return { text: lines.join("\n") };
}

/** The files a change could be made in, or null when this is not the kind of project this suits. */
function projectFiles(project: string, goal: string): ProjectFile[] | null {
  const folder = path.join(workspaceRoot(), project);
  if (unrealProject(folder) || /\bread ?me\b|\.md\b/i.test(goal)) return null;
  const testsAsked = /\b(?:tests?|specs?)\b/i.test(goal);
  const files = indexProject(folder)
    .filter((file) => shown.test(file.relative) && !kept.test(file.relative) && (testsAsked || !checks.test(file.relative)))
    .map((file) => ({ path: file.relative, text: readFileSync(path.join(folder, file.relative), "utf8").replace(/\r/g, "") }));
  return files.length > 0 ? files : null;
}

const size = (file: ProjectFile): number => estimateTokens(file.text) + 20;

/** A request about what is seen is made in the page first, whatever else mentions the same words. */
const seen = /\b(?:box|button|page|screen|colou?rs?|title|heading|list|table|menu|link|search|layout|style|font|dark|light|shows?|display)\b/i;

/**
 * For files too big to write back: the ones the request is most about, as many as leave room to
 * answer. Null when not even the first of them does.
 */
function filesToEdit(project: string, goal: string, files: ProjectFile[], room: number): ProjectFile[] | null {
  const matched = matchFiles(indexProject(path.join(workspaceRoot(), project)), goal).map((match) => match.file.relative);
  const rank = (file: ProjectFile) => {
    const found = matched.indexOf(file.path);
    return (seen.test(goal) && /\.(?:html?|css)$/i.test(file.path) ? 0 : 1000) + (found < 0 ? 500 : found);
  };
  const ordered = [...files].sort((a, b) => rank(a) - rank(b));
  if (size(ordered[0]) > room) return null;
  let used = 0;
  return ordered.filter((file) => {
    if (used + size(file) > room) return false;
    used += size(file);
    return true;
  });
}

function askForEdits(project: string, goal: string, files: ProjectFile[], others: string[], problem?: string): string {
  return [
    `You are changing the code of a project called ${project}.`,
    "",
    `The request, in the owner's words: ${goal}`,
    ...(problem ? ["", "This is what fails now. Fix it, and leave the tests as they are:", problem] : []),
    "",
    "Reply with edits only. Each one in exactly this form:",
    "",
    "=== path/of/file ===",
    "<<<<<<< FIND",
    "a few lines copied exactly from the file",
    "=======",
    "the lines to put in their place",
    ">>>>>>> END",
    "",
    "Rules:",
    "- Copy the FIND lines exactly, enough of them that they are in the file only once. Keep them few.",
    "- To add something, FIND the line beside where it goes and write that line again with the new lines.",
    "- Make every edit the request needs. A new box or button also needs the script that makes it work.",
    "- No other words.",
    ...(others.length ? ["", `The project also has, not shown: ${others.join(", ")}.`] : []),
    "",
    "The files as they are now:",
    ...files.flatMap((file) => ["", `=== ${file.path} ===`, "```", file.text.replace(/\n+$/, ""), "```"])
  ].join("\n");
}

function ask(project: string, goal: string, files: ProjectFile[], problem?: string): string {
  return [
    `You are changing the code of a small project called ${project}.`,
    "",
    `The request, in the owner's words: ${goal}`,
    ...(problem ? ["", "This is what fails now. Fix it, and leave the tests as they are:", problem] : []),
    "",
    "Reply with every file you change, each written out complete from its first line to its last, in exactly this form:",
    "",
    "=== path/of/file ===",
    "```",
    "the whole file",
    "```",
    "",
    "Rules:",
    "- Only the files that need to change, and every one that does.",
    "- Write each in full. Never leave lines out and never write \"rest unchanged\".",
    "- When you change or remove a box, a name or a function, change every line that uses it, in every file.",
    "- Keep everything the request does not ask you to change.",
    "- No other words.",
    "",
    "The files as they are now:",
    ...files.flatMap((file) => ["", `=== ${file.path} ===`, "```", file.text.replace(/\n+$/, ""), "```"])
  ].join("\n");
}

export type WholeChange = { ok: boolean; files: string[]; result: string };

/**
 * Makes the change, or returns null to say this is not the way to make it: the project is too big or
 * not of this kind, or no file came back that could be written. Nothing is written when it is null.
 */
export async function changeWholeFiles(options: {
  config: LocalModelConfig; project: string; goal: string; problem?: string; cancel?: AbortSignal;
}): Promise<WholeChange | null> {
  const { project, goal, problem, cancel } = options;
  const loaded = await loadEngineModel(options.config.baseUrl, options.config.model, { signal: cancel, timeoutMs: options.config.timeoutMs });
  if (!loaded.ok) return null;
  const config = { ...options.config, model: loaded.id };
  const window = loaded.windowTokens ?? contextWindow(config);
  const every = projectFiles(project, goal);
  if (!every) return null;
  // Written back whole when there is room to read them all and write them again, with room to grow.
  const whole = every.reduce((sum, file) => sum + size(file), 0) <= Math.min(Math.floor((window - 1_200) / 2.3), mostFileTokens);
  const files = whole ? every : filesToEdit(project, goal, every, Math.min(window - 3_000, mostFileTokens * 2));
  if (!files) return null;

  const folder = path.join(workspaceRoot(), project);
  const known = new Map(files.map((file) => [file.path, file.text]));
  const written: string[] = [];
  const save = (name: string, after: string): string | null => {
    const target = path.join(folder, name);
    const windows = existsSync(target) && readFileSync(target, "utf8").includes("\r\n");
    const saved = writeWorkspaceFile(`${project}/${name}`, windows ? after.replace(/\n/g, "\r\n") : after);
    if (!saved.ok) return saved.reason;
    known.set(name, after);
    if (!written.includes(`${project}/${name}`)) written.push(`${project}/${name}`);
    return null;
  };
  const local = (sent: string): string => sent.replace(/^(?:\.\/)+/, "").replace(new RegExp(`^${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "i"), "");
  let wrong = problem;
  let answered = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const others = every.map((file) => file.path).filter((name) => !files.some((file) => file.path === name));
    const rawPrompt = whole ? ask(project, goal, files, wrong) : askForEdits(project, goal, files, others, wrong);
    const reply = await generate(config, { question: goal, context: [], rawPrompt, temperature: 0.2 }, undefined, cancel);
    if (cancel?.aborted) return { ok: false, files: written, result: "Stopped before it finished." };
    if (!reply.ok) break;
    const refused: string[] = [];
    for (const sent of whole ? [] : editsInReply(reply.text)) {
      answered = true;
      const name = local(sent.path);
      // Only in what was shown: an edit to a file it has not seen is a guess.
      const before = files.some((file) => file.path === name) ? known.get(name) : undefined;
      if (before === undefined) continue;
      const made = applyEdit(before, sent);
      if ("why" in made) {
        refused.push(`- ${name}: ${made.why}.`);
        continue;
      }
      if (made.text === before) continue;
      const failed = save(name, made.text);
      if (failed) return { ok: false, files: written, result: failed };
    }
    const sentFiles = whole ? filesInReply(reply.text) : [];
    answered ||= sentFiles.length > 0;
    for (const sent of sentFiles) {
      const name = local(sent.path);
      // Inside the project, not hidden, and either a file that was shown or a new one.
      if (name.startsWith("/") || /^[a-z]:/i.test(name) || name.split("/").some((part) => part === ".." || part.startsWith("."))) continue;
      const before = known.get(name);
      if (before === undefined && (!shown.test(name) || kept.test(name) || checks.test(name) || existsSync(path.join(folder, name)))) continue;
      const after = `${sent.text.replace(/\s+$/, "")}\n`;
      if (before !== undefined && after.trim() === before.trim()) continue;
      const short = before === undefined ? null : onlyPartOf(before, after);
      if (short) {
        refused.push(`- ${name}: ${short}. Write the whole file.`);
        continue;
      }
      const failed = save(name, after);
      if (failed) return { ok: false, files: written, result: failed };
    }
    if (refused.length === 0) break;
    files.splice(0, files.length, ...files.map((file) => ({ path: file.path, text: known.get(file.path) ?? file.text })));
    wrong = [wrong, ...refused].filter(Boolean).join("\n");
  }
  if (written.length > 0) return { ok: true, files: written, result: `Changed: ${written.join(", ")}` };
  // Asked to mend something and sending it back as it was: asking another way would get the same.
  return problem && answered ? { ok: false, files: written, result: "It sent the files back unchanged." } : null;
}
