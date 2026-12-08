import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { extractMemoryCandidates, suppressDuplicateMemories, type MemoryCandidate } from "./memoryExtraction.js";
import { factTokens, fingerprintFact, normalizeFact, statesFingerprint, subjectOf, type FactFingerprint } from "./factWording.js";
import { dataFile } from "./dataDirectory.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { evictableKey } from "./storeEviction.js";
import {
  builtInMemoryCategories, cleanMemoryCategory, knownMemoryCategory, maxOwnMemoryCategories, orderMemoryCategories,
  placeMemory, sameMemoryCategory
} from "./memoryCategories.js";

// Memory for the `/v1/assist` endpoint.
//
// `/v1/assist` is the only endpoint the web client calls and it has no workspace
// concept, so memories are held per session key rather than per workspace. This is
// intentionally a separate store from the workspace-scoped one in v1Memory.ts: that
// store is reachable only through authenticated workspace routes, and quietly
// writing anonymous memories into it would cross a permission boundary.

export type StoredMemory = {
  id: string;
  title: string;
  body: string;
  kind: MemoryCandidate["kind"];
  confidence: number;
  rule: string;
  createdAt: string;
  /** Pinned entries rank first in retrieval and are never evicted. */
  pinned: boolean;
  /** Set when the user renames the entry, so extraction never overwrites intent. */
  editedAt?: string;
  /**
   * The category the person filed it under (memoryCategories.ts); an empty string when they took it
   * out of every category. Absent on a memory nobody has filed: that one is placed by its own words
   * each time it is listed, so memories from before categories existed need no rewriting.
   */
  category?: string;
  /**
   * Set on a listed memory that is in the archive: past the cap, the oldest unpinned memories move
   * there instead of being deleted. Never stored; touching one (pin, rename, file) brings it back.
   */
  archived?: boolean;
};

/** A memory as the Memory screen lists it: with the category it is under, and whether the person put it there. */
export type FiledMemory = StoredMemory & { category: string; filedByYou: boolean };

export type MemoryAuditAction = "recorded" | "pinned" | "unpinned" | "relabeled" | "filed" | "forgotten" | "cleared";

export type MemoryAuditEntry = {
  id: string;
  sessionKey: string;
  memoryId: string | null;
  action: MemoryAuditAction;
  detail: string;
  createdAt: string;
};

/**
 * How many memories a session keeps in the live store, which every reply ranks (server.ts). It was
 * 50, and the 51st fact quietly deleted the oldest: a person's name, told on the first day, was gone
 * by the second week. 2,000 is years of facts for one person. Past it nothing is deleted any more:
 * the oldest unpinned move to the archive (the owner, 2026-12-08: "remember everything"), which
 * listing, search and "what do you know about me" still read.
 */
export const maxMemoriesPerSession = memoryCapFromEnvironment();

/**
 * 2,000, unless a test asks for fewer (ASSIST_MEMORY_CAP): the archive's tests need a session past the
 * cap, and 2,000 saves of an encrypted file took four minutes of the suite.
 */
function memoryCapFromEnvironment(): number {
  const asked = Number(process.env.ASSIST_MEMORY_CAP);
  return Number.isInteger(asked) && asked > 0 ? asked : 2000;
}
/** How many memories are fed back into a single reply. */
export const memoryRetrievalLimit = 5;
/** The endpoint is unauthenticated, so session count is capped too. */
export const maxTrackedSessions = 500;

/** E4-S2: control actions are auditable. Capped so it cannot grow without bound. */
export const maxAuditEntries = 500;

// Insertion-ordered, so evicting the first key drops the least recently created.
const memoriesBySession = new Map<string, StoredMemory[]>();
/** The categories each person made themselves, as they wrote them. The built-in three are not kept here. */
const ownCategoriesBySession = new Map<string, string[]>();
const auditLog: MemoryAuditEntry[] = [];

// ---------------------------------------------------------------------------
// Persistence
//
// Memory that vanishes on restart is not memory. State is mirrored to a JSON
// file using only the standard library — no database and no new dependency.
// Writes go through a temp file and a rename so a crash mid-write cannot leave
// a truncated file behind.
// ---------------------------------------------------------------------------

const memoryFilePath = process.env.ASSIST_MEMORY_FILE
  ?? dataFile("assist-memory.json");

let loaded = false;
/** Disabled in tests that assert in-memory behaviour without touching disk. */
const persistenceEnabled = process.env.ASSIST_MEMORY_PERSIST !== "off";

/**
 * The archive: memories past the live store's cap, and those of a session moved out to make room
 * for others. Its own file, written only when it changes, so the live file every save rewrites
 * stays the size it was. Encrypted like it.
 */
const archiveFilePath = process.env.ASSIST_MEMORY_ARCHIVE_FILE
  ?? path.join(path.dirname(memoryFilePath), "assist-memory-archive.json");
const archivedBySession = new Map<string, StoredMemory[]>();

type PersistedShape = {
  version: 1;
  sessions: Array<{ key: string; memories: StoredMemory[] }>;
  audit: MemoryAuditEntry[];
  /**
   * What each session has asked to forget; see forgottenBySession. Absent in older files, and
   * in files before KNOWN_ISSUES #17 the facts are their words, which are fingerprinted on load.
   */
  forgotten?: Array<{ key: string; facts: Array<FactFingerprint | string> }>;
  /** The salt of this copy's fingerprints. */
  forgottenSalt?: string;
  /** The categories each person made (TASKS P3-1). Absent in files from before categories. */
  categories?: Array<{ key: string; names: string[] }>;
};

/** A fingerprint as read from the file: every field the right type. */
function isFingerprint(value: unknown): value is FactFingerprint {
  const entry = value as FactFingerprint | null;
  return Boolean(entry) && typeof entry === "object" && typeof entry!.salt === "string" && typeof entry!.whole === "string"
    && typeof entry!.words === "number" && (entry!.subject === null || typeof entry!.subject === "string")
    && typeof entry!.subjectWords === "number";
}

/** What a record of a forgotten memory says: that it was forgotten, never what it said (KNOWN_ISSUES #17). */
const forgottenDetail = "A memory was forgotten; what it said is not kept.";
const correctedDetail = "Replaced by a correction; what it said is not kept.";

function isStoredMemory(value: unknown): value is StoredMemory {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<StoredMemory>;
  return typeof entry.id === "string"
    && typeof entry.title === "string"
    && typeof entry.body === "string"
    && typeof entry.createdAt === "string";
}

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  loadArchive();
  if (!persistenceEnabled || !existsSync(memoryFilePath)) return;

  try {
    const parsed = readProtectedJsonFile(memoryFilePath) as Partial<PersistedShape>;
    if (!Array.isArray(parsed.sessions)) return;

    for (const session of parsed.sessions) {
      if (!session || typeof session.key !== "string" || !Array.isArray(session.memories)) continue;
      // Stored data is only as trustworthy as the file; drop anything malformed
      // rather than letting a hand-edited file crash retrieval later.
      const memories = session.memories.filter(isStoredMemory).map((entry) => {
        const { category, ...rest } = entry;
        return { ...rest, pinned: Boolean(entry.pinned), ...(typeof category === "string" ? { category: cleanMemoryCategory(category) } : {}) };
      });
      if (memories.length) memoriesBySession.set(session.key, memories);
    }

    if (Array.isArray(parsed.categories)) {
      for (const entry of parsed.categories) {
        if (!entry || typeof entry.key !== "string" || !Array.isArray(entry.names)) continue;
        const names: string[] = [];
        for (const name of entry.names.map(cleanMemoryCategory)) {
          if (name && !knownMemoryCategory(name, builtInMemoryCategories) && !knownMemoryCategory(name, names)) names.push(name);
        }
        if (names.length) ownCategoriesBySession.set(entry.key, names.slice(0, maxOwnMemoryCategories));
      }
    }

    if (typeof parsed.forgottenSalt === "string" && parsed.forgottenSalt) forgottenSalt = parsed.forgottenSalt;
    let hadWords = false;
    if (Array.isArray(parsed.forgotten)) {
      for (const entry of parsed.forgotten) {
        if (!entry || typeof entry.key !== "string" || !Array.isArray(entry.facts)) continue;
        // A file from before the fingerprints holds the facts' words: fingerprinted here, and the
        // file is written again below without them.
        const facts = entry.facts.flatMap((fact): FactFingerprint[] => {
          if (isFingerprint(fact)) return [fact];
          if (typeof fact !== "string" || !fact.trim()) return [];
          hadWords = true;
          const print = fingerprintFact(fact, saltForForgotten());
          return print ? [print] : [];
        });
        if (facts.length) forgottenBySession.set(entry.key, facts.slice(-maxForgottenPerSession));
      }
    }

    if (Array.isArray(parsed.audit)) {
      auditLog.push(...parsed.audit.filter((entry): entry is MemoryAuditEntry =>
        Boolean(entry) && typeof entry === "object" && typeof (entry as MemoryAuditEntry).id === "string"));
      // Records of forgotten memories written before KNOWN_ISSUES #17 carry the memory's words.
      for (const entry of auditLog) {
        if (entry.action !== "forgotten" || entry.detail === forgottenDetail || entry.detail === correctedDetail) continue;
        entry.detail = entry.detail.startsWith("Replaced by a correction") ? correctedDetail : forgottenDetail;
        hadWords = true;
      }
    }
    // Written again at once, so the words are gone from the file and not only from memory.
    if (hadWords) saveToDisk();
  } catch {
    // A corrupt file must never take the API down; start clean instead.
  }
}

/**
 * The last time persisting failed, and why. Null when the last write worked.
 *
 * Exists because the alternative was worse: this used to swallow every error
 * with no trace at all, so a machine that had silently stopped saving looked
 * exactly like one that was working. A save that fails must still not take
 * the request down — but it must be knowable.
 */
let lastPersistError: string | null = null;

export function memoryPersistenceError(): string | null {
  return lastPersistError;
}

/**
 * How many times to attempt the atomic rename.
 *
 * On Windows a rename over an existing file fails with EPERM or EBUSY while
 * anything else holds a handle on the target — a virus scanner, the indexer,
 * or another process reading it. It is transient and clears in milliseconds.
 * Caught as a genuinely intermittent test failure under the parallel load of
 * the full workspace suite: memory held a pinned flag that disk did not,
 * because the write had quietly failed and nothing said so.
 */
const persistAttempts = 3;

function saveToDisk(): void {
  if (!persistenceEnabled) return;

  const payload: PersistedShape = {
    version: 1,
    sessions: [...memoriesBySession.entries()].map(([key, memories]) => ({ key, memories })),
    audit: auditLog,
    forgotten: [...forgottenBySession.entries()].map(([key, facts]) => ({ key, facts })),
    ...(forgottenSalt ? { forgottenSalt } : {}),
    ...(ownCategoriesBySession.size > 0 ? { categories: [...ownCategoriesBySession.entries()].map(([key, names]) => ({ key, names })) } : {})
  };
  const tempPath = `${memoryFilePath}.tmp`;

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= persistAttempts; attempt += 1) {
    try {
      mkdirSync(path.dirname(memoryFilePath), { recursive: true });
      assertProtectedJsonWritable(memoryFilePath);
      writeProtectedJsonFile(tempPath, payload);
      renameSync(tempPath, memoryFilePath);
      lastPersistError = null;
      return;
    } catch (error) {
      lastError = error;
      // Deliberately a spin rather than a timer: this function is synchronous
      // and every caller depends on the write having happened by the time it
      // returns. A few milliseconds is enough for a transient lock to clear,
      // and this path is rare.
      const until = Date.now() + attempt * 5;
      while (Date.now() < until) { /* brief backoff */ }
    }
  }

  // Still not the place to throw — losing durability is bad, taking the
  // request down with it is worse. But it is recorded and said out loud,
  // rather than vanishing.
  lastPersistError = lastError instanceof Error ? lastError.message : String(lastError);
  console.error(`assist memory could not be saved after ${persistAttempts} attempts: ${lastPersistError}`);

  // A half-written temp file left behind would be the next reader's problem.
  try { rmSync(tempPath, { force: true }); } catch { /* nothing more to do */ }
}

function recordAudit(
  sessionKey: string,
  memoryId: string | null,
  action: MemoryAuditAction,
  detail: string
): void {
  auditLog.push({
    id: globalThis.crypto.randomUUID(),
    sessionKey,
    memoryId,
    action,
    detail,
    createdAt: new Date().toISOString()
  });

  if (auditLog.length > maxAuditEntries) {
    auditLog.splice(0, auditLog.length - maxAuditEntries);
  }
}

/** Newest first. Scoped to a session when a key is given. */
export function getMemoryAudit(sessionKey?: string, limit = 50): MemoryAuditEntry[] {
  loadFromDisk();
  const scoped = sessionKey ? auditLog.filter((entry) => entry.sessionKey === sessionKey) : auditLog;
  return scoped.slice(-limit).reverse();
}

function evictOldestSessionIfNeeded(): void {
  // The oldest anonymous key leaves the live store; an account's never does (storeEviction.ts).
  // Its memories are archived, not deleted.
  while (memoriesBySession.size > maxTrackedSessions) {
    const oldestKey = evictableKey(memoriesBySession.keys());
    if (oldestKey === undefined) {
      return;
    }
    archiveMemories(oldestKey, memoriesBySession.get(oldestKey) ?? []);
    memoriesBySession.delete(oldestKey);
    forgottenBySession.delete(oldestKey);
    ownCategoriesBySession.delete(oldestKey);
  }
}

/**
 * Extract memories from a message and persist the ones that are actually new.
 * Returns only what was written, so callers can report real counts.
 */
export function recordMemoriesFromMessage(sessionKey: string, message: string): StoredMemory[] {
  loadFromDisk();

  // A correction is a fact with a lead-in, and it replaces what it corrects.
  //
  // "remember that my api port is 8080", then "actually correction: my api
  // port is 9090", then "what is my api port?" answered 8080. The correction
  // matched no extraction rule - it does not open with "remember" and is not
  // a preference or a convention - so it was absorbed with "Got it." and
  // never written. The user had corrected the assistant in plain words and
  // been ignored for it. With the lead-in stripped it is read as an explicit
  // fact, and any stored memory sharing its subject ("my api port") is
  // superseded rather than kept alongside as a contradiction.
  const corrected = correctionRemainder(message);
  const candidates = extractMemoryCandidates(corrected === null ? message : `remember that ${corrected}`);
  if (candidates.length === 0) {
    return [];
  }

  if (corrected !== null) {
    const subjects = candidates
      .map((candidate) => subjectOf(candidate.body))
      .filter((subject): subject is string => subject !== null);
    const current = memoriesBySession.get(sessionKey) ?? [];
    const superseded = current.filter((entry) => subjects.includes(subjectOf(entry.body) ?? ""));
    if (superseded.length > 0) {
      memoriesBySession.set(sessionKey, current.filter((entry) => !superseded.includes(entry)));
      for (const old of superseded) {
        recordAudit(sessionKey, old.id, "forgotten", correctedDetail);
      }
    }
    // An archived value of the same subject is the old one too.
    for (const old of removeArchived(sessionKey, (entry) => subjects.includes(subjectOf(entry.body) ?? ""))) {
      recordAudit(sessionKey, old.id, "forgotten", correctedDetail);
    }
  }

  // Said again, an archived fact comes back to the live store rather than being kept twice.
  restoreArchived(sessionKey, (entry) => candidates.some((candidate) => normalizeFact(candidate.body) === normalizeFact(entry.body)));
  const existing = memoriesBySession.get(sessionKey) ?? [];
  const fresh = suppressDuplicateMemories(candidates, existing.map((entry) => entry.body));
  if (fresh.length === 0) {
    return [];
  }

  const now = new Date().toISOString();
  const stored: StoredMemory[] = fresh.map((candidate) => ({
    id: globalThis.crypto.randomUUID(),
    title: candidate.title,
    body: candidate.body,
    kind: candidate.kind,
    confidence: candidate.confidence,
    rule: candidate.rule,
    createdAt: now,
    pinned: false
  }));

  memoriesBySession.set(sessionKey, capAndArchive(sessionKey, [...existing, ...stored]));
  unforget(sessionKey, stored.map((entry) => entry.body));
  evictOldestSessionIfNeeded();

  for (const entry of stored) {
    recordAudit(sessionKey, entry.id, "recorded", `Recorded via ${entry.rule}: ${entry.title}`);
  }

  saveToDisk();
  return stored;
}

const correctionLeads = [
  "actually correction:", "actually correction,", "correction:", "correction,", "correction -",
  "actually,", "actually:", "actually ", "no,", "no -", "no:", "that's wrong,", "that's wrong:",
  "thats wrong,", "that is wrong,", "update:", "update -", "scratch that,", "scratch that:",
  "scratch that -", "i meant "
];

/** The fact after a correction lead-in, or null when the message is not one. */
function correctionRemainder(message: string): string | null {
  const lower = message.trim().toLowerCase();
  for (const lead of correctionLeads) {
    if (lower.startsWith(lead)) {
      const rest = message.trim().slice(lead.length).trim().replace(/^[:,\-]+\s*/, "").trim();
      // Only a remainder that states something is a correction. "no, keep
      // it" - the answer to an offer to delete a memory - opens with the
      // same "no," and was saved as the memory "keep it". A fact gives a
      // subject a value; an answer does not.
      return rest.length > 0 && subjectOf(rest) !== null ? rest : null;
    }
  }
  return null;
}

/** Why a single explicit save wrote nothing, or that it wrote something. */
export type SaveOutcome =
  | { status: "saved"; memory: StoredMemory }
  | { status: "duplicate" }
  | { status: "empty" };

/**
 * Save one fact stated directly (the "remember" tool), distinguishing why a
 * zero-write outcome happened.
 *
 * recordMemoriesFromMessage collapses both zero-write cases to `[]`, which is
 * the right contract for its own caller — nothing there depends on knowing
 * why. It is the wrong contract for a tool reporting back to a model: a
 * remember call on a fact that is already saved is not a failure, and telling
 * the model "the save did not go through" for it is untrue. That happened
 * live — told a fact was already saved and told explicitly not to save it
 * again, the model called remember on it anyway, and the honest-sounding
 * failure message was in fact wrong.
 */
export function recordSingleMemory(sessionKey: string, fact: string, category?: string): SaveOutcome {
  loadFromDisk();
  // What the words say about themselves first - "I prefer...", "never...",
  // "my name is..." - so a preference told on purpose is still filed as a
  // preference. Only when no rule recognises them does the plain "remember
  // that" rule take them, as a fact.
  const specific = extractMemoryCandidates(fact);
  const candidates = specific.length > 0 ? specific : extractMemoryCandidates(`remember that ${fact}`);
  // A defensive fallback rather than a path exercised today: the
  // explicit-remember rule matches almost anything once it is framed as
  // "remember that X", and the only real caller (the remember tool) already
  // rejects a blank fact before this is reached. Kept in case that changes.
  if (candidates.length === 0) return { status: "empty" };

  const existing = memoriesBySession.get(sessionKey) ?? [];
  const fresh = suppressDuplicateMemories(candidates, existing.map((entry) => entry.body));
  if (fresh.length === 0) return { status: "duplicate" };

  const now = new Date().toISOString();
  const stored: StoredMemory = {
    id: globalThis.crypto.randomUUID(),
    title: fresh[0].title,
    body: fresh[0].body,
    kind: fresh[0].kind,
    confidence: fresh[0].confidence,
    rule: fresh[0].rule,
    createdAt: now,
    pinned: false
  };
  // Filed as it is saved, when the person chose where it goes (the Memory screen's own form).
  const chosen = cleanMemoryCategory(category);
  if (chosen) {
    const filedUnder = knownMemoryCategory(chosen, listMemoryCategories(sessionKey)) ?? (addMemoryCategory(sessionKey, chosen).status === "added" ? chosen : null);
    if (filedUnder) stored.category = filedUnder;
  }

  memoriesBySession.set(sessionKey, capAndArchive(sessionKey, [...existing, stored]));
  unforget(sessionKey, [stored.body]);
  evictOldestSessionIfNeeded();
  recordAudit(sessionKey, stored.id, "recorded", `Recorded via ${stored.rule}: ${stored.title}`);
  saveToDisk();

  return { status: "saved", memory: stored };
}

/**
 * Trim to the cap by dropping the oldest *unpinned* entries. Pinning is an explicit
 * user instruction to keep something, so eviction must never override it.
 */
export function applyCap<T extends { pinned: boolean }>(entries: T[]): T[] {
  return splitAtCap(entries).kept;
}

/** What stays under the cap, and what goes over it (oldest unpinned first). */
export function splitAtCap<T extends { pinned: boolean }>(entries: T[]): { kept: T[]; over: T[] } {
  if (entries.length <= maxMemoriesPerSession) {
    return { kept: entries, over: [] };
  }

  const result = [...entries];
  const over: T[] = [];
  let overflow = result.length - maxMemoriesPerSession;

  for (let index = 0; index < result.length && overflow > 0; ) {
    if (result[index].pinned) {
      index += 1;
      continue;
    }
    over.push(...result.splice(index, 1));
    overflow -= 1;
  }

  // If everything is pinned the cap yields to the user's explicit intent.
  return { kept: result, over };
}

/** The live store's share under the cap; what is over it goes to the archive, not away. */
function capAndArchive(sessionKey: string, entries: StoredMemory[]): StoredMemory[] {
  const { kept, over } = splitAtCap(entries);
  archiveMemories(sessionKey, over);
  return kept;
}

// ---------------------------------------------------------------------------
// The archive
// ---------------------------------------------------------------------------

function loadArchive(): void {
  if (!persistenceEnabled || !existsSync(archiveFilePath)) return;
  try {
    const parsed = readProtectedJsonFile(archiveFilePath) as { sessions?: Array<{ key?: unknown; memories?: unknown }> };
    for (const session of parsed.sessions ?? []) {
      if (typeof session?.key !== "string" || !Array.isArray(session.memories)) continue;
      const memories = session.memories.filter(isStoredMemory).map((entry) => ({ ...entry, pinned: false }));
      if (memories.length) archivedBySession.set(session.key, memories);
    }
  } catch {
    // An unreadable archive must not stop the live store; it is left on disk untouched until written.
  }
}

function saveArchive(): void {
  if (!persistenceEnabled) return;
  const tempPath = `${archiveFilePath}.tmp`;
  try {
    if (archivedBySession.size === 0) {
      rmSync(archiveFilePath, { force: true });
      return;
    }
    mkdirSync(path.dirname(archiveFilePath), { recursive: true });
    assertProtectedJsonWritable(archiveFilePath);
    writeProtectedJsonFile(tempPath, { version: 1, sessions: [...archivedBySession.entries()].map(([key, memories]) => ({ key, memories })) });
    renameSync(tempPath, archiveFilePath);
  } catch (error) {
    lastPersistError = error instanceof Error ? error.message : String(error);
    console.error(`assist memory archive could not be saved: ${lastPersistError}`);
    try { rmSync(tempPath, { force: true }); } catch { /* nothing more to do */ }
  }
}

function archiveMemories(sessionKey: string, memories: StoredMemory[]): void {
  if (!memories.length) return;
  const moved = memories.map(({ archived: _archived, ...entry }) => ({ ...entry, pinned: false }));
  archivedBySession.set(sessionKey, [...(archivedBySession.get(sessionKey) ?? []), ...moved]);
  saveArchive();
}

/** Takes archived memories out (for good, unless the caller puts them back). */
function removeArchived(sessionKey: string, which: (entry: StoredMemory) => boolean): StoredMemory[] {
  const archived = archivedBySession.get(sessionKey);
  if (!archived) return [];
  const removed = archived.filter(which);
  if (!removed.length) return [];
  const left = archived.filter((entry) => !removed.includes(entry));
  if (left.length) archivedBySession.set(sessionKey, left);
  else archivedBySession.delete(sessionKey);
  saveArchive();
  return removed;
}

/** Brings archived memories back to the live store, as the newest, so the cap does not take them straight back. */
function restoreArchived(sessionKey: string, which: (entry: StoredMemory) => boolean): StoredMemory[] {
  const restored = removeArchived(sessionKey, which);
  if (restored.length) memoriesBySession.set(sessionKey, capAndArchive(sessionKey, [...(memoriesBySession.get(sessionKey) ?? []), ...restored]));
  return restored;
}

/** A memory to change: from the live store, or brought back from the archive to be changed there. */
function liveMemory(sessionKey: string, memoryId: string): StoredMemory | undefined {
  return memoriesBySession.get(sessionKey)?.find((entry) => entry.id === memoryId)
    ?? restoreArchived(sessionKey, (entry) => entry.id === memoryId)[0];
}

/** How many of a session's memories are in the archive. */
export function archivedMemoryCount(sessionKey: string): number {
  loadFromDisk();
  return archivedBySession.get(sessionKey)?.length ?? 0;
}

/**
 * Pinned entries first, then most recent. Recency is the only other signal
 * available — there is no embedding model here to rank by relevance.
 */
export function retrieveSessionMemories(
  sessionKey: string,
  limit: number = memoryRetrievalLimit
): StoredMemory[] {
  loadFromDisk();
  const entries = memoriesBySession.get(sessionKey) ?? [];
  const newestFirst = [...entries].reverse();
  const pinned = newestFirst.filter((entry) => entry.pinned);
  const unpinned = newestFirst.filter((entry) => !entry.pinned);
  return [...pinned, ...unpinned].slice(0, limit);
}

/**
 * Newest first, for the memory controls UI, search and "what do you know about me": the live store,
 * then the archive (marked archived), so nothing kept is out of reach.
 */
export function listSessionMemories(sessionKey: string): StoredMemory[] {
  loadFromDisk();
  const entries = memoriesBySession.get(sessionKey) ?? [];
  const newestFirst = [...entries].reverse();
  const pinned = newestFirst.filter((entry) => entry.pinned);
  const unpinned = newestFirst.filter((entry) => !entry.pinned);
  const archived = [...(archivedBySession.get(sessionKey) ?? [])].reverse().map((entry) => ({ ...entry, archived: true }));
  return [...pinned, ...unpinned, ...archived];
}

export function setMemoryPinned(sessionKey: string, memoryId: string, pinned: boolean): StoredMemory | null {
  loadFromDisk();
  const target = liveMemory(sessionKey, memoryId);
  if (!target) {
    return null;
  }

  target.pinned = pinned;
  recordAudit(sessionKey, memoryId, pinned ? "pinned" : "unpinned", target.title);
  saveToDisk();
  return target;
}

export const maxMemoryTitleLength = 120;

export function relabelMemory(sessionKey: string, memoryId: string, title: string): StoredMemory | null {
  loadFromDisk();
  const trimmed = title.trim();
  if (!trimmed) {
    return null;
  }
  const target = liveMemory(sessionKey, memoryId);
  if (!target) {
    return null;
  }

  const previous = target.title;
  target.title = trimmed.slice(0, maxMemoryTitleLength);
  target.editedAt = new Date().toISOString();
  recordAudit(sessionKey, memoryId, "relabeled", `"${previous}" -> "${target.title}"`);
  saveToDisk();
  return target;
}

// ---------------------------------------------------------------------------
// Categories (TASKS P3-1; the naming and placing rules are memoryCategories.ts)
// ---------------------------------------------------------------------------

/** Every category this person can file under: the built-in three, then their own. */
export function listMemoryCategories(sessionKey: string): string[] {
  loadFromDisk();
  return orderMemoryCategories(ownCategoriesBySession.get(sessionKey) ?? []);
}

/** Only the categories this person made, as they wrote them: theirs to take in an export. */
export function listOwnMemoryCategories(sessionKey: string): string[] {
  loadFromDisk();
  return [...(ownCategoriesBySession.get(sessionKey) ?? [])];
}

export type AddCategoryOutcome =
  | { status: "added"; name: string }
  | { status: "exists"; name: string }
  | { status: "invalid" }
  | { status: "full" };

/** Make a category of the person's own. One that is already there (in any case) is left as it is written. */
export function addMemoryCategory(sessionKey: string, name: string): AddCategoryOutcome {
  loadFromDisk();
  const cleaned = cleanMemoryCategory(name);
  if (!cleaned) return { status: "invalid" };
  const already = knownMemoryCategory(cleaned, listMemoryCategories(sessionKey));
  if (already) return { status: "exists", name: already };
  const own = ownCategoriesBySession.get(sessionKey) ?? [];
  if (own.length >= maxOwnMemoryCategories) return { status: "full" };
  ownCategoriesBySession.set(sessionKey, [...own, cleaned]);
  // The endpoint is unauthenticated: the keys kept here are capped the way the memories' are.
  while (ownCategoriesBySession.size > maxTrackedSessions) {
    const oldestKey = evictableKey([...ownCategoriesBySession.keys()].filter((key) => key !== sessionKey));
    if (oldestKey === undefined) break;
    ownCategoriesBySession.delete(oldestKey);
  }
  saveToDisk();
  return { status: "added", name: cleaned };
}

/**
 * Take away a category the person made. No memory is removed: the ones filed under it go back to
 * being placed by their own words. The built-in three cannot be taken away. True when it was there.
 */
export function removeMemoryCategory(sessionKey: string, name: string): boolean {
  loadFromDisk();
  const own = ownCategoriesBySession.get(sessionKey) ?? [];
  const target = knownMemoryCategory(cleanMemoryCategory(name), own);
  if (!target) return false;
  const left = own.filter((entry) => entry !== target);
  if (left.length) ownCategoriesBySession.set(sessionKey, left);
  else ownCategoriesBySession.delete(sessionKey);
  for (const entry of memoriesBySession.get(sessionKey) ?? []) {
    if (entry.category !== undefined && sameMemoryCategory(entry.category, target)) delete entry.category;
  }
  saveToDisk();
  return true;
}

/**
 * File a memory under a category, or (with null or an empty name) take it out of every category.
 * A name that is not yet a category becomes one of the person's own. Null when there is no such
 * memory, or the name is a new one and they already have as many categories as are kept.
 */
export function setMemoryCategory(sessionKey: string, memoryId: string, name: string | null): StoredMemory | null {
  loadFromDisk();
  const target = liveMemory(sessionKey, memoryId);
  if (!target) return null;

  const cleaned = cleanMemoryCategory(name ?? "");
  let filedUnder = "";
  if (cleaned) {
    const known = knownMemoryCategory(cleaned, listMemoryCategories(sessionKey));
    if (known) filedUnder = known;
    else {
      const added = addMemoryCategory(sessionKey, cleaned);
      if (added.status !== "added") return null;
      filedUnder = added.name;
    }
  }
  target.category = filedUnder;
  recordAudit(sessionKey, memoryId, "filed", filedUnder ? `${target.title} - under ${filedUnder}` : `${target.title} - out of every category`);
  saveToDisk();
  return target;
}

/** Newest first, pinned first, each with the category it is under: the one chosen for it, or else where its own words place it. */
export function listFiledMemories(sessionKey: string): FiledMemory[] {
  const own = ownCategoriesBySession.get(sessionKey) ?? [];
  return listSessionMemories(sessionKey).map((entry) => ({
    ...entry,
    category: entry.category ?? placeMemory(entry, own),
    filedByYou: entry.category !== undefined
  }));
}

/**
 * What each session has asked to forget, oldest first.
 *
 * Kept because deleting the memory was not the whole of forgetting it. The
 * composer answers from the transcript when nothing saved matches, and the
 * transcript still holds the sentence the memory was made from - so "forget
 * my api port" deleted the memory, and "what is my api port?" quoted "my api
 * port is 9090" straight back out of the conversation. A fact the user has
 * asked to forget is not quoted from anywhere until they state it again.
 */
const forgottenBySession = new Map<string, FactFingerprint[]>();
const maxForgottenPerSession = 50;
let forgottenSalt: string | null = null;

/** This copy's salt for the fingerprints, made the first time one is needed. */
function saltForForgotten(): string {
  forgottenSalt ??= randomBytes(16).toString("base64url");
  return forgottenSalt;
}

/** Kept as fingerprints, never as the words (see FactFingerprint). */
function recordForgotten(sessionKey: string, bodies: string[]): void {
  const current = forgottenBySession.get(sessionKey) ?? [];
  const prints = bodies.flatMap((body) => {
    const print = fingerprintFact(body, saltForForgotten());
    return print ? [print] : [];
  });
  forgottenBySession.set(sessionKey, [...current, ...prints].slice(-maxForgottenPerSession));
}

/** Stating a fact again is the end of having asked to forget it. */
function unforget(sessionKey: string, bodies: string[]): void {
  const current = forgottenBySession.get(sessionKey);
  if (!current || current.length === 0) return;

  const restated = (forgotten: FactFingerprint): boolean => bodies.some((body) => {
    if (statesFingerprint(body, forgotten)) return true;
    // The same subject given another way ("my api port = 8080").
    const subject = subjectOf(body);
    if (subject === null || forgotten.subject === null) return false;
    return fingerprintFact(`${factTokens(subject).join(" ")} is x`, forgotten.salt)?.subject === forgotten.subject;
  });
  const remaining = current.filter((forgotten) => !restated(forgotten));

  if (remaining.length === 0) forgottenBySession.delete(sessionKey);
  else forgottenBySession.set(sessionKey, remaining);
}

/** The facts this session has asked to forget and not stated since, as fingerprints. */
export function listForgottenFacts(sessionKey: string): FactFingerprint[] {
  loadFromDisk();
  return [...(forgottenBySession.get(sessionKey) ?? [])];
}

/** Subjects too vague to say two memories are about the same thing: "it is cold", "that is fine". */
const vagueSubjects = new Set(["it", "this", "that", "there", "here", "he", "she", "they", "i", "we", "you", "which", "what", "who"]);

/** A just-written memory and the older ones that give its subject a different value. */
export type MemoryConflict = { fresh: { id: string; body: string }; older: StoredMemory[] };

/**
 * Older memories that say something different about the same subject as one
 * just written (TASKS P3-3).
 *
 * "remember that my api port is 8080", and later "remember that my api port
 * is 9090", kept both: asked the port, the answer depended on which one the
 * retrieval happened to rank first. A correction ("actually, it's 9090")
 * already replaces the old one, because the person said so. A plain second
 * statement may be a change or may be a second value ("my kid's name is
 * Sam", "my kid's name is Alex"), and only the person knows which - so these
 * are found here and asked about, never replaced on a guess.
 */
export function conflictingMemories(sessionKey: string, fresh: Array<{ id: string; body: string }>): MemoryConflict[] {
  loadFromDisk();
  const all = memoriesBySession.get(sessionKey) ?? [];
  const freshIds = new Set(fresh.map((memory) => memory.id));
  const conflicts: MemoryConflict[] = [];
  for (const memory of fresh) {
    const subject = subjectOf(memory.body);
    if (!subject || vagueSubjects.has(subject)) continue;
    const wording = normalizeFact(memory.body);
    const older = all.filter((entry) => !freshIds.has(entry.id)
      && subjectOf(entry.body) === subject
      && normalizeFact(entry.body) !== wording);
    if (older.length > 0) conflicts.push({ fresh: memory, older });
  }
  return conflicts;
}

/**
 * The person said a newer memory replaces an older one: the older goes, the
 * way a correction's does. Not through forgetMemory, which also keeps the old
 * wording as a forgotten fact - and a forgotten fact is matched by its subject,
 * so the new value would be hidden along with the old one.
 */
export function replaceOlderMemory(sessionKey: string, memoryId: string): boolean {
  loadFromDisk();
  const entries = memoriesBySession.get(sessionKey);
  const index = entries?.findIndex((entry) => entry.id === memoryId) ?? -1;
  if (!entries || index === -1) return false;
  entries.splice(index, 1);
  recordAudit(sessionKey, memoryId, "forgotten", correctedDetail);
  saveToDisk();
  return true;
}

/** Deletion takes effect immediately, so the next retrieval cannot return it. */
export function forgetMemory(sessionKey: string, memoryId: string): boolean {
  loadFromDisk();
  const entries = memoriesBySession.get(sessionKey);
  const index = entries?.findIndex((entry) => entry.id === memoryId) ?? -1;
  // Asked to forget, an archived memory goes too: the archive keeps what was not let go of.
  const removed = entries && index !== -1 ? entries.splice(index, 1)[0] : removeArchived(sessionKey, (entry) => entry.id === memoryId)[0];
  if (!removed) {
    return false;
  }

  recordForgotten(sessionKey, [removed.body]);
  recordAudit(sessionKey, memoryId, "forgotten", forgottenDetail);
  saveToDisk();
  return true;
}

export function forgetAllMemories(sessionKey: string): number {
  loadFromDisk();
  const entries = [...(memoriesBySession.get(sessionKey) ?? []), ...removeArchived(sessionKey, () => true)];
  const count = entries.length;
  if (count === 0) {
    return 0;
  }

  recordForgotten(sessionKey, entries.map((entry) => entry.body));
  memoriesBySession.set(sessionKey, []);
  recordAudit(sessionKey, null, "cleared", `Cleared ${count} memories`);
  saveToDisk();
  return count;
}

/**
 * Everything kept for a key, removed for good: its memories, the note of what it
 * asked to forget (fingerprints of deleted memories, so they are not quoted back
 * out of the transcript - erasing the person ends that too), and the
 * record of what was done to its memories. For erasing a person's data
 * (privacy.ts). How many of each there were.
 */
export function eraseSessionMemory(sessionKey: string): { memories: number; forgotten: number; audit: number } {
  loadFromDisk();
  const memories = (memoriesBySession.get(sessionKey)?.length ?? 0) + removeArchived(sessionKey, () => true).length;
  const forgotten = forgottenBySession.get(sessionKey)?.length ?? 0;
  let audit = 0;
  for (let index = auditLog.length - 1; index >= 0; index -= 1) {
    if (auditLog[index].sessionKey === sessionKey) {
      auditLog.splice(index, 1);
      audit += 1;
    }
  }
  const held = memoriesBySession.delete(sessionKey);
  const noted = forgottenBySession.delete(sessionKey);
  // The names a person gave their categories are theirs too.
  const named = ownCategoriesBySession.delete(sessionKey);
  if (held || noted || named || audit > 0) saveToDisk();
  return { memories, forgotten, audit };
}

/**
 * Test seam. Marks state as loaded so a reset is not immediately undone by a
 * lazy read of the file it was meant to clear.
 */
export function resetAssistMemory(sessionKey?: string): void {
  loaded = true;
  auditLog.length = 0;
  if (sessionKey) {
    memoriesBySession.delete(sessionKey);
    forgottenBySession.delete(sessionKey);
    ownCategoriesBySession.delete(sessionKey);
    archivedBySession.delete(sessionKey);
  } else {
    memoriesBySession.clear();
    forgottenBySession.clear();
    ownCategoriesBySession.clear();
    archivedBySession.clear();
  }
  saveArchive();
  saveToDisk();
}

/** Test seam: drop in-process state and re-read the file, simulating a restart. */
export function reloadAssistMemoryFromDisk(): void {
  memoriesBySession.clear();
  archivedBySession.clear();
  forgottenBySession.clear();
  ownCategoriesBySession.clear();
  auditLog.length = 0;
  loaded = false;
  loadFromDisk();
}
