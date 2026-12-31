import path from "node:path";
import { estimateTokens } from "./contextBudget.js";
import { indexProject, matchFiles, sourceFile, type IndexedFile, type Match } from "./projectIndex.js";
import { workspaceRoot } from "./workspace.js";

// The code of a project, put in front of the model with a request to change it.
//
// Seen live in 0.1.20: asked to add a pause to the owner's game, the model read
// server.js - the file with the most obvious name - and put the pause in the web
// server. The game was in src/game.js and play.js, which it never opened. A
// small model does not go looking; what it is shown, it can change.
//
// What it is shown first is what the request is about (projectIndex.ts).

const maxListed = 60;
const maxFileBytes = 60_000;
/** Around each line that matched, when a file is too big to show whole. */
const around = 8;
const maxExcerptLines = 80;

/** Code under src first, then the rest of the code, then pages and styles, then tests and notes. */
function rank(file: string): number {
  if (/(?:^|\/)(?:tests?|spec)\//i.test(file) || /\.(?:test|spec)\./i.test(file)) return 4;
  if (/\.(?:md|json)$/i.test(file)) return 3;
  if (/\.(?:html|css)$/i.test(file)) return 2;
  return /(?:^|\/)src\//i.test(file) ? 0 : 1;
}

/** The parts of a file around the lines that matter, numbered so the whole of it is not mistaken for this. */
function excerpt(project: string, match: Match): string {
  const lines = match.file.text.replace(/\s+$/, "").split("\n");
  const ranges: [number, number][] = [];
  let kept = 0;
  // The lines that define the thing first, then the ones that only mention it.
  for (const line of [...match.names.map((name) => name.line), ...match.lines]) {
    if (kept >= maxExcerptLines) break;
    if (ranges.some(([from, to]) => line >= from && line <= to)) continue;
    const range: [number, number] = [Math.max(1, line - around), Math.min(lines.length, line + around)];
    ranges.push(range);
    kept += range[1] - range[0] + 1;
  }
  if (ranges.length === 0) return "";
  ranges.sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const range of ranges) {
    const last = joined.at(-1);
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else joined.push([...range]);
  }
  return joined.map(([from, to]) => `===== ${project}/${match.file.relative}, lines ${from} to ${to} of ${lines.length} =====\n${lines.slice(from - 1, to).join("\n")}`).join("\n\n");
}

/**
 * The project's files, and the contents of as many of its source files as fit the budget: the ones
 * the request is about first. Whole ones, except that a file it is about and too big to fit is shown
 * by its matching parts. Null when there is nothing to show or no room.
 */
export function projectBrief(project: string, budgetTokens: number, about = "", toChange = true): string | null {
  const found = indexProject(path.join(workspaceRoot(), project));
  if (found.length === 0) return null;
  const matches = matchFiles(found, about);
  const matched = new Map(matches.map((match, index) => [match.file.relative, { match, index }]));
  const order = (file: IndexedFile): number => matched.get(file.relative)?.index ?? matches.length + rank(file.relative);
  found.sort((a, b) => order(a) - order(b) || a.relative.localeCompare(b.relative));

  const listed = found.slice(0, maxListed).map((file) => `- ${project}/${file.relative}`);
  if (found.length > maxListed) listed.push(`- and ${found.length - maxListed} more`);
  const best = matches.slice(0, 3).map((match) => {
    const names = match.names.slice(0, 4).map((name) => `${name.name} (line ${name.line})`);
    return `- ${project}/${match.file.relative}${names.length ? `: ${names.join(", ")}` : match.beside ? `: goes with ${match.beside}` : ""}`;
  });
  const head = `The files of ${project}:\n${listed.join("\n")}${best.length ? `\n\nThe ones this request is about, look here first:\n${best.join("\n")}` : ""}`;

  // Room kept for the closing lines and the list of what is not shown.
  let used = estimateTokens(head) + Math.min(500, Math.floor(budgetTokens * 0.1)) + 120;
  const shown: string[] = [];
  const left: string[] = [];
  const parts: string[] = [];
  for (const file of found) {
    if (!sourceFile.test(file.relative) || file.text === "") continue;
    const block = `===== ${project}/${file.relative} =====\n${file.text.replace(/\s+$/, "")}`;
    const cost = estimateTokens(block);
    const match = matched.get(file.relative)?.match;
    // One big file is not to push out the others the request is about.
    const fits = file.size <= maxFileBytes && used + cost <= budgetTokens && (!match || matches.length < 2 || cost <= budgetTokens / 2);
    if (fits) {
      used += cost;
      shown.push(block);
      continue;
    }
    const part = match ? excerpt(project, match) : "";
    if (part && used + estimateTokens(part) <= budgetTokens) {
      used += estimateTokens(part);
      shown.push(part);
      parts.push(`${project}/${file.relative}`);
    } else left.push(`${project}/${file.relative}`);
  }
  if (shown.length === 0) return null;

  return `${head}\n\nTheir contents as they are now:\n\n${shown.join("\n\n")}\n\n`
    + (parts.length ? `Only parts of these are shown, read them with read_file for the rest: ${parts.join(", ")}.\n` : "")
    + (left.length ? `Not shown here, read them with read_file if needed: ${left.slice(0, 40).join(", ")}.\n` : "")
    + (toChange
      ? "Make the change in these files with edit_file (old_text and new_text, copied exactly from above). "
        + "Code written in the reply changes nothing."
      : "Answer from these files. They are all there is: name no file, folder or library that is not listed above.");
}
