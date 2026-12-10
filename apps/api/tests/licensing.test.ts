import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The signing key is the test's own, so these never depend on the owner's
// real one, and the license file goes to a temp folder. Both are read at
// module load, so they are set before the import.
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
process.env.TRHAI_LICENSE_PUBLIC_KEY = publicKey.export({ type: "spki", format: "der" }).toString("base64");
const licenseDir = mkdtempSync(path.join(tmpdir(), "trhai-license-"));
process.env.TRHAI_LICENSE_FILE = path.join(licenseDir, "license.json");
process.env.TRHAI_TRIAL_MARKER = path.join(licenseDir, "elsewhere", "trial-started");
// AETHQORIN is free by default (licenseConfig.ts); these tests are about the paywall that can be switched back on.
process.env.TRHAI_PAYWALL = "on";

const {
  activateLicense, formatLicenseKey, licenseStatus, newLicenseId, parseLicenseKey, removeLicense,
  resetLicensingForTests, trialDays, wantsEarlyVersions
} = await import("../src/services/licensing.js");
const { writeProtectedJsonFile } = await import("../src/services/protectedJson.js");
type LicensePayload = import("../src/services/licensing.js").LicensePayload;

const day = 24 * 60 * 60 * 1000;

function issue(overrides: Partial<LicensePayload> = {}): string {
  const payload: LicensePayload = {
    v: 1, id: newLicenseId(), plan: "pro", email: "owner@example.com", issuedAt: new Date().toISOString(), ...overrides
  };
  return formatLicenseKey(payload, sign(null, Buffer.from(JSON.stringify(payload), "utf8"), privateKey));
}

test("a fresh PC is on trial for the full period, and is locked the moment it ends", () => {
  resetLicensingForTests();
  const status = licenseStatus();
  assert.equal(status.state, "trial");
  assert.equal(status.locked, false);
  assert.equal(status.trialDaysLeft, trialDays);
  const later = new Date(Date.parse(status.trialEndsAt as string) + 1);
  const ended = licenseStatus(later);
  assert.equal(ended.state, "trial_expired");
  assert.equal(ended.locked, true);
  assert.equal(ended.trialDaysLeft, 0);
});

test("a signed key activates, is remembered across a reload, and reads back without its signature", () => {
  resetLicensingForTests();
  const key = issue({ plan: "team", seats: 5 });
  const result = activateLicense(key);
  assert.ok(result.ok);
  assert.equal(result.status.state, "licensed");
  assert.equal(result.status.plan, "team");
  assert.equal(result.status.license?.email, "owner@example.com");
  assert.equal(result.status.license?.seats, 5);
  assert.equal("v" in (result.status.license ?? {}), false);

  resetLicensingForTests();
  const reloaded = licenseStatus(new Date(Date.now() + 400 * day));
  assert.equal(reloaded.state, "licensed", "a license without an expiry outlasts the trial");
  assert.equal(reloaded.locked, false);
});

test("one changed character in the payload or the signature is refused", () => {
  const key = issue();
  const [prefixAndPayload, signature] = key.split(".");
  const tamperedPayload = `${prefixAndPayload.slice(0, -2)}${prefixAndPayload.endsWith("A") ? "BB" : "AA"}.${signature}`;
  assert.equal(parseLicenseKey(tamperedPayload).ok, false);
  // Every position, including the last character, whose spare bits once let
  // a different character decode to the same signature.
  for (const at of [0, Math.floor(signature.length / 2), signature.length - 1]) {
    const swapped = signature[at] === "A" ? "B" : "A";
    const tamperedSignature = `${prefixAndPayload}.${signature.slice(0, at)}${swapped}${signature.slice(at + 1)}`;
    assert.equal(parseLicenseKey(tamperedSignature).ok, false, `changed at ${at}`);
  }
  assert.equal(parseLicenseKey("TRHAI-nope").ok, false);
  assert.equal(parseLicenseKey("not a key").ok, false);
  assert.equal(parseLicenseKey(42).ok, false);
});

test("a key signed by someone else's key is not one AETHQORIN issued", () => {
  const other = generateKeyPairSync("ed25519").privateKey;
  const payload: LicensePayload = { v: 1, id: newLicenseId(), plan: "pro", email: "x@example.com", issuedAt: new Date().toISOString() };
  const forged = formatLicenseKey(payload, sign(null, Buffer.from(JSON.stringify(payload), "utf8"), other));
  const parsed = parseLicenseKey(forged);
  assert.equal(parsed.ok, false);
  assert.match((parsed as { error: string }).error, /signature/);
});

test("whitespace pasted around or inside a key does not matter", () => {
  const key = issue();
  const messy = `  ${key.slice(0, 30)}\n${key.slice(30)}  `;
  assert.ok(parseLicenseKey(messy).ok);
});

test("an expired key is refused at activation, and an activated key that expires locks the app", () => {
  resetLicensingForTests();
  const past = new Date(Date.now() - day).toISOString();
  const refused = activateLicense(issue({ expiresAt: past }));
  assert.equal(refused.ok, false);
  assert.match((refused as { error: string }).error, /expired/);

  const soon = new Date(Date.now() + 2 * day).toISOString();
  const accepted = activateLicense(issue({ expiresAt: soon }));
  assert.ok(accepted.ok);
  const afterwards = licenseStatus(new Date(Date.now() + 3 * day));
  assert.equal(afterwards.state, "license_expired");
  assert.equal(afterwards.locked, true);
});

test("removing the key goes back to the trial, with the same clock", () => {
  resetLicensingForTests();
  const before = licenseStatus();
  activateLicense(issue());
  const after = removeLicense();
  assert.equal(after.state, "trial");
  assert.equal(after.trialStartedAt, before.trialStartedAt);
});

// The gate that answers 402 when the trial or license has run out is tested in
// access.test.ts, with the rest of who-may-do-what.

test("a key can carry a role, but only without an expiry, and an unknown role is refused", () => {
  resetLicensingForTests();
  for (const role of ["owner", "admin"] as const) {
    const ok = parseLicenseKey(issue({ role }));
    assert.ok(ok.ok, role);
    assert.equal((ok as { payload: { role?: string } }).payload.role, role);
  }
  const soon = new Date(Date.now() + 5 * day).toISOString();
  assert.equal(parseLicenseKey(issue({ role: "admin", expiresAt: soon })).ok, false, "a role that could lapse is not a role");
  assert.equal(parseLicenseKey(issue({ role: "owner", expiresAt: soon })).ok, false);
  assert.equal(parseLicenseKey(issue({ role: "superuser" as never })).ok, false);
  assert.ok(parseLicenseKey(issue({ expiresAt: soon })).ok, "an ordinary key may still expire");
});

test("a role added to a signed key by hand no longer checks out", () => {
  const key = issue();
  const [head, signature] = key.slice("TRHAI-".length).split(".");
  const payload = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as Record<string, unknown>;
  payload.role = "owner";
  const forged = `TRHAI-${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}.${signature}`;
  const parsed = parseLicenseKey(forged);
  assert.equal(parsed.ok, false);
  assert.match((parsed as { error: string }).error, /signature/);
});

test("the Buy button only ever points at an https page", () => {
  resetLicensingForTests();
  process.env.TRHAI_CHECKOUT_URL = "https://buy.example.com/trhai";
  process.env.TRHAI_PRICE_TEXT = "$29 once";
  assert.equal(licenseStatus().checkoutUrl, "https://buy.example.com/trhai");
  assert.equal(licenseStatus().priceText, "$29 once");
  for (const bad of ["javascript:alert(1)", "file:///C:/x", "http://plain.example.com", "https://has space.example.com"]) {
    process.env.TRHAI_CHECKOUT_URL = bad;
    assert.equal(licenseStatus().checkoutUrl, null, bad);
  }
  delete process.env.TRHAI_CHECKOUT_URL;
  delete process.env.TRHAI_PRICE_TEXT;
});


// --------------------------------------------- a trial record changed by hand

const licenseFile = process.env.TRHAI_LICENSE_FILE as string;
const markerFile = process.env.TRHAI_TRIAL_MARKER as string;
const fresh = () => {
  rmSync(licenseFile, { force: true });
  rmSync(markerFile, { force: true });
  resetLicensingForTests();
};

test("a plain, hand-written license file ends the trial, however far ahead it says the trial began", () => {
  fresh();
  writeFileSync(licenseFile, JSON.stringify({ trialStartedAt: "2099-01-01T00:00:00.000Z" }));
  const status = licenseStatus();
  assert.equal(status.state, "trial_expired");
  assert.equal(status.locked, true);
  assert.equal(status.trialTampered, true);
  assert.match(readFileSync(licenseFile, "utf8"), /"protected": true/, "written back encrypted");
  resetLicensingForTests();
  assert.equal(licenseStatus().locked, true, "and it stays ended after a restart");
});

test("an encrypted file whose trial begins in the future, or that cannot be read, ends the trial too", () => {
  fresh();
  writeProtectedJsonFile(licenseFile, { trialStartedAt: new Date(Date.now() + 30 * day).toISOString() });
  assert.equal(licenseStatus().state, "trial_expired");
  fresh();
  writeFileSync(licenseFile, '{"version":1,"protected":true,"algorithm":"aes-256-gcm","kdf":"scrypt-sha256","salt":"AA==","iv":"AA==","tag":"AA==","ciphertext":"AA=="}');
  const unreadable = licenseStatus();
  assert.equal(unreadable.locked, true);
  assert.equal(unreadable.trialTampered, true);
});

test("a real key in a hand-edited file still unlocks: its signature is checked on its own", () => {
  fresh();
  writeFileSync(licenseFile, JSON.stringify({ trialStartedAt: "2099-01-01T00:00:00.000Z", key: issue() }));
  const status = licenseStatus();
  assert.equal(status.state, "licensed");
  assert.equal(status.locked, false);
});

test("deleting the license file does not start a new trial: the other record keeps the first start", () => {
  fresh();
  const first = licenseStatus().trialStartedAt;
  assert.ok(existsSync(markerFile), "the second record is written");
  rmSync(licenseFile, { force: true });
  resetLicensingForTests();
  assert.equal(licenseStatus().trialStartedAt, first);

  // A trial that began long ago stays over after the file goes.
  fresh();
  writeProtectedJsonFile(licenseFile, { trialStartedAt: new Date(Date.now() - 20 * day).toISOString() });
  assert.equal(licenseStatus().locked, true);
  rmSync(licenseFile, { force: true });
  resetLicensingForTests();
  const after = licenseStatus();
  assert.equal(after.locked, true);
  assert.equal(after.trialTampered, false, "nothing was edited; the file was only deleted");
});

test("the earlier of the two records wins, and a second record dated in the future is ignored", () => {
  fresh();
  writeProtectedJsonFile(licenseFile, { trialStartedAt: new Date(Date.now() - 1 * day).toISOString() });
  mkdirSync(path.dirname(markerFile), { recursive: true });
  writeFileSync(markerFile, new Date(Date.now() - 20 * day).toISOString());
  resetLicensingForTests();
  assert.equal(licenseStatus().locked, true, "the older record ends the trial");

  fresh();
  mkdirSync(path.dirname(markerFile), { recursive: true });
  writeFileSync(markerFile, "2099-01-01T00:00:00.000Z");
  const status = licenseStatus();
  assert.equal(status.state, "trial");
  assert.ok(Date.parse(status.trialStartedAt as string) <= Date.now());
});

test("a second signing key is accepted next to the first, and an override stands alone", async () => {
  const { acceptedSigningKeys, signedByAny } = await import("../src/services/licensing.js");
  const config = await import("../src/services/licenseConfig.js");
  const first = generateKeyPairSync("ed25519");
  const second = generateKeyPairSync("ed25519");
  const stranger = generateKeyPairSync("ed25519");
  const spki = (key: typeof first.publicKey) => key.export({ type: "spki", format: "der" }).toString("base64");
  const message = Buffer.from("a signed license", "utf8");
  const by = (pair: typeof first) => sign(null, message, pair.privateKey);

  const built = acceptedSigningKeys(undefined, spki(first.publicKey), [spki(second.publicKey)]);
  assert.deepEqual(built, [spki(first.publicKey), spki(second.publicKey)]);
  assert.equal(signedByAny(message, by(first), built), true, "the first key still works");
  assert.equal(signedByAny(message, by(second), built), true, "the second key works");
  assert.equal(signedByAny(message, by(stranger), built), false, "a stranger's key does not");
  assert.equal(signedByAny(Buffer.from("changed"), by(second), built), false, "a changed message does not");
  assert.equal(signedByAny(message, by(second), ["not a key", spki(first.publicKey)]), false, "an unreadable key is skipped, not trusted");

  // A copy that sets its own key (the tests do) trusts that one alone.
  assert.deepEqual(acceptedSigningKeys(` ${spki(stranger.publicKey)} `, spki(first.publicKey), [spki(second.publicKey)]), [spki(stranger.publicKey)]);
  assert.equal(signedByAny(message, by(first), acceptedSigningKeys(spki(stranger.publicKey), spki(first.publicKey), [spki(second.publicKey)])), false);

  // What this build carries: the owner's two keys, both real Ed25519 public keys, and different.
  const carried = [config.licensePublicKeyBase64, ...config.additionalLicensePublicKeysBase64];
  assert.equal(new Set(carried).size, carried.length, "no key is listed twice");
  assert.equal(config.additionalLicensePublicKeysBase64.length, 1);
  for (const base64 of carried) {
    assert.equal(signedByAny(message, sign(null, message, generateKeyPairSync("ed25519").privateKey), [base64]), false);
    assert.doesNotThrow(() => signedByAny(message, by(first), [base64]));
  }
});


test("a copy is offered early versions only by a key that asks for them, or an owner's or an administrator's, and not past its end", () => {
  removeLicense();
  assert.equal(wantsEarlyVersions(), false, "no key");
  assert.equal(activateLicense(issue()).ok, true);
  assert.equal(wantsEarlyVersions(), false, "an ordinary key");
  assert.equal(activateLicense(issue({ channel: "early" })).ok, true);
  assert.equal(wantsEarlyVersions(), true, "a key with the early claim");
  assert.equal(activateLicense(issue({ role: "admin" })).ok, true);
  assert.equal(wantsEarlyVersions(), true, "an administrator's key");
  assert.equal(activateLicense(issue({ role: "owner" })).ok, true);
  assert.equal(wantsEarlyVersions(), true, "an owner's key");
  const soon = new Date(Date.now() + 2 * day).toISOString();
  assert.equal(activateLicense(issue({ channel: "early", expiresAt: soon })).ok, true);
  assert.equal(wantsEarlyVersions(), true, "before the key ends");
  assert.equal(wantsEarlyVersions(new Date(Date.now() + 3 * day)), false, "after the key ends");
  removeLicense();
});

test("the early claim is in the signed text: any other channel is refused, and adding it by hand breaks the signature", () => {
  const odd = parseLicenseKey(issue({ channel: "everyone" as unknown as "early" }));
  assert.equal(odd.ok, false);
  const plain = issue();
  const [head, signature] = plain.slice("TRHAI-".length).split(".");
  const payload = JSON.parse(Buffer.from(head, "base64url").toString("utf8"));
  const forged = `TRHAI-${Buffer.from(JSON.stringify({ ...payload, channel: "early" }), "utf8").toString("base64url")}.${signature}`;
  const parsed = parseLicenseKey(forged);
  assert.equal(parsed.ok, false);
  assert.match((parsed as { error: string }).error, /signature/);
});

test("an ordinary copy asks for the latest release; one with an early key asks for the list and takes the newest, a release candidate included", async () => {
  const { checkForUpdates, resetUpdatesForTests } = await import("../src/services/updates.js");
  const release = (version: string, extra: Record<string, unknown> = {}) => ({
    tag_name: `v${version}`, html_url: `https://github.com/Trhpruductions/trhai/releases/tag/v${version}`, published_at: "2026-12-10T12:00:00Z",
    body: "Notes.", assets: [{ name: `TRH-AI-Setup-${version}.exe`, browser_download_url: `https://github.com/x/TRH-AI-Setup-${version}.exe` }], ...extra
  });
  const asked: string[] = [];
  const feed = (): typeof fetch => (async (url: string) => {
    asked.push(String(url));
    // GitHub's list is newest first; "latest" is one release and never a pre-release.
    const body = String(url).endsWith("/latest")
      ? release("0.1.17")
      : [release("0.1.18-rc.1", { prerelease: true }), release("0.1.17"), release("0.1.16")];
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  const savedFeed = process.env.TRHAI_UPDATE_FEED_URL;
  const savedVersion = process.env.TRHAI_VERSION;
  delete process.env.TRHAI_UPDATE_FEED_URL;
  process.env.TRHAI_VERSION = "0.1.17";
  try {
    removeLicense();
    resetUpdatesForTests();
    const ordinary = await checkForUpdates({ fetcher: feed(), refresh: true });
    assert.match(asked.at(-1) ?? "", /\/releases\/latest$/);
    assert.equal(ordinary.latest?.version, "0.1.17");
    assert.equal(ordinary.updateAvailable, false);

    assert.equal(activateLicense(issue({ channel: "early" })).ok, true);
    // No refresh asked: the answer read as an ordinary copy is not reused for one with an early key.
    const early = await checkForUpdates({ fetcher: feed() });
    assert.match(asked.at(-1) ?? "", /\/releases\?per_page=10$/);
    assert.equal(early.latest?.version, "0.1.18-rc.1");
    assert.equal(early.latest?.prerelease, true);
    assert.equal(early.updateAvailable, true);
    assert.equal(early.latest?.required, false, "a release candidate is offered, never forced");

    removeLicense();
    const back = await checkForUpdates({ fetcher: feed() });
    assert.match(asked.at(-1) ?? "", /\/releases\/latest$/, "taking the key off puts the copy back on full releases");
    assert.equal(back.latest?.version, "0.1.17");
  } finally {
    if (savedFeed === undefined) delete process.env.TRHAI_UPDATE_FEED_URL; else process.env.TRHAI_UPDATE_FEED_URL = savedFeed;
    if (savedVersion === undefined) delete process.env.TRHAI_VERSION; else process.env.TRHAI_VERSION = savedVersion;
    removeLicense();
    resetUpdatesForTests();
  }
});
