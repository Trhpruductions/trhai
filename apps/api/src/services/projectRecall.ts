// What the assistant already knows about the project in hand, given to it with the question.
//
// Memory was only ever reached by asking for it: the model had search_memory on offer and had to
// think to call it. Starting on "add a shop to Free City RP" it went in knowing nothing it had been
// told about Free City RP - the port, the framework, the decision made last week - unless it
// searched first, and a model that answers straight away does not. The roadmap's phase 3 promised
// the opposite: when a related task starts, what is known about that project comes with it.
//
// Which project is in hand, in order:
//   1. a category of the person's own that the request names ("Free City RP"), the longest if
//      several - the person's categories are their projects (memoryCategories.ts);
//   2. else the workspace project the conversation is working in (activeProject.ts), under the
//      category of the same name when there is one ("free-city-rp" is "Free City RP"), or by its
//      own folder name when there is not.
// The built-in categories (Personal, Business, Technical configuration) are never a project: they
// are kinds of memory, and every request would match one.
//
// Which memories: those filed under that category (by the person, or placed there by their own
// words), and those whose words name the project. Pinned first, then the newest; ones in the
// archive last, since nothing kept is out of reach (the owner, 2026-12-08: "remember
// everything"). A few, each cut short: this rides along with every request about the project and
// must not crowd out the conversation.
//
// Pure: the store is read by the caller (server.ts) and handed in.

import { builtInMemoryCategories, knownMemoryCategory, mentionsName, placeMemory } from "./memoryCategories.js";

/** Memories given with one request, at most. */
export const maxRecalledMemories = 5;
/** Characters of one memory given, at most. */
export const maxRecalledLength = 300;

export type RecallableMemory = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  rule?: string;
  /** As stored: absent when nobody filed it (it is then placed by its words), "" when taken out of every category. */
  category?: string;
  archived?: boolean;
};

export type ProjectRecall = {
  /** The project as it is shown: the category's own spelling, or the folder's name. */
  project: string;
  memories: Array<{ id: string; title: string; body: string }>;
};

/** Letters and digits only, lower case: "free-city-rp", "Free City RP" and "FreeCityRP" are one name. */
function squashed(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function isBuiltIn(name: string): boolean {
  return knownMemoryCategory(name, builtInMemoryCategories) !== null;
}

/**
 * The project a request is about, or null. `own` is the person's own categories; `workingIn` is the
 * workspace project the conversation is in (activeProject), if any.
 */
export function projectInPlay(request: string, own: readonly string[], workingIn: string | null): string | null {
  const projects = own.filter((name) => name.trim() && !isBuiltIn(name));
  const named = projects
    .filter((name) => mentionsName(request, name))
    .sort((a, b) => b.length - a.length)[0];
  if (named) return named;
  const folder = workingIn?.trim();
  if (!folder) return null;
  const sameName = projects.find((name) => squashed(name) === squashed(folder));
  if (sameName) return sameName;
  return isBuiltIn(folder) ? null : folder;
}

/** Whether a memory belongs to the project: filed under it, or naming it. */
function aboutProject(memory: RecallableMemory, project: string, own: readonly string[]): boolean {
  const filed = memory.category ?? placeMemory(memory, own);
  if (filed && squashed(filed) === squashed(project)) return true;
  const text = `${memory.title} ${memory.body}`;
  if (mentionsName(text, project)) return true;
  // A folder name written as words: "free-city-rp" is named by "free city rp".
  const spaced = project.replace(/[-_.]+/g, " ").trim();
  return spaced !== project && mentionsName(text, spaced);
}

function cut(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= maxRecalledLength ? flat : `${flat.slice(0, maxRecalledLength - 1).trimEnd()}…`;
}

/** What is known about the project a request is about; null when there is no project, or nothing known. */
export function recallForProject(
  request: string,
  workingIn: string | null,
  memories: readonly RecallableMemory[],
  own: readonly string[]
): ProjectRecall | null {
  const project = projectInPlay(request, own, workingIn);
  if (!project) return null;
  const newest = (a: RecallableMemory, b: RecallableMemory) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
  const rank = (memory: RecallableMemory) => (memory.archived ? 2 : memory.pinned ? 0 : 1);
  const chosen = memories
    .filter((memory) => aboutProject(memory, project, own))
    .sort((a, b) => rank(a) - rank(b) || newest(a, b))
    .slice(0, maxRecalledMemories);
  if (chosen.length === 0) return null;
  return {
    project,
    memories: chosen.map((memory) => ({ id: memory.id, title: memory.title, body: cut(memory.body || memory.title) }))
  };
}

/** The lines given to the model with the question. */
export function recallNote(recall: ProjectRecall): string {
  return `What you already know about ${recall.project}, from what the person has told you before `
    + "(use it where it helps; do not recite it unless they ask):\n"
    + recall.memories.map((memory) => `- ${memory.body}`).join("\n");
}

/** What the reply's label says about it: how many, about what. */
export type RecallUse = { project: string; count: number };

// Handed from the agent loop, which gives the memories to the model, to the route that answers,
// which passes it on with the reply - the same way as contextUse.ts. Read once.
const lastRecall = new Map<string, RecallUse>();
const maxSessions = 1000;

export function noteRecall(key: string, recall: ProjectRecall): void {
  lastRecall.delete(key);
  lastRecall.set(key, { project: recall.project, count: recall.memories.length });
  while (lastRecall.size > maxSessions) {
    const oldest = lastRecall.keys().next().value;
    if (oldest === undefined) break;
    lastRecall.delete(oldest);
  }
}

/** The last recall for a session, once: reading it clears it, so it is never shown for a later reply. */
export function takeRecall(key: string): RecallUse | null {
  const use = lastRecall.get(key) ?? null;
  lastRecall.delete(key);
  return use;
}
