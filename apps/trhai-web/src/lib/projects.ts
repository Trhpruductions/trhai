// What the Projects screen shows: the record kept in each project's folder and the games in progress. Worked out by
// the service (projectRecordRecall.ts there) from the files themselves; nothing here estimates or invents.

export type ProjectLine = { n: number; text: string };
export type ProjectCard = {
  folder: string; name: string; purpose: string; stack: string;
  open: ProjectLine[]; issues: ProjectLine[]; done: ProjectLine[]; decisions: Array<{ on: string; text: string }>; updated: string;
};
export type GamePhaseProgress = { phase: string; done: number; total: number };
export type GameCard = {
  folder: string; game: string; engine: string; genre: string; pitch: string; phase: string;
  stepsDone: number; stepsTotal: number; phases: GamePhaseProgress[];
  next: { id: string; text: string; why: string; test: string } | null;
  decisions: Array<{ on: string; text: string }>; updated: string;
};
export type ProjectsOverview = { projects: ProjectCard[]; games: GameCard[] };

/** A share from 0 to 100 for a bar: nothing done is 0, everything done is 100, and a total of 0 is 0 rather than a division. */
export function share(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

/** "Moon Miner is in the design phase: 4 of 21 steps done." */
export function gameLine(game: GameCard): string {
  return `${game.game} is in the ${game.phase} phase: ${game.stepsDone} of ${game.stepsTotal} ${game.stepsTotal === 1 ? "step" : "steps"} done.`;
}

/** The day a record was last changed, as "2026-12-10", or "" when there is none. */
export function dayOfUpdate(updated: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(updated) ? updated.slice(0, 10) : "";
}
