import test from "node:test";
import assert from "node:assert/strict";
import { accountIdForMediaTicket, issueMediaTicket, mediaTicketLifetimeMs } from "../src/services/mediaTicket.js";
import { mediaPassPrincipal } from "../src/services/access.js";

// A pass for pictures, videos and sound, which send no headers: signed here, naming one account and an
// end, and good only for reading a workspace file.

const now = Date.parse("2026-12-02T18:00:00Z");

test("a pass names the account it was given to, until it ends", () => {
  const { ticket, expiresAt } = issueMediaTicket("u-1", now);
  assert.equal(accountIdForMediaTicket(ticket, now), "u-1");
  assert.equal(accountIdForMediaTicket(ticket, now + mediaTicketLifetimeMs - 1), "u-1");
  assert.equal(Date.parse(expiresAt), now + mediaTicketLifetimeMs);
  assert.equal(accountIdForMediaTicket(ticket, now + mediaTicketLifetimeMs), null, "ended");
});

test("a pass that was altered, made up, or is not a pass at all, names nobody", () => {
  const { ticket } = issueMediaTicket("u-1", now);
  const [body, signature] = ticket.split(".");
  const other = Buffer.from(`u-2.${now + mediaTicketLifetimeMs}`, "utf8").toString("base64url");
  assert.equal(accountIdForMediaTicket(`${other}.${signature}`, now), null, "another account's name on this signature");
  const longer = Buffer.from(`u-1.${now + 10 * mediaTicketLifetimeMs}`, "utf8").toString("base64url");
  assert.equal(accountIdForMediaTicket(`${longer}.${signature}`, now), null, "a later end on this signature");
  assert.equal(accountIdForMediaTicket(`${body}.${signature.slice(0, -2)}`, now), null);
  assert.equal(accountIdForMediaTicket(`${body}.${signature}.x`, now), null);
  for (const nothing of [undefined, null, 42, "", "abc", "a.b", "x".repeat(600)]) {
    assert.equal(accountIdForMediaTicket(nothing, now), null, String(nothing));
  }
});

test("a pass opens reading a workspace file and nothing else", () => {
  const { ticket } = issueMediaTicket("no-such-account");
  const raw = { method: "GET", path: "/v1/files/raw", query: { ticket } };
  assert.equal(mediaPassPrincipal(raw), null, "an account that is gone is nobody");
  assert.equal(mediaPassPrincipal({ ...raw, path: "/v1/files" }), null);
  assert.equal(mediaPassPrincipal({ ...raw, method: "POST" }), null);
  assert.equal(mediaPassPrincipal({ ...raw, query: {} }), null);
});
