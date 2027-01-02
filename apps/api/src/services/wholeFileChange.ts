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
import { ownPlumbing } from "./sitePage.js";
import { unrealProject } from "./unrealProject.js";
import { workspaceRoot, writeWorkspaceFile } from "./workspace.js";

const shown = /\.(?:js|mjs|cjs|jsx|ts|tsx|html?|css|py|json)$/i;
const checks = /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[a-z]+$|(?:^|\/)smoke\.[cm]?js$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;
/** The record, the lock file, and what the project itself has saved: none is code to be rewritten. */
const kept = /(?:^|\/)(?:aethqorin-project|package-lock)\.json$|(?:^|\/)data\//i;
/** An Unreal game's own C++: changed by naming lines, never written back whole. */
const cppCode = /^Source\/.+\.(?:h|cpp)$/i;
/** The most of one big C++ file that is shown, and what is kept free for the rest of the request and the answer. */
const mostShownOfOne = 2_600;
const keptForReply = 5_500;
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

export type Edit = { path: string; where: "before" | "after" | "instead of"; line: string; code: string; /** Asked to be public: a new declaration goes where others can call it. */ open?: boolean; /** The header of a .cpp's class, for the names it holds. */ members?: string };

/** The lines of a file, without their indentation, that are in it once: the places that can be named. */
export function linesThereOnce(text: string): string[] {
  const seen = new Map<string, number>();
  for (const line of text.split("\n").map((one) => one.trim()).filter(Boolean)) seen.set(line, (seen.get(line) ?? 0) + 1);
  return [...seen].filter(([line, times]) => times === 1 && line.length <= 200).map(([line]) => line);
}

const returning = /^\s*(?:virtual\s+|static\s+)?(?:const\s+)?(?!return\b|delete\b)[\w:<>,*&]+(?:\s+|\s*[*&]\s*)(\w+)\s*\([^;{}]*\)[^;{}=]*;\s*$/;

/**
 * Functions a header's change declares that no .cpp gives a body. Compiling changed files one at a
 * time, which is all there is memory for at times, cannot see that the game would not link.
 */
export function withoutBody(before: string, after: string, sources: string[]): string[] {
  const old = new Set(before.split("\n").map((line) => line.trim()));
  const lines = after.split("\n");
  return lines.flatMap((line, at) => {
    const name = old.has(line.trim()) ? undefined : returning.exec(line)?.[1];
    if (!name || /Blueprint(?:Implementable|Native)Event/.test(lines[at - 1] ?? "")) return [];
    return sources.some((source) => new RegExp(`::\\s*${name}(?:_Implementation)?\\s*\\(`).test(source)) ? [] : [name];
  });
}

/**
 * The shape the engine holds the reply to. Asked for edits in words, on 2026-12-31 the app's own model
 * wrote the page out again from its top; asked for one line, it named one that was there three times.
 * So the only lines it can name are those that are there once.
 */
export function editShape(files: Array<ProjectFile & { full?: string }>): object {
  // Where only part of a file is shown, a line must be one of that part and there once in all of it.
  const places_ = (file: ProjectFile & { full?: string }): string[] => {
    if (file.full === undefined) return linesThereOnce(file.text);
    const there = new Set(file.text.split("\n").map((line) => line.trim()));
    return linesThereOnce(file.full).filter((line) => there.has(line));
  };
  const change = (file: ProjectFile & { full?: string }) => ({
    type: "object", additionalProperties: false, required: ["what", "file", "where", "line", "code"],
    properties: {
      // Written first: said in words where it belongs, the model picks a better line.
      what: { type: "string", maxLength: 160 },
      file: { type: "string", enum: [file.path] },
      where: { type: "string", enum: ["before", "after", "instead of"] },
      line: { type: "string", enum: places_(file) },
      code: { type: "string", maxLength: 2_500 }
    }
  });
  const places = files.filter((file) => places_(file).length > 0);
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

/** How deep in braces the line at `at` begins, so far as can be told without reading C++ properly. */
const depthAt = (lines: string[], at: number): number => lines.slice(0, at).reduce((depth, line) => {
  const bare = line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*$/g, "");
  return depth + (bare.match(/\{/g)?.length ?? 0) - (bare.match(/\}/g)?.length ?? 0);
}, 0);

const unrealMarker = /^\s*U(?:FUNCTION|PROPERTY|CLASS|STRUCT|ENUM)\s*\(.*\)\s*$/;
const declaration = /^\s*(?!return\b)[\w<>:*&,\s]+\b\w+\s*\([^;{}]*\)\s*(?:const\s*)?(?:override\s*)?;\s*$/;
const definition = /^[\w<>:*&,\s]+\b\w+::~?\w+\s*\(/m;

/**
 * Where new C++ lines can go without parting things that belong together. On 2027-01-01 the app's own
 * model put a function between another's name and its body, a declaration between UFUNCTION() and what
 * it marks, a line the header already had, and a block with no name above it. None of it compiled.
 */
function cppInsert(lines: string[], at: number, code: string[], header: boolean, open = false): { at: number; code: string[] } | { why: string } {
  let start = at;
  while (start > 0 && unrealMarker.test(lines[start - 1])) start -= 1;
  const again = writtenAgain(lines, code);
  if (again) return { why: secondCopy(again) };
  if (header) {
    const there = new Set(lines.map((line) => line.trim()));
    const fresh = code.filter((line) => !(declaration.test(line) && there.has(line.trim())));
    if (!fresh.some((line) => line.trim() && !unrealMarker.test(line))) return { why: declaredAlready };
    const place = open && fresh.some((line) => declaration.test(line)) ? publicPlace(lines, start) : start;
    return { at: place, code: indented(lines, place, fresh) };
  }
  let next = start;
  while (next < lines.length && !lines[next].trim()) next += 1;
  if (lines[next]?.trim() === "{") {
    while (start > 0 && lines[start - 1].trim() && !/[;{}]\s*$/.test(lines[start - 1])) start -= 1;
  }
  const text = code.join("\n");
  if (definition.test(text) && text.includes("{")) {
    // A function does not go inside another one: after the one this place is in.
    while (start < lines.length && depthAt(lines, start) > 0) start += 1;
  }
  if (firstOf(code).startsWith("{") && depthAt(lines, start) === 0) return { why: "it was a block of code with no function name above it" };
  return { at: start, code };
}

const access = /^\s*(public|protected|private)\s*:/;

/** Asked for something public, the app's model declared it at the end of the class, under private, on 2027-01-01. */
function publicPlace(lines: string[], at: number): number {
  const over = lines.slice(0, at).map((line) => access.exec(line)?.[1]).filter(Boolean);
  if (over.length === 0 || over[over.length - 1] === "public") return at;
  let open = at - 1;
  while (open >= 0 && access.exec(lines[open])?.[1] !== "public") open -= 1;
  if (open < 0) return at;
  let end = open + 1;
  while (end < at && !access.test(lines[end])) end += 1;
  while (!lines[end - 1].trim()) end -= 1;
  return end;
}

/** A function's line up to its body or its semicolon: enough to know it again. */
const head = (line: string): string => line.split(/[{;]/)[0].replace(/\s+/g, " ").trim();
const writtenFunction = /^\s*(?!return\b|else\b|if\b)[\w<>:*&,]+[\s*&]+(?:\w+::)?~?\w+\s*\([^;]*\)\s*(?:const\s*)?(?:override\s*)?(?:\{.*)?$/;

/**
 * The name of a function the new lines write again. Asked on 2027-01-01 to change what one did, the
 * app's model wrote a second copy of it into the header, and neither repair took it out again.
 */
function writtenAgain(lines: string[], code: string[]): string | null {
  const there = new Set(lines.filter((line) => /\(/.test(line)).map(head));
  const again = code.find((line) => writtenFunction.test(line) && there.has(head(line)));
  return again ? /(\w+)\s*\(/.exec(again)![1] : null;
}

const secondCopy = (name: string): string =>
  `${name} is already there, so do not write it again: to change what it does, replace the old line inside its body in the .cpp file, "instead of" it`;

/** A line sent with no indentation takes that of the member above it. */
function indented(lines: string[], at: number, code: string[]): string[] {
  if (code.some((line) => /^\s/.test(line))) return code;
  let above = at - 1;
  while (above >= 0 && (!lines[above].trim() || access.test(lines[above]))) above -= 1;
  const indent = /^\s+/.exec(lines[above] ?? "")?.[0] ?? "";
  return code.map((line) => (line ? indent + line : line));
}

/** Whether a function's name is on this line, with its body to follow. */
const opensFunction = (line: string): boolean => writtenFunction.test(line) || /^\s*\w+::~?\w+\s*\([^;]*$|^\s*\w+::~?\w+\s*\([^;]*\)\s*(?::.*)?$/.test(line);

/** How many lines the function beginning at `at` takes, to its closing brace; null when none begins there. */
function functionSpan(lines: string[], at: number): number | null {
  if (!opensFunction(lines[at] ?? "")) return null;
  let open = at;
  while (open < at + 5 && open < lines.length && !lines[open].includes("{")) {
    if (/;\s*$/.test(lines[open])) return null;
    open += 1;
  }
  if (!lines[open]?.includes("{") || open >= at + 5) return null;
  const base = depthAt(lines, at);
  let end = open + 1;
  while (end < lines.length && depthAt(lines, end) > base) end += 1;
  return end - at;
}

/**
 * What a whole function sent "instead of" a line takes the place of: the function that line begins,
 * or the one of the same name that it is inside. Put in place of one line of a body, it would be a
 * function inside a function, and half of the old one would be left behind.
 */
function replaced(lines: string[], at: number, code: string[]): { at: number; count: number } | { why: string } | null {
  const first = code.find((line) => line.trim() && !unrealMarker.test(line)) ?? "";
  if (!opensFunction(first) || !code.join("\n").includes("{")) return null;
  const count = functionSpan(lines, at);
  if (count !== null) return { at, count };
  const same = head(first);
  for (let from = at - 1; from >= 0; from -= 1) {
    const span = head(lines[from]) === same ? functionSpan(lines, from) : null;
    if (span !== null && from + span > at) return { at: from, count: span };
  }
  return depthAt(lines, at) > 0 && definition.test(code.join("\n")) ? { why: "a function cannot be written inside another one" } : null;
}

/** A replacement sent with no indentation takes that of the line it replaces; Python stops without it. */
function asIndented(old: string, code: string[]): string[] {
  const indent = /^[ \t]*/.exec(old)![0];
  if (!indent || /^[ \t]/.test(code.find((line) => line.trim()) ?? "")) return code;
  return code.map((line) => (line.trim() ? indent + line : line));
}

/**
 * A header's declaration given a body, for a function the .cpp already writes: only the declaration
 * is changed. Asked on 2027-01-01 to change what a function did, the app's model changed the .cpp and
 * wrote a second body into the header as well, which does not compile.
 */
export function declarationOnly(edit: Edit, sources: string[]): { edit: Edit; name: string } | null {
  if (!/\.h$/i.test(edit.path) || edit.where !== "instead of" || !declaration.test(edit.line) || !edit.code.includes("{")) return null;
  const name = /(\w+)\s*\(/.exec(edit.line)?.[1];
  if (!name || !new RegExp(`\\b${name}\\s*\\(`).test(edit.code)) return null;
  if (!sources.some((source) => new RegExp(`::\\s*${name}\\s*\\(`).test(source))) return null;
  return { edit: { ...edit, code: `${edit.code.slice(0, edit.code.indexOf("{")).replace(/\s+$/, "")};` }, name };
}

const firstOf = (code: string[]): string => (code.find((line) => line.trim())?.trim() ?? "");
const indentOf = (line: string): string => /^[ \t]*/.exec(line ?? "")![0];
/** A line that does something: not valid outside a function. Macros in capitals are left alone. */
const statement = /^(?:(?:if|for|while|switch|return)\b|(?![A-Z0-9_]+\s*\()[\w.]+(?:->[\w.]+)*\s*(?:[-+*\/]?=(?!=)|\(.*\)\s*;))/;

/**
 * "override" that the change brought with it. It is not allowed on a definition outside its class,
 * and on a declaration that never had it there is nothing to override: either stops the build.
 */
function withoutNewOverride(header: boolean, old: string | null, code: string[]): string[] {
  if (header && (old === null || /\boverride\b/.test(old))) return code;
  return code.map((line) => (header || line.includes("::") ? line.replace(/\)(\s*const)?\s+override\b/, ")$1") : line));
}

/**
 * A new body sent "instead of" a function's name line keeps the name and takes the place of the old
 * body. Anything else that is not a function would leave the old body with no name above it.
 */
function newBody(lines: string[], at: number, code: string[]): { at: number; count: number; code: string[] } | { why: string } | null {
  const span = functionSpan(lines, at);
  if (span === null || lines[at].includes("{")) return null;
  const first = firstOf(code.filter((line) => !unrealMarker.test(line)));
  if (opensFunction(first)) return null;
  let open = at;
  while (!lines[open].includes("{")) open += 1;
  if (!first.startsWith("{")) {
    // Told which line does the work, the model can name that one on its next try.
    const once = new Set(linesThereOnce(lines.join("\n")));
    const inner = lines.slice(open + 1, at + span - 1).map((line) => line.trim()).find((line) => once.has(line) && !line.startsWith("//"));
    return { why: `that line is the function's name, so send the whole function in its place, or change a line inside its body${inner ? `, such as: ${inner}` : ""}` };
  }
  return { at: open, count: at + span - open, code: asIndented(lines[open], code) };
}

/**
 * A whole body sent "after" a function's name line, which the app's model did both times it was asked
 * on 2027-01-02 to add a log line. What it means is the new body, and it is taken as that only when
 * every line the old body had is still in it, so nothing can be lost.
 */
function bodyKeeping(lines: string[], at: number, code: string[]): { at: number; count: number; code: string[] } | null {
  if (!firstOf(code).startsWith("{") || firstOf([...code].reverse()) !== "}" || depthAt(code, code.length) !== 0) return null;
  const span = functionSpan(lines, at);
  if (span === null || lines[at].includes("{")) return null;
  let open = at;
  while (!lines[open].includes("{")) open += 1;
  const sent = new Set(code.map((line) => line.trim()));
  const old = lines.slice(open + 1, at + span - 1).map((line) => line.trim()).filter(Boolean);
  // A body with nothing in it gives no sign the block was meant for it, and one that adds nothing
  // is no change, so both are still refused.
  const adds = [...sent].some((line) => line && line !== "{" && line !== "}" && !old.includes(line));
  return old.length > 0 && adds && old.every((line) => sent.has(line)) ? { at: open, count: at + span - open, code: asIndented(lines[open], code) } : null;
}

/**
 * Where statements added "after" a line that opens a block belong: first inside it. Put above the
 * function, as new functions are, they would be outside any function.
 */
function inside(lines: string[], after: number, code: string[]): { at: number; code: string[] } | null {
  if (!statement.test(firstOf(code)) || definition.test(code.join("\n"))) return null;
  let open = after;
  while (open < lines.length && !lines[open].trim()) open += 1;
  if (lines[open]?.trim() !== "{") return null;
  const next = lines[open + 1] ?? "";
  const indent = next.trim() && next.trim() !== "}" ? indentOf(next) : `${indentOf(lines[open])}\t`;
  return { at: open + 1, code: indentOf(code[0]) ? code : code.map((line) => (line.trim() ? indent + line : line)) };
}

const declaredAlready = "the header already declares it";
const alreadyWritten = "that function is already written exactly that way";

/** Whether the block sent to go after a function's name is the body it has, spacing aside. */
function sameBody(lines: string[], at: number, code: string[]): boolean {
  if (!firstOf(code).startsWith("{") || lines[at].includes("{")) return false;
  const span = functionSpan(lines, at);
  if (span === null) return false;
  let open = at;
  while (!lines[open].includes("{")) open += 1;
  return lines.slice(open, at + span).join("").replace(/\s+/g, "") === code.join("").replace(/\s+/g, "");
}

/** A condition with nothing under it of its own: added, it takes whatever line comes next. */
const loneCondition = /^\s*(?:else\s+)?(?:if|for|while)\s*\(.*\)\s*$/;

/** Why these lines cannot take the place of that line of a header, or null when they can. */
function spoils(lines: string[], at: number, code: string[]): string | null {
  if (unrealMarker.test(lines[at]) && !unrealMarker.test(firstOf(code))) return `that line marks what is under it, so leave it there: ${lines[at].trim()}`;
  const others = new Set(lines.filter((_, index) => index !== at).map((line) => line.trim()));
  return code.some((line) => declaration.test(line) && others.has(line.trim())) ? declaredAlready : null;
}

const bare = (line: string): string => line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*$/g, "");
/** The names a function's line gives what is passed to it. */
const parameters = (line: string): string[] => (/\((.*)\)/.exec(bare(line))?.[1] ?? "").split(",").flatMap((part) => /(\w+)\s*(?:=[^,]*)?$/.exec(part.trim())?.[1] ?? []).filter((name) => name !== "void");

/**
 * A name the new lines use that is only another function's to use, and the function they would be in.
 * Asked on 2027-01-01 to change Damage, the app's model put "if (Amount < 1.f)" into BeginPlay and
 * into SetHealth, which have no Amount.
 */
function stray(lines: string[], at: number, code: string[], members: string): { name: string; in: string } | null {
  let from = at - 1;
  while (from >= 0 && !(depthAt(lines, from) === 0 && (functionSpan(lines, from) ?? 0) + from > at)) from -= 1;
  if (from < 0) return null;
  const inFunction = lines.slice(from, from + functionSpan(lines, from)!).join("\n");
  const own = new Set(parameters(lines[from]));
  const others = new Set(lines.filter((line, index) => opensFunction(line) && depthAt(lines, index) === 0).flatMap(parameters));
  const used = new Set(code.flatMap((line) => bare(line).match(/(?<![\w.]|->|::)[A-Za-z_]\w*/g) ?? []));
  const declared = (name: string, where: string): boolean => new RegExp(`(?!return\\b)\\b[\\w>\\]]+[\\s*&]+${name}\\s*(?:[=;:({\\[]|$)`, "m").test(where);
  const name = [...used].find((one) => others.has(one) && !own.has(one) && !declared(one, inFunction) && !declared(one, code.join("\n")) && !declared(one, members));
  return name ? { name, in: /(\w+)\s*\(/.exec(lines[from])![1] } : null;
}

const elsewhere = (found: { name: string; in: string }): { why: string } => ({ why: `${found.name} is not known in ${found.in}, where that line is: name a line in the function that has ${found.name}` });

/** Where a .cpp writes this function: its first line and how many lines it takes. */
function written(lines: string[], name: string): { at: number; count: number } | null {
  const named = new RegExp(`::\\s*${name}\\s*\\(`);
  for (let at = 0; at < lines.length; at += 1) {
    const count = named.test(lines[at]) && depthAt(lines, at) === 0 ? functionSpan(lines, at) : null;
    if (count !== null) return { at, count };
  }
  return null;
}

const functionText = (text: string, name: string): string => {
  const lines = text.split("\n");
  const found = written(lines, name);
  return found ? lines.slice(found.at, found.at + found.count).join("\n") : "";
};

/** The .cpp with this function given the body that was sent for it, its name line left as it is. */
function withBody(text: string, name: string, code: string): string | null {
  const lines = text.split("\n");
  const found = written(lines, name);
  const body = code.slice(code.indexOf("{") + 1, code.lastIndexOf("}")).replace(/\r/g, "").replace(/^\s*\n|\n\s*$/g, "").split("\n");
  if (!found || !body.some((line) => line.trim())) return null;
  let open = found.at;
  while (!lines[open].includes("{")) open += 1;
  if (lines[open].trim() !== "{") return null;
  const indent = Math.min(...body.filter((line) => line.trim()).map((line) => indentOf(line).length));
  const unit = indentOf(lines.slice(open + 1, found.at + found.count - 1).find((line) => line.trim()) ?? "") || "\t";
  lines.splice(open + 1, found.at + found.count - open - 2, ...body.map((line) => (line.trim() ? unit + (body.length > 1 ? line.slice(indent) : line.trim()) : "")));
  return lines.join("\n");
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
  let code = (wrapped ? wrapped[1] : edit.code).replace(/\r/g, "").replace(/^\n+|\n+$/g, "").split("\n");
  const cpp = /\.(h|cpp)$/i.exec(edit.path);
  const header = cpp?.[1].toLowerCase() === "h";
  if (cpp) code = withoutNewOverride(header, edit.where === "instead of" ? lines[start] : null, code);
  if (cpp && edit.where !== "instead of" && loneCondition.test([...code].reverse().find((line) => line.trim()) ?? "")) {
    return { why: 'a condition on its own would take the line after it: replace the old condition, "instead of" it' };
  }
  if (cpp && !header && edit.where === "after" && wanted.length === 1 && sameBody(lines, at[0], code)) return { why: alreadyWritten };
  const kept = cpp && !header && edit.where === "after" && wanted.length === 1 ? bodyKeeping(lines, at[0], code) : null;
  if (kept) {
    lines.splice(kept.at, kept.count, ...kept.code);
    return { text: lines.join("\n") };
  }
  if (edit.where === "instead of") {
    const spoilt = header ? spoils(lines, start, code) : null;
    if (spoilt) return { why: spoilt };
    const body = cpp ? newBody(lines, start, code) : null;
    if (body && "why" in body) return body;
    const whole = cpp && !body ? replaced(lines, start, code) : null;
    if (whole && "why" in whole) return whole;
    const from = body ? body.at : whole ? whole.at : start;
    const astray = cpp && !header && !body && !whole ? stray(lines, from, code, edit.members ?? "") : null;
    if (astray) return elsewhere(astray);
    lines.splice(from, body ? body.count : whole ? whole.count : wanted.length, ...(body ? body.code : asIndented(lines[from], code)));
  } else {
    const within = cpp && !header && edit.where === "after" ? inside(lines, start, code) : null;
    if (within) {
      const astray = stray(lines, within.at, within.code, edit.members ?? "");
      if (astray) return elsewhere(astray);
      lines.splice(within.at, 0, ...within.code);
      return { text: lines.join("\n") };
    }
    if (cpp) {
      const placed = cppInsert(lines, start, code, header, edit.open);
      if ("why" in placed) return placed;
      ({ at: start, code } = placed);
      if (!header && statement.test(firstOf(code)) && depthAt(lines, start) === 0) return { why: "a statement has to be inside a function's body" };
      const astray = !header && statement.test(firstOf(code)) ? stray(lines, start, code, edit.members ?? "") : null;
      if (astray) return elsewhere(astray);
    }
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
  if (/\bread ?me\b|\.md\b/i.test(goal)) return null;
  const testsAsked = /\b(?:tests?|specs?)\b/i.test(goal);
  const unreal = unrealProject(folder) !== null;
  const server = path.join(folder, "server.js");
  const leftAlone = ownPlumbing(existsSync(server) && existsSync(path.join(folder, "public/index.html")) ? readFileSync(server, "utf8") : null, goal);
  const files = indexProject(folder)
    .filter((file) => !leftAlone.includes(file.relative))
    .filter((file) => unreal
      ? cppCode.test(file.relative) && (testsAsked || !/(?:^|\/)Tests\/|Tests?\.cpp$/i.test(file.relative))
      : shown.test(file.relative) && !kept.test(file.relative) && (testsAsked || !checks.test(file.relative)))
    .map((file) => ({ path: file.relative, text: readFileSync(path.join(folder, file.relative), "utf8").replace(/\r/g, "") }));
  return files.length > 0 ? files : null;
}

const size = (file: ProjectFile): number => estimateTokens(file.text) + 20;

const plain = new Set(["implement", "change", "make", "with", "that", "this", "they", "their", "next", "when", "from", "into", "each", "game", "the", "and", "add", "fix", "back"]);
const notShown = (count: number): string => `// ... ${count} lines not shown ...`;

/**
 * The parts of a big C++ file a request is about: its top, then whole functions that use the request's
 * words, then the lines around them where a function is too long. A 38,000 character file filled the
 * model's whole memory on 2027-01-01, and its answer was cut off with nothing changed.
 */
export function partsAbout(text: string, goal: string, cap: number): string {
  if (estimateTokens(text) <= cap) return text;
  const words = [...new Set((goal.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((word) => !plain.has(word)).map((word) => word.slice(0, 6)))];
  const lines = text.split("\n");
  const worth = (from: number, to: number): number => {
    const part = lines.slice(from, to + 1).join("\n").toLowerCase();
    return words.filter((word) => part.includes(word)).length;
  };
  // A function or a class ends with a brace at the start of its line.
  const blocks: Array<[number, number]> = [];
  for (let from = 0, at = 0; at < lines.length; at += 1) {
    if (/^\};?\s*$/.test(lines[at]) || at === lines.length - 1) {
      blocks.push([from, at]);
      from = at + 1;
    }
  }
  const wanted: Array<[number, number]> = [];
  for (const [from, to] of blocks) {
    if (estimateTokens(lines.slice(from, to + 1).join("\n")) <= cap / 2) wanted.push([from, to]);
    else for (let at = from; at <= to; at += 1) if (worth(at, at) > 0) wanted.push([Math.max(from, at - 4), Math.min(to, at + 8)]);
  }
  const keep = new Set<number>();
  let used = 0;
  const take = ([from, to]: [number, number]): void => {
    const added = Array.from({ length: to - from + 1 }, (_, offset) => from + offset).filter((at) => !keep.has(at));
    const cost = estimateTokens(added.map((at) => lines[at]).join("\n"));
    if (used + cost > cap) return;
    used += cost;
    added.forEach((at) => keep.add(at));
  };
  take([0, Math.min(lines.length - 1, 14)]);
  wanted.map((part) => ({ part, score: worth(part[0], part[1]) })).filter((one) => one.score > 0)
    .sort((a, b) => b.score - a.score || a.part[0] - b.part[0]).forEach((one) => take(one.part));
  const out: string[] = [];
  let skipped = 0;
  lines.forEach((line, at) => {
    if (!keep.has(at)) { skipped += 1; return; }
    if (skipped > 0) out.push(notShown(skipped));
    skipped = 0;
    out.push(line);
  });
  if (skipped > 0) out.push(notShown(skipped));
  return out.join("\n");
}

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
  // A class is its header and its .cpp. Shown one without the other, a function gets a name and no body.
  const stem = (file: ProjectFile): string => path.posix.parse(file.path).name;
  const partner = cppCode.test(ordered[0].path) ? ordered.find((file, at) => at > 0 && stem(file) === stem(ordered[0])) : undefined;
  if (partner) ordered.splice(1, 0, ...ordered.splice(ordered.indexOf(partner), 1));
  const cost = (file: ProjectFile): number => size({ path: file.path, text: forEditing(file, goal) });
  if (cost(ordered[0]) > room) return null;
  let used = 0;
  return ordered.filter((file) => {
    if (used + cost(file) > room) return false;
    used += cost(file);
    return true;
  });
}

/** A request about how things look needs the styles; any other change does not, and they are long. */
const looks = /\b(?:colou?rs?|styles?|styling|fonts?|dark|light|theme|layout|look|css|bigger|smaller|cent(?:er|re)|align|spacing|margin|wider|narrower)\b/i;

const forEditing = (file: ProjectFile, goal: string): string => {
  if (cppCode.test(file.path)) return partsAbout(file.text, goal, mostShownOfOne);
  return looks.test(goal) || !/\.html?$/i.test(file.path) ? file.text : file.text.replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, "$1 /* styles not shown */ $2");
};

/** The lines the model may name are those of what it was shown. */
const shownTo = (files: ProjectFile[], goal: string): Array<ProjectFile & { full?: string }> => files.map((file) => ({
  path: file.path, text: forEditing(file, goal), ...(cppCode.test(file.path) ? { full: file.text } : {})
}));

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
    "Make every change the request needs.",
    ...(files.some((file) => cppCode.test(file.path)) ? [
      "This is Unreal Engine C++. A function or variable you add is declared in the .h file and written in the",
      ".cpp file, so it needs a change in each. Put a new declaration before a line that is under public:, and",
      "a new function after a line with the closing brace or a comment, not after another function's name.",
      "To change what a function already does, replace the old line inside its body; never write it a second time.",
      "Include what you use. Use only names that you can see here, and never copy a \"lines not shown\" comment."
    ] : [
      "A new box or button goes right before the part of the page it works",
      "on, never beside <script>. It also needs a second change that adds the script that makes it work, before",
      "the line </script>. A script finds things only by names that are really in the page."
    ])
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
  const unreal = unrealProject(path.join(workspaceRoot(), project)) !== null;
  const whole = !unreal && every.reduce((sum, file) => sum + size(file), 0) <= Math.min(Math.floor((window - 1_200) / 2.3), mostFileTokens);
  const files = whole ? every : filesToEdit(project, goal, every, Math.min(window - (unreal ? keptForReply : 3_000), mostFileTokens * 2));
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
  /** Everything the model sent was in the project already. */
  let nothingNew = false;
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
    const heldBack: Array<{ header: string; name: string; code: string }> = [];
    const there: string[] = [];
    for (const sent of whole ? [] : editsInReply(reply.text)) {
      answered = true;
      const name = local(sent.path);
      // Only in what was shown: a change to a file it has not seen is a guess.
      const before = drafts.get(name) ?? (files.some((file) => file.path === name) ? known.get(name) : undefined);
      if (before === undefined) continue;
      const stem = path.posix.parse(name).name;
      const bodied = unreal ? declarationOnly({ ...sent, path: name }, every.filter((file) => path.posix.parse(file.path).name === stem && /\.cpp$/i.test(file.path)).map((file) => known.get(file.path) ?? file.text)) : null;
      if (bodied) heldBack.push({ header: name, name: bodied.name, code: sent.code });
      const members = every.find((file) => path.posix.parse(file.path).name === stem && /\.h$/i.test(file.path));
      const made = applyEdit(before, { ...(bodied?.edit ?? sent), open: /\bpublic\b/i.test(goal), members: members ? known.get(members.path) ?? members.text : "" });
      if ("why" in made) (made.why === declaredAlready || made.why === alreadyWritten ? there : refused).push(`- ${name}: ${made.why}.`);
      else drafts.set(name, made.text);
    }
    // A body written only into the header is the one the .cpp was to have: it is put there.
    for (const held of heldBack) {
      const stem = path.posix.parse(held.header).name;
      const home = files.find((file) => /\.cpp$/i.test(file.path) && path.posix.parse(file.path).name === stem && functionText(known.get(file.path) ?? "", held.name));
      const now = home ? drafts.get(home.path) ?? known.get(home.path)! : "";
      if (home && functionText(now, held.name) !== functionText(known.get(home.path)!, held.name)) continue;
      const moved = home ? withBody(now, held.name, held.code) : null;
      if (home && moved !== null) drafts.set(home.path, moved);
      else refused.push(`- ${held.header}: ${held.name} has its body in the .cpp file: change it there, and leave its line in the header as it is.`);
    }
    // Declaring again what is declared is nothing to ask again about, unless nothing else came of it.
    const drafted = [...drafts].some(([name, text]) => text !== known.get(name));
    nothingNew = !drafted && refused.length === 0 && there.length > 0;
    if (!drafted) refused.push(...there);
    if (unreal) {
      const sources = every.filter((file) => /\.cpp$/i.test(file.path)).map((file) => drafts.get(file.path) ?? known.get(file.path) ?? file.text);
      for (const [name, text] of drafts) {
        if (!/\.h$/i.test(name)) continue;
        for (const missing of withoutBody(known.get(name) ?? "", text, sources)) {
          refused.push(`- ${name}: ${missing} is declared and nothing gives it a body. Add the body to the .cpp file too.`);
        }
      }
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
    // A small model that cannot see a fault sends the page back as it was. Told so once, it has found it.
    if (whole && attempt === 0 && refused.length === 0 && written.length === 0 && sentFiles.length > 0) {
      wrong = [wrong, "You sent the files back unchanged, but what was asked for is not done. Follow the code it concerns line by line and change the lines that are responsible."].filter(Boolean).join("\n");
      continue;
    }
    if (refused.length === 0) break;
    console.log(`[change] not made: ${refused.join(" ")}`);
    files.splice(0, files.length, ...files.map((file) => ({ path: file.path, text: known.get(file.path) ?? file.text })));
    wrong = [wrong, ...refused].filter(Boolean).join("\n");
  }
  if (written.length > 0) {
    const left = unmade.length > 0 ? `\nPart of it was not made:\n${unmade.join("\n")}` : "";
    return { ok: true, files: written, result: `Changed: ${written.join(", ")}${left}`, ...(unmade.length > 0 ? { unmade } : {}) };
  }
  // A game's code does not fit the other way of changing it: the model's memory fills before it can answer.
  if (unreal) {
    const why = unmade.length > 0 ? `\n${unmade.join("\n")}` : "";
    if (nothingNew) {
      return { ok: false, files: written, result: "What the AI wrote is in the project already, so nothing was changed. The project may "
        + `already do this: open it and try it. If it does not, say what happens now and what should happen.${why}` };
    }
    return { ok: false, files: written, result: `It did not name a change that could be made, so the code is as it was. A smaller piece of the request may work.${why}` };
  }
  // Asked to mend something and sending it back as it was: asking another way would get the same.
  return problem && answered ? { ok: false, files: written, result: "It sent the files back unchanged." } : null;
}
