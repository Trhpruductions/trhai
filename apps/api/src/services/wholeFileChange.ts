// A change to a small project, asked for the way a small model can do it.
//
// Seen on 2026-12-31: the app's own model holds 8,192 tokens, and about 6,900 went on instructions
// and tool descriptions before it wrote a word. With room for a few lines it patched one half of a
// page and left the other. Here it is given the request and the files and nothing else, and writes
// each file it changes out whole; the app writes them.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { estimateTokens } from "./contextBudget.js";
import { contextWindow, generate, type LocalModelConfig } from "./localModel.js";
import { loadEngineModel } from "./modelEngine.js";
import { indexProject } from "./projectIndex.js";
import { unrealProject } from "./unrealProject.js";
import { workspaceRoot, writeWorkspaceFile } from "./workspace.js";

const shown = /\.(?:js|mjs|cjs|jsx|ts|tsx|html?|css|py|json)$/i;
const checks = /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[a-z]+$|(?:^|\/)smoke\.[cm]?js$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;
const kept = /(?:^|\/)(?:aethqorin-project|package-lock)\.json$/i;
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

/** The files of a project that a change is made in, or null when they are not the kind or size this suits. */
function filesToShow(project: string, goal: string, room: number): ProjectFile[] | null {
  const folder = path.join(workspaceRoot(), project);
  if (unrealProject(folder) || /\bread ?me\b|\.md\b/i.test(goal)) return null;
  const testsAsked = /\b(?:tests?|specs?)\b/i.test(goal);
  const files = indexProject(folder)
    .filter((file) => shown.test(file.relative) && !kept.test(file.relative) && (testsAsked || !checks.test(file.relative)))
    .map((file) => ({ path: file.relative, text: readFileSync(path.join(folder, file.relative), "utf8").replace(/\r/g, "") }));
  if (files.length === 0) return null;
  const tokens = files.reduce((sum, file) => sum + estimateTokens(file.text) + 20, 0);
  return tokens <= Math.min(room, mostFileTokens) ? files : null;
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
  // The files are read once and written back once, with room left for them to grow.
  const room = Math.floor(((loaded.windowTokens ?? contextWindow(config)) - 1_200) / 2.3);
  const files = filesToShow(project, goal, room);
  if (!files) return null;

  const folder = path.join(workspaceRoot(), project);
  const known = new Map(files.map((file) => [file.path, file.text]));
  const written: string[] = [];
  let wrong = problem;
  let answered = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reply = await generate(config, { question: goal, context: [], rawPrompt: ask(project, goal, files, wrong), temperature: 0.2 }, undefined, cancel);
    if (cancel?.aborted) return { ok: false, files: written, result: "Stopped before it finished." };
    if (!reply.ok) break;
    const refused: string[] = [];
    const sentFiles = filesInReply(reply.text);
    answered ||= sentFiles.length > 0;
    for (const sent of sentFiles) {
      const name = sent.path.replace(/^(?:\.\/)+/, "").replace(new RegExp(`^${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "i"), "");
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
      const target = path.join(folder, name);
      const windows = existsSync(target) && readFileSync(target, "utf8").includes("\r\n");
      const saved = writeWorkspaceFile(`${project}/${name}`, windows ? after.replace(/\n/g, "\r\n") : after);
      if (!saved.ok) return { ok: false, files: written, result: saved.reason };
      known.set(name, after);
      const shownAs = `${project}/${name}`;
      if (!written.includes(shownAs)) written.push(shownAs);
    }
    if (refused.length === 0) break;
    files.splice(0, files.length, ...[...known].map(([name, text]) => ({ path: name, text })));
    wrong = [wrong, ...refused].filter(Boolean).join("\n");
  }
  if (written.length > 0) return { ok: true, files: written, result: `Changed: ${written.join(", ")}` };
  // Asked to mend something and sending it back as it was: asking another way would get the same.
  return problem && answered ? { ok: false, files: written, result: "It sent the files back unchanged." } : null;
}
