import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { evictableKey } from "./storeEviction.js";

// The person's own professional-development records behind the growth tools: goals with their
// milestones and check-ins, flashcards for what they are learning, and a career log of skills and
// achievements to draw on for a review or a resume. One book per session or account, scoped like the
// to-do list, so one caller cannot read another's. Dates are calendar days, "YYYY-MM-DD".

export type Milestone = { text: string; done: boolean };
export type Goal = {
  id: string;
  title: string;
  why?: string;
  category?: string;
  targetOn?: string;
  createdOn: string;
  status: "active" | "done" | "dropped";
  /** 0 to 100. */
  progress: number;
  milestones: Milestone[];
  checkins: Array<{ on: string; note: string }>;
};

export type Card = {
  id: string;
  deck: string;
  front: string;
  back: string;
  /** Leitner box, 1 (new or forgotten) to 5 (known well); how far off it is next shown. */
  box: number;
  dueOn: string;
  reps: number;
  lapses: number;
  createdOn: string;
};

export type Achievement = { id: string; on: string; text: string; impact?: string; skill?: string };
export type Skill = { name: string; /** 1 (learning) to 5 (expert). */ level: number; notes?: string; updatedOn: string };

export type GrowthBook = {
  goals: Goal[];
  cards: Card[];
  achievements: Achievement[];
  skills: Skill[];
  nextGoal: number;
  nextCard: number;
};

export const emptyGrowth = (): GrowthBook => ({ goals: [], cards: [], achievements: [], skills: [], nextGoal: 1, nextCard: 1 });

/** Caps so an unauthenticated caller cannot grow storage without bound. */
export const maxRecordsPerKind = 5000;
export const maxTrackedGrowthSessions = 500;

const booksBySession = new Map<string, GrowthBook>();
const growthFilePath = process.env.ASSIST_GROWTH_FILE ?? dataFile("assist-growth.json");
let loaded = false;
let persistenceEnabled = process.env.ASSIST_GROWTH_PERSIST !== "off";

type PersistedShape = { version: 1; sessions: Array<{ key: string; book: GrowthBook }> };

const objects = (list: unknown): Array<Record<string, unknown>> =>
  Array.isArray(list) ? list.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : [];

/** A book read back from disk, with anything not the right shape dropped rather than trusted. */
function sanitize(value: unknown): GrowthBook | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<GrowthBook>;
  const book = emptyGrowth();
  book.goals = (objects(raw.goals).filter((g) => typeof g.id === "string" && typeof g.title === "string" && Array.isArray(g.milestones)) as unknown as Goal[])
    .map((goal) => ({ ...goal, checkins: Array.isArray(goal.checkins) ? goal.checkins : [] }));
  book.cards = objects(raw.cards).filter(
    (c) => typeof c.id === "string" && typeof c.front === "string" && typeof c.back === "string" && typeof c.dueOn === "string" && Number.isInteger(c.box)
  ) as unknown as Card[];
  book.achievements = objects(raw.achievements).filter((a) => typeof a.id === "string" && typeof a.text === "string" && typeof a.on === "string") as unknown as Achievement[];
  book.skills = objects(raw.skills).filter((s) => typeof s.name === "string" && Number.isInteger(s.level)) as unknown as Skill[];
  if (Number.isInteger(raw.nextGoal) && (raw.nextGoal as number) > 0) book.nextGoal = raw.nextGoal as number;
  if (Number.isInteger(raw.nextCard) && (raw.nextCard as number) > 0) book.nextCard = raw.nextCard as number;
  return book;
}

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(growthFilePath)) return;
  try {
    const parsed = readProtectedJsonFile(growthFilePath) as Partial<PersistedShape>;
    if (!Array.isArray(parsed.sessions)) return;
    for (const session of parsed.sessions) {
      if (!session || typeof session.key !== "string") continue;
      const book = sanitize(session.book);
      if (book) booksBySession.set(session.key, book);
    }
  } catch {
    // A corrupt file must never take the API down; start clean instead.
  }
}

function saveToDisk(): void {
  if (!persistenceEnabled) return;
  try {
    const payload: PersistedShape = { version: 1, sessions: [...booksBySession.entries()].map(([key, book]) => ({ key, book })) };
    mkdirSync(path.dirname(growthFilePath), { recursive: true });
    // Temp file then rename, so a crash mid-write cannot truncate the store.
    const tempPath = `${growthFilePath}.tmp`;
    assertProtectedJsonWritable(growthFilePath);
    writeProtectedJsonFile(tempPath, payload);
    renameSync(tempPath, growthFilePath);
    recordPersistSuccess("the growth records");
  } catch (error) {
    // Losing durability is bad; taking the request down with it is worse. Reported, not swallowed.
    recordPersistFailure("the growth records", error);
  }
}

/** A copy of the caller's book, so a change that fails halfway leaves the stored one as it was. */
export function readGrowth(sessionKey: string): GrowthBook {
  loadFromDisk();
  return structuredClone(booksBySession.get(sessionKey) ?? emptyGrowth());
}

export function writeGrowth(sessionKey: string, book: GrowthBook): void {
  loadFromDisk();
  const trimmed: GrowthBook = {
    ...book,
    goals: book.goals.slice(-maxRecordsPerKind),
    cards: book.cards.slice(-maxRecordsPerKind),
    achievements: book.achievements.slice(-maxRecordsPerKind),
    skills: book.skills.slice(-maxRecordsPerKind)
  };
  booksBySession.delete(sessionKey);
  booksBySession.set(sessionKey, trimmed);
  // Insertion-ordered map: the least recent anonymous session goes; an account's never does (storeEviction.ts).
  while (booksBySession.size > maxTrackedGrowthSessions) {
    const oldest = evictableKey(booksBySession.keys());
    if (oldest === undefined) break;
    booksBySession.delete(oldest);
  }
  saveToDisk();
}

/** How many records of any kind a book holds, for the privacy screen's "what is kept for you". */
export function countGrowthRecords(sessionKey: string): number {
  const book = readGrowth(sessionKey);
  return book.goals.length + book.cards.length + book.achievements.length + book.skills.length;
}

export function resetGrowth(sessionKey?: string): void {
  loadFromDisk();
  if (sessionKey) booksBySession.delete(sessionKey);
  else booksBySession.clear();
  saveToDisk();
}

export function setGrowthPersistence(enabled: boolean): void {
  persistenceEnabled = enabled;
}

/** Forget what was loaded, so a test can read the file again. */
export function reloadGrowthForTests(): void {
  booksBySession.clear();
  loaded = false;
}
