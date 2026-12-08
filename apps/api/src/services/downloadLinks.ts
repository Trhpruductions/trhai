// Every file a copy downloads, and whether each can still be fetched.
//
// The owner: "make sure users can acces the app and get connected". A new copy has nothing until
// first-run setup downloads the engine and a model from their makers (llama.cpp's releases on
// GitHub, the model files on Hugging Face), and the optional parts the same way. Each is pinned to
// a release tag or a commit with its size and SHA-256 (modelSetup.ts, toolCatalog.ts), so a maker
// that moves or removes a file breaks set-up for every new copy - and nothing in the app's own
// tests would notice, because they never reach the internet.
//
// scripts/verify/download-links.mjs asks for each file here without downloading it (a HEAD
// request, redirects followed): before a release is published, and once a week. A link that does
// not answer, or answers with another size than the one pinned, fails the check.
//
// The links are found by walking what the catalogues export, not from a list kept here: a file
// added to a catalogue is checked without anyone remembering to add it.

import * as modelSetup from "./modelSetup.js";
import * as toolCatalog from "./toolCatalog.js";

export type Link = {
  url: string;
  /** The pinned size, for a downloaded file; null for a page (a licence, a model card). */
  sizeBytes: number | null;
};

/** Every https link in the values given, once each: anything with a `url`, however deep. */
export function linksIn(values: unknown[]): Link[] {
  const found = new Map<string, Link>();
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    const { url, sizeBytes } = value as { url?: unknown; sizeBytes?: unknown };
    if (typeof url === "string" && url.startsWith("https://")) {
      const size = typeof sizeBytes === "number" && sizeBytes > 0 ? sizeBytes : null;
      const known = found.get(url);
      if (!known || (known.sizeBytes === null && size !== null)) found.set(url, { url, sizeBytes: size });
    }
    for (const child of Object.values(value as Record<string, unknown>)) walk(child);
  };
  for (const value of values) walk(value);
  return [...found.values()];
}

/** Every link a copy uses: the engine, the models, the optional parts, and their licences. */
export function downloadLinks(): Link[] {
  return linksIn([...Object.values(modelSetup), ...Object.values(toolCatalog)]);
}

export type LinkResult = { url: string; ok: boolean; status: number | string; detail: string };

type Head = (url: string) => Promise<{ status: number; length: number | null }>;

/** A HEAD request, redirects followed, given up on after `timeoutMs`. Nothing is downloaded. */
export function headRequest(timeoutMs = 30_000): Head {
  return async (url) => {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "aethqorin-link-check" }
    });
    return { status: response.status, length: Number(response.headers.get("content-length")) || null };
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether one link answers, and with the pinned size. A failure is asked again (three tries in
 * all, a few seconds apart): a site that blinks for a moment is not a moved file.
 */
export async function checkLink(link: Link, head: Head = headRequest(), tries = 3, pauseMs = 3_000): Promise<LinkResult> {
  let last: LinkResult = { url: link.url, ok: false, status: "not tried", detail: "" };
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const { status, length } = await head(link.url);
      if (status !== 200) {
        last = { url: link.url, ok: false, status, detail: `answered ${status}` };
      } else if (link.sizeBytes !== null && length !== null && length !== link.sizeBytes) {
        // A different size is not a blink: the file there is not the one pinned. No second try.
        return { url: link.url, ok: false, status, detail: `${length.toLocaleString("en-US")} bytes where ${link.sizeBytes.toLocaleString("en-US")} are pinned` };
      } else {
        return { url: link.url, ok: true, status, detail: "" };
      }
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      last = { url: link.url, ok: false, status: cause ?? (error instanceof Error ? error.name : "error"), detail: error instanceof Error ? error.message : String(error) };
    }
    if (attempt < tries) await wait(pauseMs);
  }
  return last;
}

/** Every link checked, a few at a time so as not to hammer either site. */
export async function checkLinks(links: Link[], head: Head = headRequest(), atOnce = 4, pauseMs = 3_000): Promise<LinkResult[]> {
  const results: LinkResult[] = new Array(links.length);
  let next = 0;
  const worker = async () => {
    while (next < links.length) {
      const index = next++;
      results[index] = await checkLink(links[index], head, 3, pauseMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, links.length) }, worker));
  return results;
}
