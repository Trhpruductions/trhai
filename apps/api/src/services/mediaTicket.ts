import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// A pass for pictures, videos and sound.
//
// On a copy that answers only a signed-in account (TRHAI_AUTHORITY), every request carries the
// account's token in a header. A picture, a video or a song is not fetched by the window's own code,
// though: it is an <img>, a <video> or an <audio> with an address, and those send no headers. So the
// music videos, their thumbnails and every preview in Files were refused there.
//
// The account's token is not put in those addresses: an address is written into logs and history,
// and the token is the whole account. A pass is: signed by this service with a key that exists only
// while it runs, naming one account and an end, and good for one thing - reading a workspace file
// (/v1/files/raw, which never changes anything). It lasts long enough for a film to be watched and
// skipped through - the player asks again for each part it seeks to - and ends when the service
// stops, or sooner if the account is suspended or erased (checked at each use).

/** How long a pass is good for. */
export const mediaTicketLifetimeMs = 12 * 60 * 60_000;

const key = randomBytes(32);

function signature(body: string): Buffer {
  return createHmac("sha256", key).update(body).digest();
}

/** A pass for `accountId`, and when it ends. */
export function issueMediaTicket(accountId: string, now = Date.now()): { ticket: string; expiresAt: string } {
  const expires = now + mediaTicketLifetimeMs;
  const body = `${accountId}.${expires}`;
  return {
    ticket: `${Buffer.from(body, "utf8").toString("base64url")}.${signature(body).toString("base64url")}`,
    expiresAt: new Date(expires).toISOString()
  };
}

/** The account a pass was given to, or null: not one of ours, altered, or ended. */
export function accountIdForMediaTicket(ticket: unknown, now = Date.now()): string | null {
  if (typeof ticket !== "string" || ticket.length > 512) return null;
  const [encoded, signed, extra] = ticket.split(".");
  if (!encoded || !signed || extra !== undefined) return null;
  const body = Buffer.from(encoded, "base64url").toString("utf8");
  const given = Buffer.from(signed, "base64url");
  const expected = signature(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const cut = body.lastIndexOf(".");
  const accountId = body.slice(0, cut);
  const expires = Number(body.slice(cut + 1));
  if (cut <= 0 || !Number.isFinite(expires) || expires <= now) return null;
  return accountId;
}
