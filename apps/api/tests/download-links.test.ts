import assert from "node:assert/strict";
import test from "node:test";
import { checkLink, checkLinks, downloadLinks, linksIn, type Link } from "../src/services/downloadLinks.js";
import { engineArchives, modelCatalog } from "../src/services/modelSetup.js";
import { toolCatalogue } from "../src/services/toolCatalog.js";

// The owner: "make sure users can acces the app and get connected". Every file a new copy downloads
// is checked before a release and weekly (scripts/verify/download-links.mjs); these tests never
// reach the internet.

test("every link is found by walking the catalogues, once each, with its pinned size", () => {
  const shared = { url: "https://example.test/a.gguf", sizeBytes: 5, sha256: "x" };
  const found = linksIn([
    { files: [shared, shared], licence: { url: "https://example.test/LICENSE" } },
    { deep: { deeper: [{ url: "https://example.test/b.zip", sizeBytes: 7 }] } },
    { url: "http://example.test/not-https" },
    { url: "https://example.test/a.gguf" },
    "https://example.test/a bare string is not a link object",
    null
  ]);
  assert.deepEqual(found, [
    { url: "https://example.test/a.gguf", sizeBytes: 5 },
    { url: "https://example.test/LICENSE", sizeBytes: null },
    { url: "https://example.test/b.zip", sizeBytes: 7 }
  ]);
  // A loop in the values does not hang it.
  const loop: Record<string, unknown> = { url: "https://example.test/loop" };
  loop.self = loop;
  assert.equal(linksIn([loop]).length, 1);
});

test("the real catalogues give every download: the engine, every model's files, every optional part", () => {
  const links = downloadLinks();
  const urls = new Set(links.map((link) => link.url));
  // Every pinned file (one with a SHA-256) anywhere in the engine, model and tool catalogues.
  const expected: string[] = [];
  const pinned = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    const { url, sha256 } = value as { url?: unknown; sha256?: unknown };
    if (typeof url === "string" && typeof sha256 === "string") expected.push(url);
    for (const child of Object.values(value as Record<string, unknown>)) pinned(child);
  };
  pinned(engineArchives);
  pinned(modelCatalog);
  const engineAndModels = expected.length;
  pinned(toolCatalogue);
  assert.ok(engineAndModels >= 10, `found ${engineAndModels} pinned engine and model files`);
  assert.ok(expected.length > engineAndModels, "the optional parts' files too");
  for (const url of expected) assert.ok(urls.has(url), `not checked: ${url}`);
  assert.ok(toolCatalogue.length > 0);
  // Every download carries its size, so a file swapped for another is caught too.
  const downloads = links.filter((link) => /\/(resolve|releases\/download)\//.test(link.url));
  assert.ok(downloads.length >= 20, `${downloads.length} downloads`);
  for (const link of downloads) assert.ok(link.sizeBytes !== null, `no size for ${link.url}`);
  for (const link of links) assert.match(link.url, /^https:\/\//);
});

const file: Link = { url: "https://example.test/model.gguf", sizeBytes: 100 };

test("a link that answers with the pinned size passes; another size fails at once, without asking again", async () => {
  assert.deepEqual(await checkLink(file, async () => ({ status: 200, length: 100 }), 3, 0), { url: file.url, ok: true, status: 200, detail: "" });
  assert.equal((await checkLink(file, async () => ({ status: 200, length: null }), 3, 0)).ok, true); // no length given: answering is enough
  assert.equal((await checkLink({ ...file, sizeBytes: null }, async () => ({ status: 200, length: 5 }), 3, 0)).ok, true); // a page has no pinned size
  let asked = 0;
  const wrong = await checkLink(file, async () => { asked += 1; return { status: 200, length: 99 }; }, 3, 0);
  assert.equal(wrong.ok, false);
  assert.match(wrong.detail, /99 bytes where 100 are pinned/);
  assert.equal(asked, 1);
});

test("a link that blinks is asked again; one that stays gone fails with its status or the network's reason", async () => {
  const answers = [503, 200];
  assert.equal((await checkLink(file, async () => ({ status: answers.shift() ?? 200, length: 100 }), 3, 0)).ok, true);
  let asked = 0;
  const gone = await checkLink(file, async () => { asked += 1; return { status: 404, length: null }; }, 3, 0);
  assert.deepEqual([gone.ok, gone.status, gone.detail, asked], [false, 404, "answered 404", 3]);
  const offline = await checkLink(file, async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }); }, 2, 0);
  assert.deepEqual([offline.ok, offline.status], [false, "ENOTFOUND"]);
});

test("every link is checked, a few at a time, and the results keep the list's order", async () => {
  const links: Link[] = Array.from({ length: 9 }, (_, i) => ({ url: `https://example.test/${i}`, sizeBytes: null }));
  let now = 0;
  let most = 0;
  const results = await checkLinks(links, async (url) => {
    now += 1; most = Math.max(most, now);
    await new Promise((resolve) => setTimeout(resolve, 5));
    now -= 1;
    return { status: url.endsWith("/4") ? 404 : 200, length: null };
  }, 3, 0);
  assert.deepEqual(results.map((r) => r.url), links.map((l) => l.url));
  assert.deepEqual(results.filter((r) => !r.ok).map((r) => r.url), ["https://example.test/4"]);
  assert.ok(most <= 3, `${most} at once`);
});
