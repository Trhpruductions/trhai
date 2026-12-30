// What is in a project: its files, the names each one defines, and which use which. It is how a
// request is matched to the files that matter for it, and how something already there is noticed.
//
// Every use walks the folder and checks each file's time and size, and reads again what has changed.
// Nothing is saved to disk, so there is no old index to believe by mistake.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export type IndexedName = { name: string; line: number };

export type IndexedFile = {
  /** From the project's folder, with forward slashes. */
  relative: string;
  absolute: string;
  size: number;
  modified: number;
  /** Empty for a file too big or not text enough to read. */
  text: string;
  names: IndexedName[];
  /** The files of this project that this one includes, imports or loads. */
  uses: string[];
};

const skippedFolders = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor", "Binaries", "Intermediate", "Saved", "DerivedDataCache", "Content", "__pycache__"]);
/** Copies, logs and lock files: never what a change is made to. */
const skippedFiles = /(?:\.backup[-.]|\.broken|\.bak$|\.orig$|\.log$|\.min\.|lock\.json$|\.lock$|\.map$|^\.env)/i;
export const sourceFile = /\.(?:js|mjs|cjs|jsx|ts|tsx|html|css|py|json|md|cs|cpp|h|hpp|c|gd|tscn|lua|java|go|rs|php|rb|vue|svelte)$/i;
const maxFiles = 600;
const maxDepth = 7;
const maxRead = 300_000;

/** Words that are C++ or JavaScript itself, not a name someone chose. */
const keywords = new Set(["if", "for", "while", "switch", "return", "catch", "sizeof", "else", "function", "constructor"]);

const patterns: { files: RegExp; find: RegExp[] }[] = [
  {
    files: /\.(?:js|mjs|cjs|jsx|ts|tsx|vue|svelte|html)$/i,
    find: [
      /\b(?:function\*?|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)\n]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g,
      /\b(?:exports|module\.exports)\.([A-Za-z_$][\w$]*)\s*=/g,
      /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=/g,
      /^\s+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)\n]*\)\s*\{/g,
      /\b(?:app|router|server)\.(?:get|post|put|patch|delete)\(\s*["'`]([^"'`\n]+)/g
    ]
  },
  { files: /\.html$/i, find: [/\bid\s*=\s*["']([\w-]+)["']/g, /<(header|footer|nav|main|aside|form|table|dialog)\b/gi] },
  {
    files: /\.(?:cpp|c|h|hpp|cs)$/i,
    find: [
      /^\s*(?:public\s+|internal\s+|private\s+)?(?:abstract\s+|sealed\s+|static\s+|partial\s+)*(?:class|struct|enum(?:\s+class)?|interface)\s+(?:[A-Z][A-Z0-9_]*_API\s+)?([A-Za-z_]\w*)(?!\s*;)/g,
      /^[\w<>,:*&\s]*?\b\w+::(~?\w+)\s*\(/g,
      /^\s+(?:(?:virtual|static|public|private|protected|override|async)\s+)*[\w<>,:]+[\s*&]+([A-Za-z_]\w*)\s*\([^;=]*\)\s*(?:const\s*)?(?:override\s*)?(?:;|\{|$)/g
    ]
  },
  { files: /\.(?:py|gd)$/i, find: [/^\s*(?:async\s+)?(?:def|class|func|signal)\s+([A-Za-z_]\w*)/g] }
];

function namesIn(relative: string, text: string): IndexedName[] {
  const found: IndexedName[] = [];
  const seen = new Set<string>();
  const wanted = patterns.filter((pattern) => pattern.files.test(relative)).flatMap((pattern) => pattern.find);
  if (wanted.length === 0) return found;
  text.split("\n").forEach((line, index) => {
    if (line.length > 400 || found.length >= 200) return;
    for (const pattern of wanted) {
      for (const match of line.matchAll(pattern)) {
        const name = match[1];
        if (!name || keywords.has(name) || seen.has(name)) continue;
        seen.add(name);
        found.push({ name, line: index + 1 });
      }
    }
  });
  return found;
}

/** What a file asks for by name, before it is matched to a file that is here. */
function wantedBy(relative: string, text: string): string[] {
  const found: string[] = [];
  const all = (pattern: RegExp): void => { for (const match of text.matchAll(pattern)) found.push(match[1]); };
  if (/\.(?:cpp|c|h|hpp)$/i.test(relative)) all(/^\s*#include\s+"([^"]+)"/gm);
  else if (/\.(?:js|mjs|cjs|jsx|ts|tsx|vue|svelte)$/i.test(relative)) all(/(?:\bfrom\s+|\brequire\(\s*|\bimport\(\s*|^\s*import\s+)["'](\.[^"']+)["']/gm);
  else if (/\.html$/i.test(relative)) all(/\b(?:src|href)\s*=\s*["'](?!https?:|data:|#)([^"'?#]+\.(?:js|mjs|css|html))["']/gi);
  else if (/\.py$/i.test(relative)) all(/^\s*(?:from|import)\s+\.?([A-Za-z_][\w.]*)/gm);
  return found;
}

function resolveUses(files: IndexedFile[], wants: Map<string, string[]>): void {
  const byPath = new Map(files.map((file) => [file.relative.toLowerCase(), file.relative]));
  const byName = new Map(files.map((file) => [path.posix.basename(file.relative).toLowerCase(), file.relative]));
  for (const file of files) {
    const folder = path.posix.dirname(file.relative);
    const uses = new Set<string>();
    for (const wanted of wants.get(file.relative) ?? []) {
      const python = /\.py$/i.test(file.relative);
      const asPath = python ? wanted.replace(/\./g, "/") : wanted.replace(/^\//, "");
      const near = path.posix.normalize(path.posix.join(folder, asPath)).toLowerCase();
      const tried = [near, ...[".js", ".ts", ".tsx", ".jsx", ".mjs", ".cjs", ".py", ".json", "/index.js", "/index.ts"].map((end) => near + end), asPath.toLowerCase()];
      // "from './a.js'" in TypeScript means a.ts.
      if (/\.js$/.test(near)) tried.push(near.replace(/\.js$/, ".ts"), near.replace(/\.js$/, ".tsx"));
      const found = tried.map((candidate) => byPath.get(candidate)).find(Boolean)
        // An include is looked for by name: the build knows the folders, this does not.
        ?? (/\.(?:cpp|c|h|hpp)$/i.test(file.relative) ? byName.get(path.posix.basename(asPath).toLowerCase()) : undefined);
      if (found && found !== file.relative) uses.add(found);
    }
    file.uses = [...uses];
  }
}

type Cached = { stamp: string; text: string; names: IndexedName[]; wants: string[] };
const cache = new Map<string, Cached>();

function readOne(relative: string, absolute: string, size: number, modified: number): Cached {
  const stamp = `${modified}:${size}`;
  const known = cache.get(absolute);
  if (known?.stamp === stamp) return known;
  let text = "";
  if (size <= maxRead && sourceFile.test(relative)) {
    try {
      text = readFileSync(absolute, "utf8");
      if (text.includes("\u0000")) text = "";
    } catch { /* unreadable: it is listed, and nothing is said about what is in it */ }
  }
  const read = { stamp, text, names: namesIn(relative, text), wants: wantedBy(relative, text) };
  if (cache.size > 4000) cache.clear();
  cache.set(absolute, read);
  return read;
}

export function indexProject(root: string): IndexedFile[] {
  const files: IndexedFile[] = [];
  const wants = new Map<string, string[]>();
  const walk = (folder: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      const absolute = path.join(folder, entry.name);
      // A link is not followed: it can lead out of the project.
      if (entry.isDirectory()) {
        if (depth < maxDepth && !skippedFolders.has(entry.name) && !entry.name.startsWith(".")) walk(absolute, depth + 1);
      } else if (entry.isFile() && !skippedFiles.test(entry.name)) {
        let stat;
        try { stat = statSync(absolute); } catch { continue; }
        const relative = path.relative(root, absolute).replace(/\\/g, "/");
        const read = readOne(relative, absolute, stat.size, stat.mtimeMs);
        files.push({ relative, absolute, size: stat.size, modified: stat.mtimeMs, text: read.text, names: read.names, uses: [] });
        wants.set(relative, read.wants);
      }
    }
  };
  walk(root, 0);
  resolveUses(files, wants);
  return files;
}

/** Words that say what is to be done, or nothing at all, rather than what it is about. */
const stopList = (
  "before after during while longer shorter bigger smaller faster slower stronger weaker higher lower do does doing done "
  + "a an and the of to in on at for with without from by or is are be it its this that these those as if so my our your their me i you we they "
  + "add added adds build create make made implement develop fix change changes update put get set show shows when then than new some any all "
  + "please can could would should will want need let has have into onto inside just also only very more less each every "
  + "project app file files folder code write read into own now one two bug error errors problem broken failing fails fail test tests check"
).split(/\s+/);

/** "TogglePause" is "toggle" and "pause"; "scores" is "score". */
export function wordsIn(text: string): string[] {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase().split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2)
    .map((word) => word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word)
    // "paused" and "pausing" are about the pause.
    .map((word) => word.length > 5 ? word.replace(/(?:ed|ing)$/, "") : word);
}

/** As they are and as they are cut down, so a word is recognised either way. */
const cut = (words: string[]): Set<string> => new Set([...words, ...words.flatMap((word) => wordsIn(word))]);
const stopWords = cut(stopList);

export function askedWords(about: string): string[] {
  return [...new Set(wordsIn(about))].filter((word) => !stopWords.has(word)).slice(0, 24);
}

export type Match = {
  file: IndexedFile;
  score: number;
  /** Names it defines that are about what was asked. */
  names: IndexedName[];
  /** Lines that mention it. */
  lines: number[];
  /** Why it is here when its own words are not: it is used by, or uses, one that matched. */
  beside?: string;
};

/** Words for the kind of thing asked for: there are many menus, and one of them being there says nothing. */
const kinds = cut(["menu", "button", "screen", "page", "feature", "system", "option", "setting", "mode", "bar", "panel", "list", "box", "link", "text", "field", "view", "window"]);

const isTest = (relative: string): boolean => /(?:^|\/)(?:tests?|specs?)\//i.test(relative) || /\.(?:test|spec)\./i.test(relative);

/**
 * The files that matter for what was asked, best first. A word most files have says little about any
 * of them, so each counts for as much as it is rare.
 */
export function matchFiles(files: IndexedFile[], about: string): Match[] {
  const words = askedWords(about);
  if (words.length === 0) return [];
  const readable = files.filter((file) => file.text !== "" && !/\.(?:md|json)$/i.test(file.relative));
  // A stem is matched at the start of a word: "paus" finds Pause and Paused, "age" does not find "page".
  const has = (word: string): RegExp => new RegExp(`(?:^|[^a-z])${word}|(?<=[a-z0-9])${word[0].toUpperCase()}${word.slice(1)}`, "i");
  const tests = new Map(words.map((word) => [word, has(word)]));
  const lineSets = new Map<string, Map<string, number[]>>();
  const count = new Map<string, number>();
  for (const file of readable) {
    const perWord = new Map<string, number[]>();
    const lines = file.text.split("\n");
    for (const word of words) {
      const test = tests.get(word)!;
      const at: number[] = [];
      for (let index = 0; index < lines.length && at.length < 30; index += 1) {
        if (test.test(lines[index])) at.push(index + 1);
      }
      if (at.length > 0) {
        perWord.set(word, at);
        count.set(word, (count.get(word) ?? 0) + 1);
      }
    }
    lineSets.set(file.relative, perWord);
  }
  // "menu" or "screen" says what sort of thing, not which one, so it counts for less.
  const weight = (word: string): number => Math.log(1 + (readable.length + 1) / ((count.get(word) ?? 0) + 0.5)) * (kinds.has(word) ? 0.4 : 1);
  // Code somebody has worked on since the project was made is likelier than the boilerplate it came with.
  const made = Math.min(...readable.map((file) => file.modified));
  const matches: Match[] = [];
  for (const file of readable) {
    const perWord = lineSets.get(file.relative)!;
    const inPath = new Set(wordsIn(file.relative));
    const names = file.names.filter((entry) => wordsIn(entry.name).some((part) => words.includes(part)));
    const named = new Set(names.flatMap((entry) => wordsIn(entry.name)));
    let score = 0;
    for (const word of words) {
      const worth = weight(word);
      if (inPath.has(word)) score += 4 * worth;
      if (named.has(word)) score += 3 * worth;
      score += Math.min(perWord.get(word)?.length ?? 0, 5) * 0.3 * worth;
    }
    if (score === 0) continue;
    // Words that stand together in the request standing together in a line ("PauseScreen").
    for (let index = 1; index < words.length; index += 1) {
      const [first, second] = [words[index - 1], words[index]];
      const together = new Set(perWord.get(first) ?? []);
      if ((perWord.get(second) ?? []).some((line) => together.has(line))) score += 2 * (weight(first) + weight(second));
    }
    // A file about several of the words is about the request more than one that is full of one of them.
    score *= 1 + 0.6 * (words.filter((word) => perWord.has(word) || inPath.has(word) || named.has(word)).length - 1);
    if (file.modified - made > 86_400_000) score *= 1.4;
    // A script that makes art or builds things is rarely the thing being changed.
    if (/(?:^|\/)(?:scripts|tools|sourceart|examples|docs)\//i.test(file.relative)) score *= 0.4;
    matches.push({ file, score, names, lines: [...new Set([...names.map((entry) => entry.line), ...[...perWord.values()].flat()])].sort((a, b) => a - b) });
  }
  // A test says what is wanted; it is rarely what has to change, so tests come after the code.
  const testsAsked = /\b(?:tests?|specs?)\b/i.test(about.split("\n")[0]);
  const behind = (match: Match): number => !testsAsked && isTest(match.file.relative) ? 1 : 0;
  matches.sort((a, b) => behind(a) - behind(b) || b.score - a.score || a.file.relative.localeCompare(b.file.relative));

  // What the best ones include, and what includes them: a header goes with its code, a page with its script.
  const taken = new Set(matches.map((match) => match.file.relative));
  const beside: Match[] = [];
  for (const match of matches.slice(0, 2)) {
    for (const other of files) {
      if (taken.has(other.relative) || other.text === "" || isTest(other.relative)) continue;
      if (!match.file.uses.includes(other.relative) && !other.uses.includes(match.file.relative)) continue;
      taken.add(other.relative);
      beside.push({ file: other, score: match.score * 0.2, names: [], lines: [], beside: match.file.relative });
    }
  }
  return [...matches.slice(0, 6), ...beside.slice(0, 4), ...matches.slice(6)];
}

export type AlreadyThere = { file: string; line: number; name: string };

/**
 * Something with the name of what is asked for, if the project has it. It is only said when the whole
 * of the request's own words are in one name ("pause" for a pause menu, "delete" and "score" for a
 * button that deletes a score) and the file also speaks of the kind of thing asked for.
 */
export function alreadyThere(files: IndexedFile[], feature: string): AlreadyThere | null {
  // Only the thing itself: "a footer that says X" is looked for as a footer.
  const words = askedWords(feature.split(/\b(?:that|which|with|so|to show|saying|when|where)\b/i)[0]);
  const own = words.filter((word) => !kinds.has(word));
  const kind = words.filter((word) => kinds.has(word));
  if (own.length === 0 || own.length > 3) return null;
  let best: (AlreadyThere & { score: number }) | null = null;
  for (const file of files) {
    if (file.text === "" || isTest(file.relative) || /\.(?:md|json|css)$/i.test(file.relative)) continue;
    const said = new Set(wordsIn(file.text));
    if (!kind.every((word) => said.has(word))) continue;
    for (const entry of file.names) {
      const parts = wordsIn(entry.name);
      if (!own.every((word) => parts.includes(word))) continue;
      // The kind of thing in the name too ("PauseMenu") is the surest, then the shortest name.
      const score = kind.filter((word) => parts.includes(word)).length * 100 - parts.length;
      if (!best || score > best.score) best = { file: file.relative, line: entry.line, name: entry.name, score };
    }
  }
  return best ? { file: best.file, line: best.line, name: best.name } : null;
}
