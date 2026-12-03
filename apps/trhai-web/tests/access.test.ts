import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditLine, describeAccess, featureStatus, invitationMessage, invitationState, listUsers, mayManage, mayManagePeople, resetCodeMessage,
  roleLabel, type AuditEntryView
} from "../src/lib/access";
import { filterSections, isSectionId, sections } from "../src/lib/settings";

// What the screens say about who may do what. The API decides it all; these pin
// that the words are right and that the screens ask the API rather than guess.

const base = { status: "active" as const, lockReason: null, planLabel: "Pro" };

test("the owner is told everything is open to them whatever the plan, payments or trial", () => {
  const line = describeAccess({ ...base, role: "owner", lockReason: "payment_failed" });
  assert.match(line, /owner/i);
  assert.match(line, /never taken away/);
  assert.doesNotMatch(line, /payment did not go through/, "a lapse is not what an owner is told");
});

test("an administrator is told the same, and that they can look after accounts", () => {
  const line = describeAccess({ ...base, role: "admin", lockReason: "trial_ended" });
  assert.match(line, /administrator/i);
  assert.match(line, /look after accounts/);
  assert.doesNotMatch(line, /trial has ended/);
});

test("a member is told which kind of lapse it is, or what plan they are on", () => {
  assert.match(describeAccess({ ...base, role: "user", lockReason: "trial_ended" }), /free trial has ended/);
  assert.match(describeAccess({ ...base, role: "user", lockReason: "license_expired" }), /license has expired/);
  assert.match(describeAccess({ ...base, role: "user", lockReason: "subscription_ended" }), /subscription has ended/);
  assert.match(describeAccess({ ...base, role: "user", lockReason: "payment_failed" }), /payment did not go through/);
  assert.match(describeAccess({ ...base, role: "user", lockReason: "trial_ended" }), /still yours to read/);
  assert.equal(describeAccess({ ...base, role: "user" }), "You are on the Pro plan.");
});

test("on a free copy nobody is told about a plan, a payment or a trial", () => {
  const free = { ...base, free: true, planLabel: "Free" };
  assert.equal(describeAccess({ ...free, role: "user" }), "AETHQORIN is free: everything in it is open to you.");
  assert.match(describeAccess({ ...free, role: "owner" }), /^You are the owner\. AETHQORIN is free.*look after the accounts/);
  assert.match(describeAccess({ ...free, role: "admin" }), /^You are an administrator\. AETHQORIN is free.*look after accounts/);
  for (const role of ["user", "owner", "admin"] as const) {
    assert.doesNotMatch(describeAccess({ ...free, role }), /payment|trial|plan/i, role);
    // Suspended is about the account, not about money, and is still said.
    assert.match(describeAccess({ ...free, role, status: "suspended" }), /suspended/, role);
  }
});

test("a suspended account is told so before anything else, whatever its role", () => {
  for (const role of ["owner", "admin", "user"] as const) {
    assert.match(describeAccess({ ...base, role, status: "suspended" }), /suspended/, role);
  }
});

test("each feature says why it is open or shut", () => {
  assert.equal(featureStatus({ allowed: true, via: "owner" }), "Open to you as the owner");
  assert.equal(featureStatus({ allowed: true, via: "admin" }), "Open to you as an administrator");
  assert.equal(featureStatus({ allowed: true, via: "plan" }), "In your plan");
  assert.equal(featureStatus({ allowed: true, via: "paywall_off" }), "Open: AETHQORIN is free");
  assert.equal(featureStatus({ allowed: false, reason: "not_in_plan" }), "Not in your plan");
  assert.equal(featureStatus({ allowed: false, reason: "suspended" }), "This account is suspended");
  assert.equal(featureStatus({ allowed: false, reason: "not_signed_in" }), "Sign in to use this");
  assert.equal(featureStatus({ allowed: false, reason: "trial_ended" }), "Your free trial has ended.");
  assert.equal(featureStatus({ allowed: false, reason: "something new" }), "Not available right now");
});

test("roles have plain names", () => {
  assert.equal(roleLabel("owner"), "Owner");
  assert.equal(roleLabel("admin"), "Administrator");
  assert.equal(roleLabel("user"), "Member");
});

test("buttons are offered on the same terms the service enforces: the owner on all but the owner, an administrator on members only", () => {
  assert.equal(mayManage("owner", "admin"), true);
  assert.equal(mayManage("owner", "user"), true);
  assert.equal(mayManage("owner", "owner"), false);
  assert.equal(mayManage("admin", "user"), true);
  assert.equal(mayManage("admin", "admin"), false);
  assert.equal(mayManage("admin", "owner"), false);
  for (const target of ["owner", "admin", "user"] as const) assert.equal(mayManage("user", target), false, `member on ${target}`);
});

test("the people section is for those who may read accounts, and for nobody while that is not known", () => {
  assert.equal(mayManagePeople(null), false);
  assert.equal(mayManagePeople({ permissions: [] }), false);
  assert.equal(mayManagePeople({ permissions: ["audit.read"] }), false);
  assert.equal(mayManagePeople({ permissions: ["users.read", "audit.read"] }), true);
});

test("the people section is in the settings list and found by searching for what it holds", () => {
  assert.equal(isSectionId("people"), true);
  assert.ok(sections.some((section) => section.id === "people"));
  assert.ok(filterSections("administrator").some((section) => section.id === "people"));
  assert.ok(filterSections("audit").some((section) => section.id === "people"));
  assert.equal(filterSections("license key").some((section) => section.id === "people"), false, "the license key stays under plan and billing");
});

test("a line of the record says who did what to whom", () => {
  const entry = (overrides: Partial<AuditEntryView>): AuditEntryView => ({
    seq: 1, at: "2026-10-27T12:00:00.000Z",
    actor: { kind: "account", id: "a", email: "owner@example.com", role: "owner" },
    action: "account.suspended", target: { id: "t", email: "user@example.com" }, detail: "", ...overrides
  });
  assert.equal(auditLine(entry({})), "owner@example.com: user@example.com suspended");
  assert.equal(auditLine(entry({ action: "role.admin_granted", detail: "role user to admin" })), "owner@example.com: user@example.com made an administrator (role user to admin)");
  assert.equal(auditLine(entry({ actor: { kind: "system", name: "setup" }, action: "role.owner_assigned" })), "setup: user@example.com made the owner");
  assert.equal(auditLine(entry({ target: null, action: "billing.event", detail: "invoice paid" })), "owner@example.com: billing.event (invoice paid)");
  assert.equal(auditLine(entry({ target: null, action: "registration.policy_changed", detail: "now by invitation only" })), "owner@example.com: changed who may sign up (now by invitation only)");
});

test("the account list asks the service, with the search encoded and left out when empty", async () => {
  const asked: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response(JSON.stringify({ data: { total: 0, users: [] } }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    await listUsers("  ");
    await listUsers("a b@x.org");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.match(asked[0], /\/v1\/admin\/users\?limit=100$/);
  assert.match(asked[1], /\/v1\/admin\/users\?limit=100&query=a%20b%40x\.org$/);
});

// ------------------------------------------------------- the screens use it

const source = (relative: string) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", relative), "utf8");

test("the payment wall is not shown to the owner or an administrator", () => {
  const wall = source("components/PaywallScreen.tsx");
  assert.match(wall, /entitlements\?\.exempt === true/);
  assert.match(wall, /!exempt/, "an exempt person is never counted as locked");
});

test("on a copy that holds its own accounts the wall speaks about the account, not this PC's trial or license box", () => {
  const wall = source("components/PaywallScreen.tsx");
  const authorityBranch = wall.slice(wall.indexOf("if (entitlements?.authority) {"), wall.indexOf("const expiredLicense"));
  assert.match(authorityBranch, /describeAccess\(entitlements\)/);
  assert.doesNotMatch(authorityBranch, /describeLicense|LicenseKeyForm|BuyButton/, "no PC trial dates, no license box");
});

test("the people section is offered only to those who may manage them, and a deep link to it falls back otherwise", () => {
  const settings = source("os/views/SettingsView.tsx");
  assert.match(settings, /entry\.id !== "people" \|\| canManagePeople/);
  assert.match(settings, /section === "people" && !canManagePeople \? "account"/);
  assert.match(settings, /shownSection === "people" \? <AdminPanel \/>/);
});

test("an invitation message says where the code goes, for whom, that it works once and until when", () => {
  const message = invitationMessage("AB12-CD34-EF56", "pat@example.com", "2026-12-11T12:00:00.000Z");
  assert.match(message, /choose "Create account" with the email address pat@example\.com/);
  assert.match(message, /invitation code: AB12-CD34-EF56\./);
  assert.match(message, /works once, until Friday/);
  const anyone = invitationMessage("AB12-CD34-EF56", null, "2026-12-11T12:00:00.000Z");
  assert.ok(!anyone.includes("email address"), "no address when it is for anyone holding the code");
});

test("each invitation says plainly where it stands", () => {
  assert.equal(invitationState({ state: "waiting", redeemedBy: null }), "waiting");
  assert.equal(invitationState({ state: "used", redeemedBy: "pat@example.com" }), "used by pat@example.com");
  assert.equal(invitationState({ state: "withdrawn", redeemedBy: null }), "withdrawn");
  assert.equal(invitationState({ state: "expired", redeemedBy: null }), "ran out");
});

test("the sign-up form asks the service whether an invitation is needed, sends the code, and the people screen offers invitations only on a shared copy", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const signIn = readFileSync(path.join(here, "../src/components/SignInScreen.tsx"), "utf8");
  assert.match(signIn, /signUpNeedsInvitation\(apiBaseUrl\)/);
  assert.match(readFileSync(path.join(here, "../src/lib/auth.ts"), "utf8"), /\/v1\/auth\/registration/);
  assert.match(signIn, /Invitation code/);
  assert.match(signIn, /invitation:/);
  const admin = readFileSync(path.join(here, "../src/components/AdminPanel.tsx"), "utf8");
  assert.match(admin, /invites\?\.shared \?/);
  const policySwitch = admin.slice(admin.indexOf("Sign-up open"), admin.indexOf("Make an invitation"));
  assert.match(policySwitch, /canMakeAdmins \? \(/, "the sign-up setting is the owner's");
  assert.match(policySwitch, /Only with an invitation/);
});

test("a reset code for someone locked out: the message says where it goes, that it works once, and until when", () => {
  const now = new Date(2026, 11, 3, 10, 0);
  const sameDay = resetCodeMessage("pat@example.com", "ABCD-EFGH-JKMN", new Date(2026, 11, 3, 22, 30).toISOString(), now);
  assert.match(sameDay, /pat@example\.com/);
  assert.match(sameDay, /Forgot it\? Use a recovery code/, "the words on the sign-in screen's own link");
  assert.match(sameDay, /Code: ABCD-EFGH-JKMN\./);
  assert.match(sameDay, /works once, until .+ today\.$/);
  const nextDay = resetCodeMessage("pat@example.com", "ABCD-EFGH-JKMN", new Date(2026, 11, 4, 9, 15).toISOString(), now);
  assert.doesNotMatch(nextDay, /today/);
  assert.match(nextDay, /until .+ Friday/);

  // The screen offers it only where the service allows it, and the sign-in link it names exists.
  const panel = source("components/AdminPanel.tsx");
  assert.match(panel, /manageable && user\.status === "active" \? \(\s*<button[^\n]*giveCode\(user\)[^\n]*>Give a reset code</);
  assert.match(source("components/SignInScreen.tsx"), /Forgot it\? Use a recovery code/);
});
