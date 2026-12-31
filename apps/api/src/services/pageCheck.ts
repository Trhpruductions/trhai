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
      for (const match of code.matchAll(/getElementById\(\s*["']([^"'$]+)["']\s*\)|querySelector(?:All)?\(\s*["']#([\w-]+)["']\s*\)/g)) {
        const id = match[1] ?? match[2];
        if (!ids.has(id)) add(`missing:${page.relative}#${id}`, `The script of ${page.relative} looks for id "${id}", but nothing on the page has that id.`);
      }
      // A box nobody reads. Not in a form, which is sent as it is.
      if (all.length > 0 && !/<form\b/i.test(page.text)) {
        for (const match of page.text.matchAll(/<(input|select|textarea|button)\b([^>]*)>/gi)) {
          const attributes = match[2];
          const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1];
          if (!id || /\bon\w+\s*=/i.test(attributes) || /\btype\s*=\s*["']?(?:hidden|submit|reset)/i.test(attributes)) continue;
          if (!code.includes(id)) add(`unused:${page.relative}#${id}`, `${page.relative} has a ${match[1].toLowerCase()} with id "${id}" that no script uses.`);
        }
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
