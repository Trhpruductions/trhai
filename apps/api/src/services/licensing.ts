// The paywall: a free trial, then a license key - when there is one.
//
// AETHQORIN is free (the owner's decision of 2026-11-05): paidEdition is false in
// licenseConfig.ts, so nothing is locked, no trial is started or recorded, and no
// key is needed. What follows is kept working, and tested, because the owner can
// bring it back with that one line, and because keys still do one job when it is
// off: an owner or administrator key says who looks after the accounts on a copy.
//
// How it fits this app's rules (docs/21-handoff.md: no cloud APIs, no keys in
// the app): the app never talks to a payment provider. Paying happens on a
// hosted checkout page the owner configures (TRHAI_CHECKOUT_URL), opened in
// the browser; what comes back to the user is a license key, which the app
// checks here against the owner's public key - offline, with node:crypto, no
// dependency. The private key that issues keys never leaves the owner's PC
// (scripts/licensing/issue.mjs).
//
// A key is `TRHAI-<payload>.<signature>`, both base64url: the payload is the
// JSON below, the signature is Ed25519 over the payload bytes. Changing one
// character of either breaks it.
//
// State kept here, protected at rest like every other data file: when the
// trial began on this PC and the key that was activated, if any.
//
// This file answers "what does this PC hold": a trial, a key, what the key
// says. It does not decide what anyone may do with that - entitlements.ts
// holds the rules and access.ts applies them to a request.

import { createPublicKey, randomUUID, verify as verifySignature, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { additionalLicensePublicKeysBase64, checkoutUrl as configuredCheckoutUrl, licensePublicKeyBase64, paidEdition, priceText as configuredPriceText } from "./licenseConfig.js";
import { assertProtectedJsonWritable, protectedJsonLooksEncrypted, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { runtimeDir } from "./modelEngine.js";

export type Plan = "personal" | "pro" | "team";
export const plans: Plan[] = ["personal", "pro", "team"];

/** What a key can make its holder besides licensed: the people who run AETHQORIN. */
export type KeyRole = "owner" | "admin";

export type LicensePayload = {
  v: 1;
  /** Unique per issued key, so one can be named in support or revoked by a later version. */
  id: string;
  plan: Plan;
  /** Who it was issued to; shown in the app, matched loosely (case does not matter). */
  email: string;
  issuedAt: string;
  /**
   * Makes the account with this key's email the owner or an administrator of the
   * copy it is entered into. The role is in the signed text, so it cannot be
   * written in afterwards; and it does not expire, so a key that carries one has
   * no `expiresAt` (isPayload refuses one that does). Keys made before roles
   * existed have none and are ordinary licenses.
   */
  role?: KeyRole;
  /**
   * "early": this copy is offered new versions before everyone else, as pre-releases (release
   * candidates). Signed with the rest of the key, so it cannot be added by hand. Owner and
   * administrator keys have it without saying so (wantsEarlyVersions).
   */
  channel?: "early";
  /** ISO date; absent or null means it does not expire. */
  expiresAt?: string | null;
  /** How many PCs it is meant for. Informational: enforcement would need a server, which this app does not have. */
  seats?: number;
};

/** "free": nothing is asked for, because this copy has no paywall. A key on it still reads as licensed, or expired. */
export type LicenseState = "free" | "trial" | "licensed" | "trial_expired" | "license_expired";

export type LicenseStatus = {
  state: LicenseState;
  /** False while the app may be used; true when the trial or the license has run out. */
  locked: boolean;
  plan: Plan | "trial" | "free";
  /** Null where there is no trial: a copy with no paywall starts none. */
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  /** Whole days of trial left, 0 once it has ended or where there is none. */
  trialDaysLeft: number;
  /** The activated license, with its signature left out. */
  license: Omit<LicensePayload, "v"> | null;
  /** Where to buy, when the owner has set one. */
  checkoutUrl: string | null;
  /** What it costs, in the owner's words, for the paywall screen. */
  priceText: string | null;
  /** When set, nothing is ever locked and no trial is kept: AETHQORIN is free on this copy. */
  paywallDisabled: boolean;
  /** True when the trial record on this PC had been changed by hand, which ends the trial. */
  trialTampered: boolean;
};

export const trialDays = 14;
const keyPrefix = "TRHAI-";
const dayMs = 24 * 60 * 60 * 1000;

type Stored = { trialStartedAt?: string; key?: string | null };

const licenseFilePath = process.env.TRHAI_LICENSE_FILE ?? dataFile("license.json");

/**
 * A second record of when the trial began, outside the data folder: beside
 * the model engine's runtime (%LOCALAPPDATA%\TRHAI), which uninstalling the app
 * leaves alone. The earlier of the two wins, so deleting the license file - or
 * the whole data folder, or reinstalling - no longer starts a new trial on its
 * own. Both can still be deleted; stopping that needs a server, which this app
 * does not have (docs/24-paywall-and-updates.md).
 */
function trialMarkerPath(): string {
  return process.env.TRHAI_TRIAL_MARKER ?? path.join(path.dirname(runtimeDir()), "trial-started");
}

/** A clock a few minutes fast on one start and right on the next is not tampering. */
const clockSlackMs = 10 * 60 * 1000;
let tampered = false;

function readTrialMarker(nowMs: number): number | null {
  try {
    const when = Date.parse(readFileSync(trialMarkerPath(), "utf8").trim());
    // A date in the future helps nobody honest: it is ignored, not trusted.
    return Number.isFinite(when) && when <= nowMs + clockSlackMs ? when : null;
  } catch {
    return null;
  }
}

/** Written once; an earlier record is never replaced by a later one. */
function writeTrialMarker(iso: string): void {
  const file = trialMarkerPath();
  try {
    const existing = Date.parse(readFileSync(file, "utf8").trim());
    if (Number.isFinite(existing) && existing <= Date.parse(iso)) return;
  } catch { /* none yet */ }
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${iso}\n`, "utf8");
  } catch (error) {
    console.warn(`[license] could not record the trial start at ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let loaded: Stored | null = null;

function now(): Date {
  return new Date();
}

/** Whether this copy has no paywall: what it was built as (paidEdition), unless TRHAI_PAYWALL says otherwise. */
function paywallDisabled(): boolean {
  const asked = process.env.TRHAI_PAYWALL?.trim().toLowerCase();
  if (asked === "off") return true;
  if (asked === "on") return false;
  return !paidEdition;
}

/**
 * The keys a license may be signed with. An environment override (the tests'
 * own key, or one copy's) stands alone; otherwise the built-in key and the
 * additional ones the owner added in licenseConfig.
 */
export function acceptedSigningKeys(override: string | undefined, primary: string, additional: readonly string[]): string[] {
  const own = override?.trim();
  return own ? [own] : [primary, ...additional];
}

/** Whether the signature was made by any one of the given public keys (SPKI, base64). A key that cannot be read is skipped. */
export function signedByAny(signed: Buffer, signature: Buffer, bases: readonly string[]): boolean {
  return bases.some((base64) => {
    try {
      const key: KeyObject = createPublicKey({ key: Buffer.from(base64, "base64"), type: "spki", format: "der" });
      return verifySignature(null, signed, key, signature);
    } catch {
      return false;
    }
  });
}

/** Builds the key string from a payload and its signature. The issuing script and the tests do the same. */
export function formatLicenseKey(payload: LicensePayload, signature: Buffer): string {
  return `${keyPrefix}${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}.${signature.toString("base64url")}`;
}

export type ParsedKey = { ok: true; payload: LicensePayload } | { ok: false; error: string };

function isPayload(value: unknown): value is LicensePayload {
  const p = value as Partial<LicensePayload> | null;
  return Boolean(p) && p?.v === 1 && typeof p.id === "string" && typeof p.email === "string"
    && typeof p.issuedAt === "string" && plans.includes(p.plan as Plan)
    && (p.role === undefined || p.role === "owner" || p.role === "admin")
    // Owners and administrators are exempt for good: an expiry on their key
    // would be a way to take the exemption away that the policy forbids.
    && (p.role === undefined || !p.expiresAt)
    && (p.channel === undefined || p.channel === "early")
    && (p.expiresAt === undefined || p.expiresAt === null || typeof p.expiresAt === "string")
    && (p.seats === undefined || (typeof p.seats === "number" && p.seats > 0));
}

/** Checks a key's shape and signature. Expiry is not judged here; licenseStatus does that against the clock. */
export function parseLicenseKey(raw: unknown): ParsedKey {
  if (typeof raw !== "string") return { ok: false, error: "Paste the license key as text." };
  const key = raw.trim().replace(/\s+/g, "");
  if (!key.startsWith(keyPrefix)) return { ok: false, error: `A AETHQORIN license key starts with ${keyPrefix}.` };
  const body = key.slice(keyPrefix.length);
  const dot = body.indexOf(".");
  if (dot <= 0 || dot === body.length - 1) return { ok: false, error: "That is not a complete license key." };
  const payloadText = body.slice(0, dot);
  const signatureText = body.slice(dot + 1);
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadText, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "That is not a complete license key." };
  }
  if (!isPayload(payload)) return { ok: false, error: "This key is not one AETHQORIN issued." };
  const signed = Buffer.from(JSON.stringify(payload), "utf8");
  const signature = Buffer.from(signatureText, "base64url");
  // Only the exact text that was issued. Base64's last character carries a
  // few unused bits, so a different last character can decode to the same
  // bytes; and JSON can be spaced differently and parse the same. Neither
  // would forge anything, but a key is one exact string, and this keeps it so.
  if (signed.toString("base64url") !== payloadText || signature.toString("base64url") !== signatureText) {
    return { ok: false, error: "This key's signature does not check out. Copy it again, exactly as it was sent." };
  }
  const valid = signedByAny(
    signed, signature,
    acceptedSigningKeys(process.env.TRHAI_LICENSE_PUBLIC_KEY, licensePublicKeyBase64, additionalLicensePublicKeysBase64)
  );
  if (!valid) return { ok: false, error: "This key's signature does not check out. Copy it again, exactly as it was sent." };
  return { ok: true, payload };
}

/**
 * The trial and the key, as this PC has them.
 *
 * The app only ever writes the license file encrypted. One that is not - or
 * that cannot be read, or whose trial begins in the future - was changed by
 * hand, and the store under it used to accept a plain JSON file as readily as
 * an encrypted one: a trial start typed in for 2099 meant a trial that never
 * ended. Now such a file ends the trial. A license key in it still counts,
 * because its signature is checked on its own.
 */
function load(): Stored {
  if (loaded) return loaded;
  loaded = {};
  tampered = false;
  const nowMs = now().getTime();
  if (existsSync(licenseFilePath)) {
    let text = "";
    try { text = readFileSync(licenseFilePath, "utf8"); } catch { /* unreadable: handled below */ }
    let parsed: Stored | null = null;
    try {
      parsed = (protectedJsonLooksEncrypted(text) ? readProtectedJsonFile(licenseFilePath) : JSON.parse(text)) as Stored;
    } catch (error) {
      console.warn(`[license] could not read ${licenseFilePath}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!protectedJsonLooksEncrypted(text) || !parsed || typeof parsed !== "object") tampered = true;
    if (parsed && typeof parsed === "object") {
      if (typeof parsed.key === "string") loaded.key = parsed.key;
      const started = typeof parsed.trialStartedAt === "string" ? Date.parse(parsed.trialStartedAt) : NaN;
      if (Number.isFinite(started) && started <= nowMs + clockSlackMs) loaded.trialStartedAt = new Date(started).toISOString();
      else tampered = true;
    }
  }
  // No paywall, no trial to keep a record of: nothing is written, and a first run
  // leaves no trace. What an earlier version recorded stays where it is, unread;
  // a hand-edited file means nothing here, because there is nothing for it to win.
  if (paywallDisabled()) {
    tampered = false;
    return loaded;
  }
  const marker = readTrialMarker(nowMs);
  if (tampered) {
    // The trial has ended: as of the earliest start this PC knows of, or now.
    console.warn(`[license] the trial record in ${licenseFilePath} was changed by hand; the trial has ended`);
    loaded.trialStartedAt = new Date(Math.min(marker ?? Infinity, nowMs - trialDays * dayMs)).toISOString();
    save();
  } else if (!loaded.trialStartedAt) {
    // First run on this PC - unless the other record says otherwise.
    loaded.trialStartedAt = new Date(marker ?? nowMs).toISOString();
    save();
  } else if (marker !== null && marker < Date.parse(loaded.trialStartedAt)) {
    loaded.trialStartedAt = new Date(marker).toISOString();
    save();
  }
  writeTrialMarker(loaded.trialStartedAt as string);
  return loaded;
}

function save(): void {
  if (!loaded) return;
  try {
    assertProtectedJsonWritable(licenseFilePath);
    writeProtectedJsonFile(licenseFilePath, loaded);
  } catch (error) {
    console.warn(`[license] could not write ${licenseFilePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Only a web page may be offered as the place to pay; anything else is dropped. */
function safeCheckoutUrl(value: string | null): string | null {
  return value && /^https:\/\/[^\s]+$/i.test(value) ? value : null;
}

function expired(iso: string | null | undefined, at: Date): boolean {
  if (!iso) return false;
  const when = Date.parse(iso);
  return Number.isFinite(when) && when <= at.getTime();
}

/**
 * Whether this PC holds a record of when a trial began: always with a paywall, and on a
 * free copy only if an earlier version left one. What an erasure says it left depends on it.
 */
export function holdsTrialRecord(): boolean {
  return Boolean(load().trialStartedAt) || existsSync(trialMarkerPath());
}

/** Where things stand right now. */
export function licenseStatus(when?: Date): LicenseStatus {
  const stored = load();
  // After load(): a first run stamps the trial start in there, and "now" must
  // not fall a millisecond before it.
  const at = when ?? now();
  const disabled = paywallDisabled();
  // A date from an earlier version is not a trial on a free copy, so it is not reported as one.
  const trialStartedAt = disabled ? null : stored.trialStartedAt as string;
  const trialEnds = trialStartedAt ? new Date(Date.parse(trialStartedAt) + trialDays * dayMs) : null;
  const trialDaysLeft = trialEnds ? Math.max(0, Math.ceil((trialEnds.getTime() - at.getTime()) / dayMs)) : 0;
  const base = {
    trialStartedAt,
    trialEndsAt: trialEnds ? trialEnds.toISOString() : null,
    trialDaysLeft,
    // Nothing to buy on a free copy, whatever a setting left over from before says.
    checkoutUrl: disabled ? null : safeCheckoutUrl(process.env.TRHAI_CHECKOUT_URL?.trim() || configuredCheckoutUrl),
    priceText: disabled ? null : process.env.TRHAI_PRICE_TEXT?.trim() || configuredPriceText,
    paywallDisabled: disabled,
    trialTampered: tampered
  };

  const parsed = stored.key ? parseLicenseKey(stored.key) : null;
  if (parsed?.ok) {
    const { v: _version, ...license } = parsed.payload;
    const licenseExpired = expired(license.expiresAt, at);
    return {
      ...base,
      state: licenseExpired ? "license_expired" : "licensed",
      locked: licenseExpired && !disabled,
      plan: license.plan,
      license
    };
  }

  if (!trialEnds) return { ...base, state: "free", locked: false, plan: "free", license: null };

  const trialOver = at.getTime() >= trialEnds.getTime();
  return {
    ...base,
    state: trialOver ? "trial_expired" : "trial",
    locked: trialOver && !disabled,
    plan: "trial",
    license: null
  };
}

export type ActivateResult = { ok: true; status: LicenseStatus } | { ok: false; error: string };

/** Puts a key to use on this PC. An expired key is refused up front rather than activated and then locked. */
/**
 * Whether this copy is offered pre-releases (release candidates) as well as full releases: its
 * license key carries the early-versions claim, or is an owner's or an administrator's, and has
 * not run out. Nobody else is: GitHub never marks a pre-release as the latest release, so a copy
 * without such a key sees full releases only.
 */
export function wantsEarlyVersions(when?: Date): boolean {
  const status = licenseStatus(when);
  const held = status.license;
  if (!held || status.state === "license_expired") return false;
  return held.channel === "early" || held.role === "owner" || held.role === "admin";
}

export function activateLicense(raw: unknown, at: Date = now()): ActivateResult {
  const parsed = parseLicenseKey(raw);
  if (!parsed.ok) return parsed;
  if (expired(parsed.payload.expiresAt, at)) {
    return { ok: false, error: `This license expired on ${parsed.payload.expiresAt?.slice(0, 10)}.` };
  }
  const stored = load();
  stored.key = (raw as string).trim().replace(/\s+/g, "");
  save();
  return { ok: true, status: licenseStatus(at) };
}

/** Takes the key off this PC. The trial clock is not reset by it. */
export function removeLicense(): LicenseStatus {
  const stored = load();
  stored.key = null;
  save();
  return licenseStatus();
}

/** A fresh id for a key being issued. */
export function newLicenseId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 16);
}

/** Forget what was loaded, so a test can point at another file. */
export function resetLicensingForTests(): void {
  loaded = null;
}

// What a request is allowed to do - the gate in front of the routes that do the
// work - is decided by access.ts, from these facts and the account asking.
