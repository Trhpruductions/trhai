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

export type Edit = { path: string; where: "before" | "after" | "instead of"; line: string; code: string };

/** The lines of a file, without their indentation, that are in it once: the places that can be named. */
export function linesThereOnce(text: string): string[] {
  const seen = new Map<string, number>();
  for (const line of text.split("\n").map((one) => one.trim()).filter(Boolean)) seen.set(line, (seen.get(line) ?? 0) + 1);
  return [...seen].filter(([line, times]) => times === 1 && line.length <= 200).map(([line]) => line);
}

/**
 * The shape the engine holds the reply to. Asked for edits in words, on 2026-12-31 the app's own model
 * wrote the page out again from its top; asked for one line, it named one that was there three times.
 * So the only lines it can name are those that are there once.
 */
export function editShape(files: ProjectFile[]): object {
  const change = (file: ProjectFile) => ({
    type: "object", additionalProperties: false, required: ["what", "file", "where", "line", "code"],
    properties: {
      // Written first: said in words where it belongs, the model picks a better line.
      what: { type: "string", maxLength: 160 },
      file: { type: "string", enum: [file.path] },
      where: { type: "string", enum: ["before", "after", "instead of"] },
      line: { type: "string", enum: linesThereOnce(file.text) },
      code: { type: "string", maxLength: 2_500 }
    }
  });
  const places = files.filter((file) => linesThereOnce(file.text).length > 0);
  return {
    type: "object", additionalProperties: false, required: ["changes"],
    properties: { changes: { type: "array", minItems: 1, maxItems: 6, items: { anyOf: places.map(change) } } }
  };
}

/** The changes in a reply, leaving out any that is not whole. */
export function editsInReply(reply: string): Edit[] {
  let said: unknown;
  try {
    said = JSON.parse(reply.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return [];
  }
  const changes = (said as { changes?: unknown } | null)?.changes;
  return (Array.isArray(changes) ? changes : []).flatMap((change: Partial<Record<string, unknown>> | null) => {
    const { file, where, line, code } = change ?? {};
    return typeof file === "string" && (where === "before" || where === "after" || where === "instead of") && typeof line === "string" && typeof code === "string"
      ? [{ path: file.replace(/\\/g, "/"), where, line, code }]
      : [];
  });
}

/**
 * The file with the change made, or why it cannot be. The line is looked for with its indentation
 * ignored, which small models seldom copy, and must be there once. To add beside a line, part of it
 * will do when only one line has it.
 */
export function applyEdit(text: string, edit: Edit): { text: string } | { why: string } {
  const wanted = edit.line.replace(/^\s*\n|\n\s*$/g, "").split("\n").map((line) => line.trim());
  if (!wanted.some(Boolean)) return { why: "the line to put it beside was empty" };
  const lines = text.split("\n");
  let at = lines.map((_, index) => index).filter((index) => wanted.every((line, offset) => lines[index + offset]?.trim() === line));
  if (at.length === 0 && wanted.length === 1 && edit.where !== "instead of") {
    at = lines.map((_, index) => index).filter((index) => lines[index].includes(wanted[0]));
  }
  if (at.length === 0) return { why: `this line is not in it: ${wanted[0].slice(0, 160)}` };
  if (at.length > 1) return { why: `this line is in it ${at.length} times, so use another that is there once, such as a tag with its attributes: ${wanted[0].slice(0, 100)}` };
  let start = edit.where === "after" ? at[0] + wanted.length : at[0];
  // A script put inside a script must not bring a second tag with it: the page stops running.
  const wrapped = /\.html?$/i.test(edit.path) && inScript(lines, start) ? /^\s*<script\b[^>]*>([\s\S]*?)<\/script>\s*$/i.exec(edit.code) : null;
  const code = (wrapped ? wrapped[1] : edit.code).replace(/\r/g, "").replace(/^\n+|\n+$/g, "").split("\n");
  if (edit.where === "instead of") lines.splice(start, wanted.length, ...code);
  else {
    // A page's script written beside its script tag would show on the page as words. It goes inside.
    if (/\.html?$/i.test(edit.path) && scriptCode.test(edit.code) && !inScript(lines, start)) {
      const end = lines.map((line) => line.trim().toLowerCase()).lastIndexOf("</script>");
      if (end >= 0) start = end;
      else code.splice(0, code.length, "<script>", ...code, "</script>");
    }
    lines.splice(start, 0, ...code);
  }
  return { text: lines.join("\n") };
}

const scriptCode = /^\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*(?:(?:async\s+)?function\b|const\s|let\s|var\s|document\.|window\.)/;

/** Whether a line put at this place would be inside a script tag. */
function inScript(lines: string[], at: number): boolean {
  const above = lines.slice(0, at).join("\n").toLowerCase();
  return above.lastIndexOf("<script") > above.lastIndexOf("</script>");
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

/** A request about how things look needs the styles; any other change does not, and they are long. */
const looks = /\b(?:colou?rs?|styles?|styling|fonts?|dark|light|theme|layout|look|css|bigger|smaller|cent(?:er|re)|align|spacing|margin|wider|narrower)\b/i;

const forEditing = (file: ProjectFile, goal: string): string =>
  looks.test(goal) || !/\.html?$/i.test(file.path) ? file.text : file.text.replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, "$1 /* styles not shown */ $2");

/** The lines the model may name are those of what it was shown. */
const shownTo = (files: ProjectFile[], goal: string): ProjectFile[] => files.map((file) => ({ path: file.path, text: forEditing(file, goal) }));

/** How the problem begins when a failed try has been taken out and the change is to be made again. */
export const earlierTry = "An earlier try at this was taken out again";

/** What is wrong, as it is put to the model. */
const failing = (problem?: string): string[] => !problem ? []
  : problem.startsWith(earlierTry) ? ["", problem] : ["", "This is what fails now. Fix it, and leave the tests as they are:", problem];

/**
 * The files first and the request after them: asked the other way round, the model wrote the first
 * file out again from its top.
 */
export function askForEdits(project: string, goal: string, files: ProjectFile[], others: string[], problem?: string): string {
  return [
    `You are changing the code of a project called ${project}. These are some of its files.`,
    ...files.flatMap((file) => ["", `----- ${file.path} -----`, forEditing(file, goal).replace(/\n+$/, ""), `----- end of ${file.path} -----`]),
    ...(others.length ? ["", `The project also has, not shown: ${others.join(", ")}.`] : []),
    "",
    `The request, in the owner's words: ${goal}`,
    ...failing(problem),
    "",
    "Reply with a list of changes. Each one has:",
    '- "what": what it adds or changes, and where on the page or in the file it belongs',
    '- "file": the file it is in',
    '- "line": one line copied exactly from that file, one that is there only once',
    '- "where": "before" or "after" to add beside that line, "instead of" to replace it',
    '- "code": only the new code, never the file over again',
    "Make every change the request needs. A new box or button goes right before the part of the page it works",
    "on, never beside <script>. It also needs a second change that adds the script that makes it work, before",
    "the line </script>. A script finds things only by names that are really in the page."
  ].join("\n");
}

function ask(project: string, goal: string, files: ProjectFile[], problem?: string): string {
  return [
    `You are changing the code of a small project called ${project}.`,
    "",
    `The request, in the owner's words: ${goal}`,
    ...failing(problem),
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

export type WholeChange = { ok: boolean; files: string[]; result: string; /** Parts of the change that could not be written. */ unmade?: string[] };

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
  // Written to the log, so that a change this could not make is not a mystery.
  console.log(`[change] ${project}: ${whole ? "whole files" : "edits"}, window ${window}, shown ${files?.map((file) => file.path).join(", ") || "nothing: too big"}`);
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
  const local = (sent: string): string => {
    const name = sent.replace(/^(?:\.\/)+/, "").replace(new RegExp(`^${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "i"), "");
    // "math.js" for src/math.js: the one file of that name it was shown, not a new one beside it.
    if (name.includes("/") || every.some((file) => file.path === name) || existsSync(path.join(folder, name))) return name;
    const meant = every.filter((file) => file.path.endsWith(`/${name}`));
    return meant.length === 1 ? meant[0].path : name;
  };
  let wrong = problem;
  let answered = false;
  let unmade: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const others = every.map((file) => file.path).filter((name) => !files.some((file) => file.path === name));
    const rawPrompt = whole ? ask(project, goal, files, wrong) : askForEdits(project, goal, files, others, wrong);
    const schema = whole ? undefined : editShape(shownTo(files.map((file) => ({ path: file.path, text: known.get(file.path) ?? file.text })), goal));
    const reply = await generate(config, { question: goal, context: [], rawPrompt, temperature: 0.2, schema }, undefined, cancel);
    if (cancel?.aborted) return { ok: false, files: written, result: "Stopped before it finished." };
    console.log(`[change] reply: ${JSON.stringify(reply).slice(0, 2_500)}`);
    if (!reply.ok) break;
    const refused: string[] = [];
    const drafts = new Map<string, string>();
    for (const sent of whole ? [] : editsInReply(reply.text)) {
      answered = true;
      const name = local(sent.path);
      // Only in what was shown: a change to a file it has not seen is a guess.
      const before = drafts.get(name) ?? (files.some((file) => file.path === name) ? known.get(name) : undefined);
      if (before === undefined) continue;
      const made = applyEdit(before, sent);
      if ("why" in made) refused.push(`- ${name}: ${made.why}.`);
      else drafts.set(name, made.text);
    }
    // Asked again for all of them when one could not be made: half a change written first would be
    // added a second time. The last time, what can be made is kept and the check of the pages judges it.
    for (const [name, text] of refused.length === 0 || attempt === 1 ? drafts : []) {
      if (text === known.get(name)) continue;
      const failed = save(name, text);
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
    unmade = refused;
    if (refused.length === 0) break;
    console.log(`[change] not made: ${refused.join(" ")}`);
    files.splice(0, files.length, ...files.map((file) => ({ path: file.path, text: known.get(file.path) ?? file.text })));
    wrong = [wrong, ...refused].filter(Boolean).join("\n");
  }
  if (written.length > 0) {
    const left = unmade.length > 0 ? `\nPart of it was not made:\n${unmade.join("\n")}` : "";
    return { ok: true, files: written, result: `Changed: ${written.join(", ")}${left}`, ...(unmade.length > 0 ? { unmade } : {}) };
  }
  // Asked to mend something and sending it back as it was: asking another way would get the same.
  return problem && answered ? { ok: false, files: written, result: "It sent the files back unchanged." } : null;
}
