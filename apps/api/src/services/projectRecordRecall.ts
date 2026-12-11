import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { gamePhases, gameSteps, isDone, readRecord, recordFileName } from "./gameDev.js";
import { projectRecordFile, readProjectRecord, recallLines } from "./projectRecord.js";
import { workspaceRoot } from "./workspace.js";

// What the record says about the project in hand, given to the model with the request (the way projectRecall.ts gives
// the memories), so "what's left on the shop app?" and "where am I in my game?" are answered from the record without the
// person naming it again. Only for a project the conversation is working in, or one the request names; a few lines, cut
// short, and nothing at all for a project with no record.

/** Letters and digits only, lower case: "free-city-rp", "Free City RP" and "FreeCityRP" are one name. */
const squashed = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The workspace's project folders that have a record, as short names. */
export function projectsWithRecords(): string[] {
  const root = path.resolve(workspaceRoot());
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(root, entry.name, projectRecordFile)))
      .map((entry) => entry.name);
  } catch { return []; }
}

/** The game folders that have a record, as `games/<name>`. */
export function gameFolders(): string[] {
  const games = path.join(path.resolve(workspaceRoot()), "games");
  try {
    return readdirSync(games, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(games, entry.name, recordFileName)))
      .map((entry) => `games/${entry.name}`);
  } catch { return []; }
}

export function projectRecordNote(question: string, working: string | null, aboutAGame: boolean): string | null {
  const root = path.resolve(workspaceRoot());
  const wanted = new Set<string>();
  if (working) wanted.add(working);
  const asked = squashed(question);
  for (const name of projectsWithRecords()) if (name.length >= 3 && asked.includes(squashed(name))) wanted.add(name);

  const parts: string[] = [];
  for (const name of [...wanted].slice(0, 2)) {
    const loaded = readProjectRecord(path.join(root, name));
    if (!loaded.ok) continue;
    const lines = recallLines(loaded.record);
    if (lines) parts.push(`About the project "${loaded.record.name}" (folder ${name}):\n${lines}`);
  }
  if (aboutAGame) {
    for (const folder of gameFolders().slice(0, 3)) {
      const loaded = readRecord(path.join(root, folder));
      if (!loaded.ok) continue;
      const record = loaded.record;
      const left = gameSteps.filter((step) => step.phase === record.phase && !isDone(record, step.id));
      parts.push(
        `A game in progress: "${record.game}" (${record.engine || "engine not chosen"}), folder ${folder}, phase ${record.phase}, `
        + `${record.done.length} of ${gameSteps.length} steps done.${left[0] ? ` Next step: ${left[0].id} (${left[0].text}).` : " This phase's steps are all done."} `
        + "Use the game_project tool to work on it; do not recite this unless asked."
      );
    }
  }
  return parts.length > 0 ? parts.join("\n\n").slice(0, 2400) : null;
}

// ---------------------------------------------------------------------------------------------- the Projects screen

export type ProjectCard = {
  folder: string;
  name: string;
  purpose: string;
  stack: string;
  open: Array<{ n: number; text: string }>;
  issues: Array<{ n: number; text: string }>;
  done: Array<{ n: number; text: string }>;
  decisions: Array<{ on: string; text: string }>;
  updated: string;
};

export type GameCard = {
  folder: string;
  game: string;
  engine: string;
  genre: string;
  pitch: string;
  phase: string;
  stepsDone: number;
  stepsTotal: number;
  phases: Array<{ phase: string; done: number; total: number }>;
  next: { id: string; text: string; why: string; test: string } | null;
  decisions: Array<{ on: string; text: string }>;
  updated: string;
};

/** Every project record and game record in the workspace, worked out for drawing. Read-only: changes are made in chat. */
export function projectsOverview(): { projects: ProjectCard[]; games: GameCard[] } {
  const root = path.resolve(workspaceRoot());
  const projects: ProjectCard[] = [];
  for (const name of projectsWithRecords()) {
    const loaded = readProjectRecord(path.join(root, name));
    if (!loaded.ok) continue;
    const record = loaded.record;
    const slim = (items: typeof record.open) => items.map((item) => ({ n: item.n, text: item.text }));
    projects.push({
      folder: name, name: record.name, purpose: record.purpose, stack: record.stack,
      open: slim(record.open), issues: slim(record.issues), done: slim(record.done.slice(-20)), decisions: record.decisions.slice(-20), updated: record.updated
    });
  }
  const games: GameCard[] = [];
  for (const folder of gameFolders()) {
    const loaded = readRecord(path.join(root, folder));
    if (!loaded.ok) continue;
    const record = loaded.record;
    const next = gameSteps.find((step) => step.phase === record.phase && !isDone(record, step.id)) ?? null;
    games.push({
      folder, game: record.game, engine: record.engine, genre: record.genre, pitch: record.pitch, phase: record.phase,
      stepsDone: record.done.length, stepsTotal: gameSteps.length,
      phases: gamePhases.map((phase) => {
        const steps = gameSteps.filter((step) => step.phase === phase);
        return { phase, done: steps.filter((step) => isDone(record, step.id)).length, total: steps.length };
      }),
      next: next ? { id: next.id, text: next.text, why: next.why, test: next.test } : null,
      decisions: record.decisions.slice(-20), updated: record.updated
    });
  }
  projects.sort((a, b) => b.updated.localeCompare(a.updated));
  games.sort((a, b) => b.updated.localeCompare(a.updated));
  return { projects, games };
}
