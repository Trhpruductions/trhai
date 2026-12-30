// "Can you start working on my game catfight now?" answered by looking at the project.
//
// Live on the owner's copy: the small model answered "I will start working on your game Catfight now. I've reviewed
// the current status of the project" having opened nothing. The folders are on disk, so the answer is read from them,
// with no model: what is there, and what to ask for next.

import { readdirSync } from "node:fs";
import path from "node:path";
import { workspaceRoot } from "./workspace.js";

const startsWork = /\b(?:(?:start|begin|continue|resume|keep|get)\s+(?:(?:working|to work)\s+on|building|developing)|work\s+on)\s+(?:(?:my|the|our)\s+)?([^.?!\n]{1,60})[.?!\s]*$/i;
/** A change or a check named with it is work for the tools, not a look around. */
const namesAChange = /\b(?:add|fix|change|implement|update|make|remove|refactor|rename|improve|test|run|delete|write)\b/i;
const plainWords = new Set(["game", "project", "app", "website", "site", "folder", "code", "please", "today", "tonight", "again", "from", "scratch", "called", "named", "with", "that", "this"]);
const hidden = new Set(["node_modules", ".git", ".vs", "Binaries", "Intermediate", "DerivedDataCache", "Saved"]);
const maxProjects = 4;
const maxEntries = 14;

const bare = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

function folderEntries(directory: string): { name: string; folder: boolean }[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith(".") && !hidden.has(entry.name))
      .map((entry) => ({ name: entry.name, folder: entry.isDirectory() }));
  } catch {
    return [];
  }
}

function describe(name: string): string {
  const entries = folderEntries(path.join(workspaceRoot(), name));
  const files = entries.map((entry) => entry.name);
  const kind = files.some((file) => file.endsWith(".uproject")) ? "an Unreal Engine project"
    : files.includes("project.godot") ? "a Godot project"
      : files.includes("package.json") ? "a JavaScript project"
        : "a folder";
  const shown = entries.slice(0, maxEntries).map((entry) => (entry.folder ? `${entry.name}/` : entry.name));
  const more = entries.length > maxEntries ? ` and ${entries.length - maxEntries} more` : "";
  return `- ${name} (${kind}): ${shown.length > 0 ? `${shown.join(", ")}${more}` : "empty"}`;
}

/** The answer to a request to start on a project that is here, or null when it is not one. */
export function startOnProjectReply(message: string): string | null {
  const text = (message ?? "").trim();
  const asked = text.length <= 160 ? startsWork.exec(text) : null;
  if (!asked || namesAChange.test(text)) return null;

  const wanted = asked[1].toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && !plainWords.has(word));
  // "start building my game from scratch" names no folder. "My game" is the Unreal projects, and any folder called one.
  const theGame = wanted.length === 0 && /\bgame\b/i.test(asked[1]);
  if (wanted.length === 0 && !theGame) return null;
  const found = folderEntries(workspaceRoot())
    .filter((entry) => entry.folder && (theGame
      ? bare(entry.name).includes("game") || folderEntries(path.join(workspaceRoot(), entry.name)).some((file) => file.name.endsWith(".uproject"))
      : wanted.some((word) => bare(entry.name).includes(word))))
    .map((entry) => entry.name)
    .sort()
    .slice(0, maxProjects);
  if (found.length === 0) return null;

  const listed = found.map((name) => ({ name, line: describe(name) }));
  const unreal = listed.some((project) => project.line.includes("Unreal Engine project"));
  const example = (listed.find((project) => !project.line.includes("Unreal Engine project")) ?? listed[0]).name;
  return [
    `Nothing is changed yet. I looked in your workspace and found ${found.length === 1 ? "this" : "these"}:`,
    "",
    ...listed.map((project) => project.line),
    "",
    /\bfrom\s+scratch\b/i.test(text) ? "I cannot write a whole game in one go: the AI that fits this PC is too small for that. What is here I can work on." : null,
    `I work one change at a time. Name the folder and one thing, for example: "open ${example} and add a pause screen".`,
    unreal ? "For an Unreal game I can also build and test it, open it, and change its settings: try \"what can I change in my game?\" I can edit its C++ and config files, but I cannot work inside the Unreal editor, so Blueprints, levels and art are out of my reach." : null
  ].filter((line): line is string => line !== null).join("\n");
}
