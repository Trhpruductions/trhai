import { apiBaseUrl, requestHeaders } from "./api";

// The pass a picture, video or sound address carries (apps/api/src/services/mediaTicket.ts).
//
// Those are <img>, <video> and <audio> elements, which send no headers, so on a copy that answers only
// a signed-in account they were refused. The pass is asked for once with the account's own token,
// kept until an hour before it ends, and only ever good for reading a file. Nothing is asked for
// without a sign-in: a person's own PC answers those addresses as they are.

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Asked for again this long before it ends. */
const renewBeforeMs = 60 * 60_000;

let held: { ticket: string; endsAt: number } | null = null;
let asking: Promise<string | null> | null = null;

/** `url` with the pass on it, or as it is without one. */
export function withMediaPass(url: string, pass: string | null | undefined): string {
  if (!pass) return url;
  return `${url}${url.includes("?") ? "&" : "?"}ticket=${encodeURIComponent(pass)}`;
}

/** The pass for the signed-in account, asked for when there is none still good; null when not signed in. */
export async function mediaPass(fetcher: Fetcher = fetch, now = Date.now()): Promise<string | null> {
  const headers = requestHeaders();
  if (!headers.Authorization) return null;
  if (held && held.endsAt - renewBeforeMs > now) return held.ticket;
  asking ??= (async () => {
    try {
      const response = await fetcher(`${apiBaseUrl}/v1/files/ticket`, { method: "POST", headers });
      const data = (await response.json().catch(() => null) as { data?: { ticket?: unknown; expiresAt?: unknown } } | null)?.data;
      const endsAt = typeof data?.expiresAt === "string" ? Date.parse(data.expiresAt) : NaN;
      held = response.ok && typeof data?.ticket === "string" && Number.isFinite(endsAt) ? { ticket: data.ticket, endsAt } : null;
      return held?.ticket ?? null;
    } catch {
      return null;
    } finally {
      asking = null;
    }
  })();
  return asking;
}

/** Forgets the pass: on signing out, or in a test. */
export function forgetMediaPass(): void {
  held = null;
  asking = null;
}
