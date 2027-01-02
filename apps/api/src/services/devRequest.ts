// "Add a pause menu to CATFIGHT": whether a message asks for something to be built in a project that
// is here, and which project.
//
// Narrow on purpose. It takes a building verb, a thing, and a project named after "to", "in", "for"
// and the like. Anything else stays with whatever answered it before: a request that names a file is a
// precise edit, and one that names no project is not a task for a project.

import { mentionsScheduling, wantsTodo } from "./actionIntent.js";

export type DevVerb = "implement" | "make" | "fix" | "change";

export type DevRequest = {
  /** "make" is kept as said: "make the jump higher" is not "implement the jump higher". */
  verb: DevVerb;
  /** What is to be built or fixed, in the person's words. */
  feature: string;
  /** The folders the named project could be. More than one has to be asked about. */
  candidates: string[];
};

const lead = String.raw`^(?:(?:hey|ok|okay|so|now)[, ]+)?(?:please\s+)?`
  + String.raw`(?:(?:can|could|will|would) you\s+(?:please\s+)?|i (?:want|need)(?: you)? to\s+|i(?:'d| would) like (?:you )?to\s+|let'?s\s+)?`
  + String.raw`(?:(?:start|begin)\s+)?`;
const verbs = "(build|building|add|adding|create|creating|implement|implementing|make|making|develop|developing|fix|fixing|change|changing|update|updating|modify|modifying)";
const joins = /\s+(?:for|to|in|into|on|inside)\s+/gi;

/** "add a pause menu to my catfight game": the verb, and everything after it. */
const thingFirst = new RegExp(`${lead}${verbs}\\s+([^\\n]+?)\\s*[.?!]*$`, "i");
/** "in catfight, add a pause menu" */
const projectFirst = new RegExp(`^(?:in|for|on)\\s+([^,\\n]{2,50}),\\s*${lead.slice(1)}${verbs}\\s+(.+?)\\s*[.?!]*$`, "i");

/** "change my tip calculator so it shows the tip": the project comes straight after the verb. */
const projectNext = new RegExp(`${lead}(change|changing|update|updating|modify|modifying)\\s+((?:my|the|our)\\s+[^,\\n]{2,50}?)\\s+((?:so|to)\\s+[^\\n]+?)\\s*[.?!]*$`, "i");

/** Things the app already does another way, or that are not code in a project. */
const notCode = /^(?:(?:a|an|the|some|this|that|my)\s+)?(?:new\s+|empty\s+)?(?:note|reminder|task|to-?do|event|entry|memory|file|folder|directory|picture|image|logo|video|song|music|document|spreadsheet|presentation|slides?|zip|backup|copy|commit|branch|release)\b(?!\s+(?:toggle|button|counter|box|list|field|bar|menu|player|screen|page|panel|picker|input|form|icon|option|setting|switch|slider|search|filter|viewer|gallery|upload|editor|feature)\b)/i;
/** Words that say nothing about which project: "my catfight game" is "catfight". */
const kind = /\s+(?:game|project|app|folder|website|site)$/i;
/** Endings a folder's name has that people leave out: "CatfightUE", "catfight-game". */
const folderEnding = /(?:ue5?|game|app|project|website|site)$/;

const bare = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

export type ProjectFolders = {
  /** Every folder of the workspace. */
  all: readonly string[];
  /** Those that hold an Unreal project. */
  unreal: readonly string[];
};

/** The folders a name could mean. An exact name wins over one that only starts the same way. */
export function projectsNamed(target: string, folders: ProjectFolders): string[] {
  const here = folders.all.filter((folder) => !/backup/i.test(folder));
  const said = target.trim().replace(/^(?:(?:my|the|our)\s+)/i, "");
  const short = said.replace(kind, "");
  // "my game", "the game": the Unreal projects, or else folders called a game.
  if (/^game$/i.test(said)) {
    const unreal = here.filter((folder) => folders.unreal.includes(folder));
    return unreal.length > 0 ? unreal : here.filter((folder) => bare(folder).includes("game"));
  }
  const names = [bare(said), bare(short)].filter((name) => name.length >= 3);
  for (const name of names) {
    const exact = here.filter((folder) => bare(folder) === name);
    if (exact.length > 0) return exact;
  }
  // "my todo list" is the person's own list, not the folder todo-list-app, so leaving the ending off
  // only finds a folder when the name is one word.
  // "my todo list project" is not the list: it says it is a project.
  if (/\s/.test(short) && !/\sproject$/i.test(said)) return [];
  return here.filter((folder) => names.includes(bare(folder).replace(folderEnding, ""))).sort();
}

/** The verb, the thing and the project, when the sentence names a project that is here. */
function splitRequest(text: string, folders: ProjectFolders): { verb: string; feature: string; candidates: string[] } | null {
  const inProject = projectFirst.exec(text);
  if (inProject) {
    const candidates = projectsNamed(inProject[1], folders);
    return candidates.length > 0 ? { verb: inProject[2], feature: inProject[3], candidates } : null;
  }
  const next = projectNext.exec(text);
  if (next) {
    const candidates = projectsNamed(next[2], folders);
    if (candidates.length > 0) return { verb: next[1], feature: `it ${next[3]}`, candidates };
  }
  const first = thingFirst.exec(text);
  if (!first) return null;
  const [, verb, rest] = first;
  // "a button to delete the list to calculator" has two places to split; the project comes last.
  for (const join of [...rest.matchAll(joins)].reverse()) {
    const candidates = projectsNamed(rest.slice(join.index + join[0].length), folders);
    if (candidates.length > 0) return { verb, feature: rest.slice(0, join.index), candidates };
  }
  // "add a line to todo-list-app that says how many are left": the folder's name, with more said after it.
  // Only a name with a separator in it, which cannot be an ordinary word of the sentence - written out, or
  // with spaces for its separators ("my tip calculator"), and then all of it: "my todo list" is not todo-list-app.
  for (const folder of folders.all.filter((name) => /[-_]/.test(name) && !/backup/i.test(name))) {
    const named = folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-_]/g, "[-_ ]");
    const middle = new RegExp(`^(.+?)\\s+(?:for|to|in|into|on|inside)\\s+(?:(?:my|the|our)\\s+)?${named}(?:\\s+(?:app|project|folder))?`
      + `(?:\\s*,\\s*(.+)|\\s+((?:that|which|so|showing|saying|where|with|to)\\b.+))$`, "i").exec(rest);
    if (middle) return { verb, feature: `${middle[1]} ${middle[2] ?? middle[3]}`, candidates: [folder] };
  }
  return null;
}

const freshProject = new RegExp(`${lead}(?:start|create|make|build|set up|begin)\\s+(?:me\\s+)?(?:a\\s+)?(?:brand[- ])?new\\s+(?:[\\w.+#]+\\s+){0,3}?project\\s+`
  + String.raw`(?:called|named)\s+["']?([A-Za-z0-9][\w -]{0,38}?)["']?\s*(?:[,:.]\s*|\s+(?=(?:that|which|to|with|for)\b))([\s\S]+?)\s*$`, "i");

/**
 * "Start a new project called dice that rolls two dice": the folder it is to have and what it is to
 * do. Only for the word "project", so "build me a calculator" stays with the app builder.
 */
export function newProjectRequest(message: string): { name: string; purpose: string } | null {
  const text = (message ?? "").trim();
  if (!text || text.length > 1200 || text.includes("```")) return null;
  const found = freshProject.exec(text);
  if (!found) return null;
  const name = found[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const purpose = found[2].replace(/^(?:(?:that|which)\s+|it\s+should\s+|to\s+)/i, "").replace(/[.!\s]+$/, "");
  return name.length >= 2 && purpose.length >= 5 ? { name, purpose } : null;
}

/**
 * A project pointed at so there is no mistaking it: its folder's name written out ("todo-list-app"),
 * or called a project. "add a search box that filters the todos" in one of those is about its code,
 * whatever words it shares with the person's own to-do list.
 */
function namesAProjectOutright(text: string, folders: ProjectFolders): boolean {
  const said = text.toLowerCase();
  if (folders.all.some((folder) => /[-_]/.test(folder) && new RegExp(`(?<![\\w-])${folder.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(said))) return true;
  const called = /\b(?:in|for|on|to)\s+(?:my|the|our)\s+([\w -]{2,40}?)\s+project\b/i.exec(text);
  return called !== null && projectsNamed(`${called[1]} project`, folders).length > 0;
}

export function devRequest(message: string, folders: ProjectFolders): DevRequest | null {
  const text = (message ?? "").trim();
  if (!text || text.length > 600 || text.includes("```")) return null;
  // A file named is an exact edit, which the model makes directly. "e.g." is not a file.
  if (/[\w-]+\.(?:[a-z]{1,4}|uproject|html)\b/i.test(text.replace(/\b(?:e\.g|i\.e)\b\.?/gi, " "))) return null;
  if (!namesAProjectOutright(text, folders) && (wantsTodo(text) || mentionsScheduling(text))) return null;

  const found = splitRequest(text, folders);
  if (!found) return null;

  const feature = found.feature.trim();
  if (/^(?:it|that|this|them|sure)$/i.test(feature) || notCode.test(feature)) return null;
  const { candidates } = found;
  const verb = /^fix/i.test(found.verb) ? "fix" : /^mak/i.test(found.verb) ? "make" : /^(?:chang|updat|modif)/i.test(found.verb) ? "change" : "implement";
  return { verb, feature, candidates };
}
