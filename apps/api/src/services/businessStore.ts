import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { evictableKey } from "./storeEviction.js";

// The small business's books behind the business tools: who they deal with, what they have
// quoted and billed, what came in and went out, and the hours they have worked. One book per
// session or account, scoped exactly like the to-do list and the calendar, so one caller cannot
// read another's.
//
// Money is held in whole cents, never as a float, so a total of three prices adds up to the
// cent every time. Dates are the person's own calendar days, "YYYY-MM-DD".

export type Contact = {
  id: string;
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  notes?: string;
  createdAt: string;
};

export type InvoiceLine = { description: string; quantity: number; unitCents: number };

export type Invoice = {
  id: string;
  /** "INV-0001" for an invoice, "QUO-0001" for a quote: each counts on its own. */
  number: string;
  kind: "invoice" | "quote";
  /** Who it is for, as a name: it need not be in the contacts. */
  client: string;
  lines: InvoiceLine[];
  /** A percentage, 0 for none. */
  taxPercent: number;
  issuedOn: string;
  dueOn?: string;
  notes?: string;
  /** A quote is accepted or declined, an invoice paid; void is for either, and is kept. */
  status: "open" | "paid" | "accepted" | "declined" | "void";
};

export type LedgerEntry = {
  id: string;
  on: string;
  kind: "income" | "expense";
  cents: number;
  category: string;
  description: string;
  client?: string;
};

export type TimeEntry = {
  id: string;
  on: string;
  minutes: number;
  client: string;
  description: string;
};

export type BusinessBook = {
  contacts: Contact[];
  invoices: Invoice[];
  ledger: LedgerEntry[];
  time: TimeEntry[];
  /** A timer started and not stopped yet. */
  running?: { client: string; description: string; startedAt: string };
  /** The next number for each kind of paper, so numbers are never reused after a void. */
  nextInvoice: number;
  nextQuote: number;
};

export const emptyBook = (): BusinessBook => ({ contacts: [], invoices: [], ledger: [], time: [], nextInvoice: 1, nextQuote: 1 });

/** Caps so an unauthenticated caller cannot grow storage without bound. */
export const maxRecordsPerKind = 5000;
export const maxTrackedBusinessSessions = 500;

const booksBySession = new Map<string, BusinessBook>();

const businessFilePath = process.env.ASSIST_BUSINESS_FILE ?? dataFile("assist-business.json");

let loaded = false;
let persistenceEnabled = process.env.ASSIST_BUSINESS_PERSIST !== "off";

type PersistedShape = { version: 1; sessions: Array<{ key: string; book: BusinessBook }> };

const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

/** A book read back from disk, with anything that is not the right shape dropped rather than trusted. */
function sanitize(value: unknown): BusinessBook | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<BusinessBook>;
  const book = emptyBook();
  const objects = (list: unknown) => (isArray(list) ? list.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : []);
  book.contacts = objects(raw.contacts).filter((c) => typeof c.id === "string" && typeof c.name === "string") as Contact[];
  book.invoices = objects(raw.invoices).filter(
    (i) => typeof i.id === "string" && typeof i.number === "string" && (i.kind === "invoice" || i.kind === "quote") && isArray(i.lines)
  ) as Invoice[];
  book.ledger = objects(raw.ledger).filter(
    (e) => typeof e.id === "string" && (e.kind === "income" || e.kind === "expense") && Number.isInteger(e.cents) && typeof e.on === "string"
  ) as LedgerEntry[];
  book.time = objects(raw.time).filter((t) => typeof t.id === "string" && Number.isFinite(t.minutes) && typeof t.on === "string") as TimeEntry[];
  const running = raw.running as BusinessBook["running"] | undefined;
  if (running && typeof running.client === "string" && typeof running.startedAt === "string") {
    book.running = { client: running.client, description: typeof running.description === "string" ? running.description : "", startedAt: running.startedAt };
  }
  if (Number.isInteger(raw.nextInvoice) && (raw.nextInvoice as number) > 0) book.nextInvoice = raw.nextInvoice as number;
  if (Number.isInteger(raw.nextQuote) && (raw.nextQuote as number) > 0) book.nextQuote = raw.nextQuote as number;
  return book;
}

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(businessFilePath)) return;
  try {
    const parsed = readProtectedJsonFile(businessFilePath) as Partial<PersistedShape>;
    if (!isArray(parsed.sessions)) return;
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
    mkdirSync(path.dirname(businessFilePath), { recursive: true });
    // Temp file then rename, so a crash mid-write cannot truncate the store.
    const tempPath = `${businessFilePath}.tmp`;
    assertProtectedJsonWritable(businessFilePath);
    writeProtectedJsonFile(tempPath, payload);
    renameSync(tempPath, businessFilePath);
    recordPersistSuccess("the business books");
  } catch (error) {
    // Losing durability is bad; taking the request down with it is worse. Reported, not swallowed.
    recordPersistFailure("the business books", error);
  }
}

/** A copy of the caller's book, so a change that fails halfway leaves the stored one as it was. */
export function readBook(sessionKey: string): BusinessBook {
  loadFromDisk();
  return structuredClone(booksBySession.get(sessionKey) ?? emptyBook());
}

export function writeBook(sessionKey: string, book: BusinessBook): void {
  loadFromDisk();
  const trimmed: BusinessBook = {
    ...book,
    contacts: book.contacts.slice(-maxRecordsPerKind),
    invoices: book.invoices.slice(-maxRecordsPerKind),
    ledger: book.ledger.slice(-maxRecordsPerKind),
    time: book.time.slice(-maxRecordsPerKind)
  };
  booksBySession.delete(sessionKey);
  booksBySession.set(sessionKey, trimmed);
  // Insertion-ordered map: the least recent anonymous session goes; an account's never does (storeEviction.ts).
  while (booksBySession.size > maxTrackedBusinessSessions) {
    const oldest = evictableKey(booksBySession.keys());
    if (oldest === undefined) break;
    booksBySession.delete(oldest);
  }
  saveToDisk();
}

/** How many records of any kind a book holds, for the privacy screen's "what is kept for you". */
export function countBusinessRecords(sessionKey: string): number {
  const book = readBook(sessionKey);
  return book.contacts.length + book.invoices.length + book.ledger.length + book.time.length;
}

export function resetBusiness(sessionKey?: string): void {
  loadFromDisk();
  if (sessionKey) booksBySession.delete(sessionKey);
  else booksBySession.clear();
  saveToDisk();
}

export function setBusinessPersistence(enabled: boolean): void {
  persistenceEnabled = enabled;
}

/** Forget what was loaded, so a test can read the file again. */
export function reloadBusinessForTests(): void {
  booksBySession.clear();
  loaded = false;
}
