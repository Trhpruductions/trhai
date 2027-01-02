// What a change broke in a project's pages and scripts, found without running any of it.
//
// Seen on 2026-12-31: asked to turn a calculator into a tip calculator, the model replaced the boxes
// on the page and left the script reading the old ones. The project had no tests, so the task said
// "All steps are done" about a button that did nothing.
//
// Only what is new counts: the caller compares before and after, so something this reads wrongly in a
// project that already works is never reported.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { childEnvironment } from "./childEnv.js";
import { indexProject, type IndexedFile } from "./projectIndex.js";

export type PageProblem = { key: string; text: string };

const maxFiles = 200;
const script = /\.(?:js|mjs|cjs)$/i;
const check = /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[a-z]+$|(?:^|\/)smoke\.[cm]?js$/i;

/** Where node says the file stops being a program, or null when it reads. */
function parseError(file: string): string | null {
  const run = spawnSync(process.execPath, ["--check", file], { env: childEnvironment(), encoding: "utf8", timeout: 15_000, windowsHide: true });
  if (run.status === 0 || run.status === null) return null;
  const said = run.stderr ?? "";
  const line = /:(\d+)\r?\n/.exec(said)?.[1];
  const what = /^\w*Error: .+$/m.exec(said)?.[0] ?? "it does not parse";
  return `${line ? `line ${line}: ` : ""}${what}`;
}

function inlineError(code: string, module: boolean, folder: string): string | null {
  const file = path.join(folder, module ? "inline.mjs" : "inline.cjs");
  writeFileSync(file, code, "utf8");
  return parseError(file);
}

type Script = { from: string; code: string };

/** A class as a script asks for it: in a string, alone or after a dot. "location.search" is neither. */
const asSelector = (name: string): RegExp =>
  new RegExp(`["'\`](?:[^"'\`\\n]*\\.)?${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(?![\\w-])[^"'\`\\n]*["'\`]`);

/** The scripts a page runs: the ones written in it, and the project's own files it loads. */
function scriptsOf(page: IndexedFile, files: Map<string, IndexedFile>): { inline: { code: string; module: boolean }[]; all: Script[] } {
  const inline: { code: string; module: boolean }[] = [];
  const all: Script[] = [];
  for (const found of page.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attributes = found[1];
    const source = /\bsrc\s*=\s*["']([^"'?#]+)/i.exec(attributes)?.[1];
    if (source) {
      const from = path.posix.join(path.posix.dirname(page.relative), source.replace(/^\//, ""));
      const loaded = files.get(from) ?? files.get(source.replace(/^\//, ""));
      if (loaded) all.push({ from: loaded.relative, code: loaded.text });
      continue;
    }
    const type = /\btype\s*=\s*["']([^"']*)/i.exec(attributes)?.[1]?.toLowerCase() ?? "";
    if (type && !/^(?:module|text\/javascript|application\/javascript)$/.test(type)) continue;
    inline.push({ code: found[2], module: type === "module" });
    all.push({ from: page.relative, code: found[2] });
  }
  return { inline, all };
}

/** Everything wrong that can be seen by reading: scripts that do not parse, and pages and scripts that disagree. */
export function pageProblems(folder: string): PageProblem[] {
  const found = indexProject(folder).filter((file) => !check.test(file.relative));
  if (found.length === 0 || found.length > maxFiles) return [];
  const files = new Map(found.map((file) => [file.relative, file]));
  const problems: PageProblem[] = [];
  const add = (key: string, text: string) => { if (!problems.some((problem) => problem.key === key)) problems.push({ key, text }); };

  for (const file of found) {
    if (script.test(file.relative)) {
      const error = parseError(path.join(folder, file.relative));
      if (error) add(`parse:${file.relative}`, `${file.relative} no longer runs: ${error}`);
    } else if (/\.json$/i.test(file.relative) && file.text) {
      try {
        JSON.parse(file.text.replace(/^\uFEFF/, ""));
      } catch (error) {
        add(`parse:${file.relative}`, `${file.relative} is not valid JSON: ${error instanceof Error ? error.message : "it does not parse"}`);
      }
    }
  }

  const servers = found.filter((file) => script.test(file.relative) && /\bcreateServer\s*\(|\bexpress\s*\(/.test(file.text));
  const pages = found.filter((file) => /\.html?$/i.test(file.relative));
  if (pages.length === 0) return problems;

  const scratch = mkdtempSync(path.join(os.tmpdir(), "trhai-page-"));
  try {
    for (const page of pages) {
      const { inline, all } = scriptsOf(page, files);
      for (const { code, module } of inline) {
        const error = inlineError(code, module, scratch);
        if (error) add(`parse:${page.relative}`, `The script in ${page.relative} no longer runs: ${error}`);
      }
      const code = all.map((one) => one.code).join("\n");
      const everything = `${page.text}\n${code}`;
      const ids = new Set([
        ...[...everything.matchAll(/\bid\s*=\s*\\?["']([^"'<>\\]+)\\?["']/g)].map((match) => match[1]),
        ...[...code.matchAll(/setAttribute\(\s*["']id["']\s*,\s*["']([^"']+)["']/g)].map((match) => match[1])
      ]);
      // "#todos tbody tr" looks for the id as much as "#todos" does. A list of choices is left alone.
      for (const match of code.matchAll(/getElementById\(\s*["']([^"'$]+)["']\s*\)|querySelector(?:All)?\(\s*["'`]#([\w-]+)(?=["'`]|[\s.:>[][^"'`,]*["'`])/g)) {
        const id = match[1] ?? match[2];
        if (!ids.has(id)) add(`missing:${page.relative}#${id}`, `The script of ${page.relative} looks for id "${id}", but nothing on the page has that id.`);
      }
      // A box nobody reads. One inside a form is sent with the form, so only those outside are looked at.
      // Seen on 2026-12-31: asked for a search that filters a list, the model added the box and no script.
      const forms = [...page.text.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((form) => [form.index, form.index + form[0].length]);
      for (const match of all.length > 0 ? page.text.matchAll(/<(input|select|textarea|button)\b([^>]*)>/gi) : []) {
        const [, tag, attributes] = match;
        if (forms.some(([from, to]) => match.index > from && match.index < to)) continue;
        if (/\bon\w+\s*=/i.test(attributes) || /\btype\s*=\s*["']?(?:hidden|submit|reset)/i.test(attributes)) continue;
        const attribute = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(attributes)?.[1];
        const classes = attribute("class")?.split(/\s+/).filter(Boolean) ?? [];
        const marked = [attribute("id"), attribute("name")].filter((name): name is string => Boolean(name));
        const names = [...marked, ...classes];
        const read = names.length > 0
          ? marked.some((name) => code.includes(name)) || classes.some((name) => asSelector(name).test(code))
          : new RegExp(`querySelector(?:All)?\\([^)]*\\b${tag}\\b|getElementsByTagName`, "i").test(code);
        if (read) continue;
        const known = attribute("id") ? `with id "${attribute("id")}"` : names.length > 0 ? `marked "${names[0]}"` : "with no name";
        add(`unused:${page.relative}#${tag.toLowerCase()}:${names[0] ?? "unnamed"}`, `${page.relative} has a ${tag.toLowerCase()} ${known} that no script uses, so it does nothing. Write the script that makes it work.`);
      }
      for (const match of code.matchAll(/\bfetch\(\s*["'`](\/[^"'`?#$]*)/g)) {
        const address = match[1];
        if (address !== "/" && servers.length > 0 && !servers.some((server) => server.text.includes(address.replace(/\/$/, "")))) {
          add(`route:${address}`, `${page.relative} calls "${address}", but the server has no such address.`);
        }
      }
    }
  } finally {
    try {
      rmSync(scratch, { recursive: true, force: true });
    } catch {
      // A scratch folder Windows is still holding is cleared by it later.
    }
  }
  return problems;
}
