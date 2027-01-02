// "Can you start working on my game catfight now?" answered by looking at the project.
//
// Live on the owner's copy: the small model answered "I will start working on your game Catfight now. I've reviewed
// the current status of the project" having opened nothing. The folders are on disk, so the answer is read from them,
// with no model: what is there, and what to ask for next.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { maxReadBytes, resolveInWorkspace, workspaceRoot } from "./workspace.js";

const startsWork = /\b(?:(?:start|begin|continue|resume|keep|get)\s+(?:(?:working|to work)\s+on|building|developing)|work\s+on)\s+(?:(?:my|the|our)\s+)?([^.?!\n]{1,60})[.?!\s]*$/i;
/** No project named: it means whatever there is a list for. */
const justGoOn = /^\s*(?:please\s+)?(?:continue|keep|resume)\s+(?:on\s+)?(?:building|developing|working)(?:\s+on\s+it)?(?:\s+please)?[.?!\s]*$/i;
/** A change or a check named with it is work for the tools, not a look around. */
const namesAChange = /\b(?:add|fix|change|implement|update|make|remove|refactor|rename|improve|test|run|delete|write)\b/i;
const plainWords = new Set(["game", "project", "app", "website", "site", "folder", "code", "please", "today", "tonight", "again", "from", "scratch", "called", "named", "with", "that", "this"]);
const hidden = new Set(["node_modules", ".git", ".vs", "Binaries", "Intermediate", "DerivedDataCache", "Saved"]);
const maxProjects = 4;
const maxEntries = 14;
/** Where a project keeps what is left to do, first one with something open wins. */
const listFiles = ["TODO.md", "docs/TODO.md", "ROADMAP.md", "docs/ROADMAP.md"];
const openItem = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]\s+(.+?)\s*$/;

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

/** What the project's own to-do list still has open, unticked boxes in the order written. */
function openOnList(name: string): { file: string; items: string[] } | null {
  for (const file of listFiles) {
    const full = resolveInWorkspace(`${name}/${file}`);
    if (!full) continue;
    let items: string[] = [];
    try {
      if (statSync(full).size > maxReadBytes) continue;
      items = readFileSync(full, "utf8").split(/\r?\n/).flatMap((line) => openItem.exec(line)?.[1] ?? []);
    } catch { continue; }
    if (items.length > 0) return { file, items };
  }
  return null;
}

/** The first open item, and the words that make it a task. Nothing is done until they are sent. */
function nextStep(name: string, list: { file: string; items: string[] }): string {
  const [next, ...later] = list.items;
  const item = next.length > 300 ? `${next.slice(0, 300).replace(/\s+\S*$/, "")}...` : next;
  return [
    `Next on ${name}'s list (${list.file}): ${item}`,
    later.length > 0 ? `After that: ${later.slice(0, 2).map((line) => line.split(":")[0]).join("; ")}${later.length > 2 ? `, and ${later.length - 2} more` : ""}.` : null,
    "",
    `To have me try it, say: "in ${name}, implement ${item.replace(/[.\s]+$/, "")}"`
  ].filter((line): line is string => line !== null).join("\n");
}

/** "Continue building", with nothing in progress: the next thing on the one list there is, or which list. */
function goOnReply(): string | null {
  const withList = folderEntries(workspaceRoot())
    .filter((entry) => entry.folder)
    .flatMap((entry) => { const list = openOnList(entry.name); return list ? [{ name: entry.name, list }] : []; })
    .sort((a, b) => a.name.localeCompare(b.name));
  if (withList.length === 0) return null;
  if (withList.length === 1) return ["Nothing is changed yet, and nothing is half done.", "", nextStep(withList[0].name, withList[0].list)].join("\n");
  return [
    "Nothing is half done. These projects have things left on their list:",
    "",
    ...withList.slice(0, maxProjects).map((project) => `- ${project.name}`),
    "",
    `Name one, for example: "continue building ${withList[0].name}".`
  ].join("\n");
}

/** The answer to a request to start on a project that is here, or null when it is not one. */
export function startOnProjectReply(message: string): string | null {
  const text = (message ?? "").trim();
  if (justGoOn.test(text)) return goOnReply();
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
  const list = found.length === 1 ? openOnList(found[0]) : null;
  return [
    `Nothing is changed yet. I looked in your workspace and found ${found.length === 1 ? "this" : "these"}:`,
    "",
    ...listed.map((project) => project.line),
    "",
    /\bfrom\s+scratch\b/i.test(text) ? "I cannot write a whole game in one go: the AI that fits this PC is too small for that. What is here I can work on." : null,
    list ? nextStep(found[0], list) : `I work one change at a time. Name the folder and one thing, for example: "open ${example} and add a pause screen".`,
    unreal ? "For an Unreal game I can also build and test it, open it, and change its settings: try \"what can I change in my game?\" I can edit its C++ and config files, but I cannot work inside the Unreal editor, so Blueprints, levels and art are out of my reach." : null
  ].filter((line): line is string => line !== null).join("\n");
}
