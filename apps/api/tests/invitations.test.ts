import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { consents } from "./helpers/consents.js";

// Invitations on a copy other people sign in to (KNOWN_ISSUES #9). There is no mail service, so an owner or an
// administrator makes a one-time code and passes it on; the owner decides whether sign-up is open or by
// invitation. Everything is pointed at a throwaway folder first, and the copy holds its own accounts.
const dir = mkdtempSync(path.join(tmpdir(), "trhai-invitations-"));
const invitationsFile = path.join(dir, "invitations.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dir, "accounts.json");
process.env.ASSIST_AUDIT_FILE = path.join(dir, "audit.json");
process.env.ASSIST_INVITATIONS_FILE = invitationsFile;
process.env.ASSIST_MEMORY_FILE = path.join(dir, "memory.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dir, "preferences.json");
process.env.TRHAI_AUTHORITY = "on";
delete process.env.TRHAI_PAYWALL;

const accounts = await import("../src/services/accounts.js");
const audit = await import("../src/services/audit.js");
const invitations = await import("../src/services/invitations.js");
const { resetRateLimits } = await import("../src/services/rateLimit.js");
const { createApp } = await import("../src/server.js");

const server = createApp().listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test.after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.TRHAI_AUTHORITY;
});

const password = "correct horse battery";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, route: string, options: { token?: string; body?: unknown } = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { "Content-Type": "application/json", ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const signUp = (email: string, invitation?: string) =>
  call("POST", "/v1/auth/register", { body: { email, password, consents, ...(invitation ? { invitation } : {}) } });

/** A fresh copy: an owner, an administrator and an ordinary user, each signed in. */
function freshCopy() {
  accounts.resetAccounts();
  audit.resetAuditForTests();
  invitations.resetInvitationsForTests();
  resetRateLimits();
  const made = ["owner@example.com", "admin@example.com", "user@example.com"].map((email) => {
    const result = accounts.registerAccount({ email, password });
    assert.ok(result.ok);
    return result;
  });
  assert.ok(accounts.assignOwner(made[0].account.id).ok);
  assert.ok(accounts.setStoredRole(made[1].account.id, "admin").ok);
  return { owner: made[0].token, admin: made[1].token, user: made[2].token };
}

test("sign-up is open until the owner says otherwise, and then needs an invitation, which the form is told", async () => {
  const people = freshCopy();
  assert.deepEqual((await call("GET", "/v1/auth/registration")).body.data, { needsInvitation: false });
  assert.equal((await signUp("walk-in@example.com")).status, 201, "open, as it always was");

  assert.equal((await call("PUT", "/v1/admin/registration", { token: people.admin, body: { policy: "invitation" } })).status, 403, "the owner's setting, not an administrator's");
  const set = await call("PUT", "/v1/admin/registration", { token: people.owner, body: { policy: "invitation" } });
  assert.equal(set.status, 200);
  assert.equal(set.body.data.policy, "invitation");
  assert.equal((await call("PUT", "/v1/admin/registration", { token: people.owner, body: { policy: "closed" } })).status, 400);

  assert.deepEqual((await call("GET", "/v1/auth/registration")).body.data, { needsInvitation: true });
  const refused = await signUp("stranger@example.com");
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "INVITATION_REQUIRED");
  assert.match(refused.body.message, /by invitation/);
  assert.equal(accounts.listAccounts({ query: "stranger@" }).total, 0, "no account made");
});

test("an invitation works once, for its own address, and the person comes in as an ordinary user", async () => {
  const people = freshCopy();
  await call("PUT", "/v1/admin/registration", { token: people.owner, body: { policy: "invitation" } });

  const made = await call("POST", "/v1/admin/invitations", { token: people.admin, body: { email: "Friend@Example.com" } });
  assert.equal(made.status, 201);
  const code = made.body.data.code as string;
  assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.equal(made.body.data.invitation.email, "friend@example.com");
  assert.equal(made.body.data.invitation.state, "waiting");
  const days = (Date.parse(made.body.data.invitation.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 6.99 && days <= 7, "a week");

  const wrongPerson = await signUp("someone-else@example.com", code);
  assert.equal(wrongPerson.status, 403, "it is for friend@ only");
  assert.match(wrongPerson.body.message, /does not work for this email/);

  const joined = await signUp("friend@example.com", code.toLowerCase());
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  const friendToken = joined.body.data.token as string;
  const me = await call("GET", "/v1/entitlements", { token: friendToken });
  assert.equal(me.body.data.role, "user", "an invitation never makes an administrator");

  assert.equal((await signUp("friend2@example.com", code)).status, 403, "once only");

  const listed = (await call("GET", "/v1/admin/invitations", { token: people.owner })).body.data;
  assert.equal(listed.shared, true);
  assert.equal(listed.policy, "invitation");
  assert.equal(listed.invitations[0].state, "used");
  assert.equal(listed.invitations[0].redeemedBy, "friend@example.com");
  assert.equal(listed.invitations[0].createdBy, "admin@example.com");
  assert.ok(!JSON.stringify(listed).includes(code.replace(/-/g, "")) && !JSON.stringify(listed).includes("codeHash"), "no code, no hash");

  const trail = (await call("GET", "/v1/admin/audit", { token: people.owner })).body.data.entries as Array<{ action: string }>;
  for (const action of ["registration.policy_changed", "invitation.created", "invitation.redeemed"]) {
    assert.ok(trail.some((entry) => entry.action === action), action);
  }
  assert.ok(!JSON.stringify(trail).includes(code) && !readFileSync(invitationsFile, "utf8").includes(code.replace(/-/g, "")), "the code is kept nowhere");
});

test("an invitation for anyone, withdrawn, does nothing; one that has run out does nothing; a bad code is refused even when sign-up is open", async () => {
  const people = freshCopy();
  await call("PUT", "/v1/admin/registration", { token: people.owner, body: { policy: "invitation" } });

  const open = await call("POST", "/v1/admin/invitations", { token: people.owner, body: {} });
  assert.equal(open.body.data.invitation.email, null, "anyone holding the code");
  const withdrawn = await call("DELETE", `/v1/admin/invitations/${open.body.data.invitation.id}`, { token: people.owner });
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.body.data.invitation.state, "withdrawn");
  assert.equal((await signUp("late@example.com", open.body.data.code)).status, 403);
  assert.equal((await call("DELETE", `/v1/admin/invitations/${open.body.data.invitation.id}`, { token: people.owner })).status, 404, "not twice");

  const stale = invitations.createInvitation({ by: { id: "x", email: "owner@example.com" } }, Date.now() - invitations.invitationLifetimeMs - 1000);
  assert.ok(stale.ok);
  assert.equal((await signUp("slow@example.com", stale.code)).status, 403, "a week old");
  assert.equal(invitations.listInvitations().find((entry) => entry.id === stale.invitation.id)?.state, "expired");

  assert.equal((await call("POST", "/v1/admin/invitations", { token: people.owner, body: { email: "not an address" } })).status, 400);

  await call("PUT", "/v1/admin/registration", { token: people.owner, body: { policy: "open" } });
  const typo = await signUp("open@example.com", "AAAA-BBBB-CCCC");
  assert.equal(typo.status, 403, "a code that was given is checked, open or not");
  assert.equal((await signUp("open@example.com")).status, 201);
});

test("who may invite: the owner and administrators, not an ordinary user, and only on a copy that holds its own accounts", async () => {
  const people = freshCopy();
  assert.equal((await call("POST", "/v1/admin/invitations", { token: people.user, body: {} })).status, 403);
  assert.equal((await call("GET", "/v1/admin/invitations", { token: people.user })).status, 403);
  assert.equal((await call("POST", "/v1/admin/invitations", { body: {} })).status, 401);

  delete process.env.TRHAI_AUTHORITY;
  try {
    // On someone's own PC there is nobody to invite (and no stored role to believe, so the owner comes from a key).
    const local = invitations.createInvitation({ by: { id: "x", email: "x@example.com" } });
    assert.ok(local.ok, "the store itself does not care");
    const reply = await call("GET", "/v1/auth/registration");
    assert.deepEqual(reply.body.data, { needsInvitation: false }, "sign-up on your own PC never needs one");
  } finally {
    process.env.TRHAI_AUTHORITY = "on";
  }
});

test("the first account can always be made: there is nobody yet to invite anyone", async () => {
  accounts.resetAccounts();
  invitations.resetInvitationsForTests();
  resetRateLimits();
  invitations.setRegistrationPolicy("invitation");
  assert.deepEqual((await call("GET", "/v1/auth/registration")).body.data, { needsInvitation: false });
  assert.equal((await signUp("first@example.com")).status, 201);
  assert.deepEqual((await call("GET", "/v1/auth/registration")).body.data, { needsInvitation: true });
});

test("erasing an account takes its address out of the invitations, and keeps the entries", () => {
  invitations.resetInvitationsForTests();
  const made = invitations.createInvitation({ email: "pat@example.com", by: { id: "admin-1", email: "admin@example.com" } });
  assert.ok(made.ok);
  invitations.redeemInvitation(made.invitation.id, { id: "pat-1", email: "pat@example.com" });
  assert.equal(invitations.forgetAccountInInvitations({ id: "pat-1", email: "pat@example.com" }), 1);
  assert.equal(invitations.forgetAccountInInvitations({ id: "admin-1", email: "admin@example.com" }), 1);
  const [entry] = invitations.listInvitations();
  assert.equal(entry.email, null);
  assert.equal(entry.redeemedBy, "an erased account");
  assert.equal(entry.createdBy, "an erased account");
  assert.equal(entry.state, "used");
});
