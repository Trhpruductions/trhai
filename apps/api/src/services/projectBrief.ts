import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { estimateTokens } from "./contextBudget.js";
import { workspaceRoot } from "./workspace.js";

// The code of a project, put in front of the model with a request to change it.
//
// Seen live in 0.1.20: asked to add a pause to the owner's game, the model read
// server.js - the file with the most obvious name - and put the pause in the web
// server. The game was in src/game.js and play.js, which it never opened. A
// small model does not go looking; what it is shown, it can change.

const skippedFolders = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor", "Binaries", "Intermediate", "Saved", "DerivedDataCache", "Content"]);
/** Copies, logs and lock files: never what a change is made to. */
const skippedFiles = /(?:\.backup[-.]|\.broken|\.bak$|\.orig$|\.log$|\.min\.|lock\.json$|\.lock$|\.map$|^\.env)/i;
const source = /\.(?:js|mjs|cjs|jsx|ts|tsx|html|css|py|json|md|cs|cpp|h|gd|tscn|lua|java|go|rs|php|rb|vue|svelte)$/i;
const maxListed = 60;
const maxFileBytes = 60_000;

type Found = { relative: string; absolute: string; size: number };

function walk(root: string, folder: string, depth: number, found: Found[]): void {
  if (depth > 4 || found.length > 400) return;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const absolute = path.join(folder, entry.name);
    // A link is not followed: it can lead out of the project.
    if (entry.isDirectory()) {
      if (!skippedFolders.has(entry.name) && !entry.name.startsWith(".")) walk(root, absolute, depth + 1, found);
    } else if (entry.isFile() && !skippedFiles.test(entry.name)) {
      found.push({ relative: path.relative(root, absolute).replace(/\\/g, "/"), absolute, size: statSync(absolute).size });
    }
  }
}

/** Code under src first, then the rest of the code, then pages and styles, then tests and notes. */
function rank(file: string): number {
  if (/(?:^|\/)(?:tests?|spec)\//i.test(file) || /\.(?:test|spec)\./i.test(file)) return 4;
  if (/\.(?:md|json)$/i.test(file)) return 3;
  if (/\.(?:html|css)$/i.test(file)) return 2;
  return /(?:^|\/)src\//i.test(file) ? 0 : 1;
}

/**
 * The project's files, and the contents of as many of its source files as fit
 * the budget, whole ones only. Null when there is nothing to show or no room.
 */
export function projectBrief(project: string, budgetTokens: number): string | null {
  const root = path.join(workspaceRoot(), project);
  const found: Found[] = [];
  try {
    walk(root, root, 0, found);
  } catch {
    return null;
  }
  if (found.length === 0) return null;
  found.sort((a, b) => rank(a.relative) - rank(b.relative) || a.relative.localeCompare(b.relative));

  const listed = found.slice(0, maxListed).map((file) => `- ${project}/${file.relative}`);
  if (found.length > maxListed) listed.push(`- and ${found.length - maxListed} more`);
  const head = `The files of ${project}:\n${listed.join("\n")}`;

  let used = estimateTokens(head) + 120;
  const shown: string[] = [];
  const left: string[] = [];
  for (const file of found) {
    if (!source.test(file.relative) || file.size > maxFileBytes) continue;
    let text: string;
    try {
      text = readFileSync(file.absolute, "utf8");
    } catch {
      continue;
    }
    const block = `===== ${project}/${file.relative} =====\n${text.replace(/\s+$/, "")}`;
    const cost = estimateTokens(block);
    if (used + cost > budgetTokens) {
      left.push(`${project}/${file.relative}`);
      continue;
    }
    used += cost;
    shown.push(block);
  }
  if (shown.length === 0) return null;

  return `${head}\n\nTheir contents as they are now:\n\n${shown.join("\n\n")}\n\n`
    + (left.length ? `Not shown here, read them with read_file if needed: ${left.join(", ")}.\n` : "")
    + "Make the change in these files with edit_file (old_text and new_text, copied exactly from above). "
    + "Code written in the reply changes nothing.";
}
