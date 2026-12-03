import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { dataFile } from "./dataDirectory.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";

// Invitations on a copy other people sign in to (KNOWN_ISSUES #9).
//
// There is no mail service, so an invitation is a one-time code an owner or administrator makes and passes on
// themselves - in person or by message - as a reset code is (accounts.ts issueResetCode). The person enters it
// on the sign-up form. It works once, for a week, and can be tied to one email address; one that is withdrawn
// or used is kept in the list as such, so the owner can see who came in how.
//
// Whether anybody may make an account without one is the copy's sign-up setting: "open" (as it always was) or
// "invitation". It is changed by the owner only, and only matters where this copy holds its own accounts
// (TRHAI_AUTHORITY=on): on a person's own PC everyone at the keyboard is the one person it belongs to.
//
// Only a hash of each code is kept, with its own salt: a copied invitations file must not hand over a working
// way in. The code itself exists once, in the reply to the person who made it.

export type RegistrationPolicy = "open" | "invitation";

export const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;
/** Waiting invitations at once - each one checked costs a key derivation at sign-up. */
export const maxPendingInvitations = 100;

type StoredInvitation = {
  id: string;
  codeHash: string;
  salt: string;
  /** The address it is for, lower case; null when anybody holding the code may use it. */
  email: string | null;
  createdAt: string;
  expiresAt: string;
  createdBy: { id: string; email: string };
  redeemedAt: string | null;
  redeemedBy: { id: string; email: string } | null;
  withdrawnAt: string | null;
};

export type InvitationState = "waiting" | "used" | "withdrawn" | "expired";

/** An invitation as the People and access screen shows it: never its code or hash. */
export type InvitationView = {
  id: string;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
  state: InvitationState;
  redeemedAt: string | null;
  redeemedBy: string | null;
};

const filePath = process.env.ASSIST_INVITATIONS_FILE ?? dataFile("invitations.json");
const persistenceEnabled = process.env.ASSIST_INVITATIONS_PERSIST !== "off";

let loaded = false;
let policy: RegistrationPolicy = "open";
let invitations: StoredInvitation[] = [];

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(filePath)) return;
  try {
    const stored = readProtectedJsonFile(filePath) as { policy?: unknown; invitations?: unknown };
    policy = stored.policy === "invitation" ? "invitation" : "open";
    invitations = Array.isArray(stored.invitations)
      ? (stored.invitations as StoredInvitation[]).filter((entry) => entry && typeof entry.id === "string" && typeof entry.codeHash === "string")
      : [];
  } catch {
    // A file that cannot be read must not take the service down. Sign-up then reads as open, as it was before
    // invitations existed - and the owner sees the setting say so.
  }
}

function saveToDisk(): void {
  if (!persistenceEnabled) return;
  const tempPath = `${filePath}.tmp`;
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    assertProtectedJsonWritable(filePath);
    writeProtectedJsonFile(tempPath, { version: 1, policy, invitations });
    renameSync(tempPath, filePath);
  } catch (error) {
    console.error(`invitations could not be saved: ${error instanceof Error ? error.message : String(error)}`);
    try { rmSync(tempPath, { force: true }); } catch { /* nothing more to do */ }
  }
}

// The same alphabet as recovery and reset codes: no I, L, O or U, so a code read out loud cannot be misheard.
const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function newCode(): string {
  let raw = "";
  for (const byte of randomBytes(12)) raw += alphabet[byte % alphabet.length];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function normalized(code: unknown): string {
  return typeof code === "string" ? code.toUpperCase().replace(/[^0-9A-Z]/g, "") : "";
}

function hashOf(code: string, salt: string): string {
  return scryptSync(normalized(code), salt, 32).toString("hex");
}

function stateOf(entry: StoredInvitation, now: number): InvitationState {
  if (entry.redeemedAt) return "used";
  if (entry.withdrawnAt) return "withdrawn";
  return Date.parse(entry.expiresAt) > now ? "waiting" : "expired";
}

function view(entry: StoredInvitation, now: number): InvitationView {
  return {
    id: entry.id,
    email: entry.email,
    createdAt: entry.createdAt,
    expiresAt: entry.expiresAt,
    createdBy: entry.createdBy.email,
    state: stateOf(entry, now),
    redeemedAt: entry.redeemedAt,
    redeemedBy: entry.redeemedBy?.email ?? null
  };
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

export function registrationPolicy(): RegistrationPolicy {
  loadFromDisk();
  return policy;
}

export function setRegistrationPolicy(next: unknown): RegistrationPolicy | null {
  if (next !== "open" && next !== "invitation") return null;
  loadFromDisk();
  policy = next;
  saveToDisk();
  return policy;
}

/** Newest first. Used, withdrawn and run-out ones stay listed, for who came in how. */
export function listInvitations(now = Date.now()): InvitationView[] {
  loadFromDisk();
  return [...invitations].reverse().map((entry) => view(entry, now));
}

export type CreatedInvitation = { ok: true; invitation: InvitationView; code: string } | { ok: false; error: string };

export function createInvitation(input: { email?: unknown; by: { id: string; email: string } }, now = Date.now()): CreatedInvitation {
  loadFromDisk();
  const wanted = typeof input.email === "string" && input.email.trim() ? normalizeEmail(input.email) : null;
  if (typeof input.email === "string" && input.email.trim() && !wanted) return { ok: false, error: "That is not an email address. Leave it empty for an invitation anyone holding the code can use." };
  if (invitations.filter((entry) => stateOf(entry, now) === "waiting").length >= maxPendingInvitations) {
    return { ok: false, error: `There are already ${maxPendingInvitations} invitations waiting. Withdraw some first.` };
  }
  const code = newCode();
  const salt = randomBytes(16).toString("hex");
  const entry: StoredInvitation = {
    id: randomUUID(),
    codeHash: hashOf(code, salt),
    salt,
    email: wanted,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + invitationLifetimeMs).toISOString(),
    createdBy: { id: input.by.id, email: input.by.email },
    redeemedAt: null,
    redeemedBy: null,
    withdrawnAt: null
  };
  invitations.push(entry);
  saveToDisk();
  return { ok: true, invitation: view(entry, now), code };
}

export function withdrawInvitation(id: unknown, now = Date.now()): InvitationView | null {
  loadFromDisk();
  const entry = invitations.find((candidate) => candidate.id === id);
  if (!entry || stateOf(entry, now) !== "waiting") return null;
  entry.withdrawnAt = new Date(now).toISOString();
  saveToDisk();
  return view(entry, now);
}

/**
 * The waiting invitation this code opens for this address, or null. One answer for every reason it does not -
 * wrong code, used, withdrawn, run out, for someone else - so the form cannot be used to learn which.
 */
export function findInvitation(code: unknown, email: unknown, now = Date.now()): InvitationView | null {
  loadFromDisk();
  const given = normalized(code);
  if (given.length !== 12) return null;
  const address = normalizeEmail(email);
  for (const entry of invitations) {
    const candidate = Buffer.from(hashOf(given, entry.salt), "hex");
    const stored = Buffer.from(entry.codeHash, "hex");
    if (candidate.length !== stored.length || !timingSafeEqual(candidate, stored)) continue;
    if (stateOf(entry, now) !== "waiting") return null;
    if (entry.email && entry.email !== address) return null;
    return view(entry, now);
  }
  return null;
}

/** Marks an invitation used by the account just made with it. */
export function redeemInvitation(id: string, account: { id: string; email: string }, now = Date.now()): InvitationView | null {
  loadFromDisk();
  const entry = invitations.find((candidate) => candidate.id === id);
  if (!entry || stateOf(entry, now) !== "waiting") return null;
  entry.redeemedAt = new Date(now).toISOString();
  entry.redeemedBy = { id: account.id, email: account.email };
  saveToDisk();
  return view(entry, now);
}

export function resetInvitationsForTests(): void {
  loaded = true;
  policy = "open";
  invitations = [];
}

/**
 * Takes an erased account's address out of the invitations list (privacy.ts): as who made an invitation, who
 * used one, and the address one was for. The entries stay, so the list still adds up. Returns how many changed.
 */
export function forgetAccountInInvitations(account: { id: string; email: string }): number {
  loadFromDisk();
  const email = account.email.toLowerCase();
  let changed = 0;
  for (const entry of invitations) {
    let touched = false;
    if (entry.createdBy.id === account.id) { entry.createdBy = { id: "", email: "an erased account" }; touched = true; }
    if (entry.redeemedBy?.id === account.id) { entry.redeemedBy = { id: "", email: "an erased account" }; touched = true; }
    if (entry.email === email) { entry.email = null; touched = true; }
    if (touched) changed += 1;
  }
  if (changed > 0) saveToDisk();
  return changed;
}
