import test from "node:test";
import assert from "node:assert/strict";
import { filterSections, isSectionId, sections } from "../src/lib/settings.js";

// The Settings app's sections and search.

test("every section has a summary, and an id the address can carry", () => {
  for (const section of sections) {
    assert.match(section.summary, /\.$/);
    assert.equal(isSectionId(section.id), true);
  }
  assert.equal(isSectionId("nonsense"), false);
});

test("a search finds a setting by what people call it, not only by its section's name", () => {
  assert.deepEqual(filterSections("encrypted").map((section) => section.id), ["data"]);
  assert.deepEqual(filterSections("smtp").map((section) => section.id), ["messaging"]);
  assert.deepEqual(filterSections("colour").map((section) => section.id), ["assistant"]);
  assert.deepEqual(filterSections("license key").map((section) => section.id), ["billing"]);
  assert.deepEqual(filterSections("buy").map((section) => section.id), ["billing"]);
  assert.deepEqual(filterSections("release notes").map((section) => section.id), ["updates"]);
  assert.deepEqual(filterSections("gguf").map((section) => section.id), ["models"]);
  assert.deepEqual(filterSections("shortcuts").map((section) => section.id), ["keyboard"]);
  assert.equal(filterSections("").length, sections.length);
  assert.deepEqual(filterSections("nothing like this"), []);
});

test("About shows the app's one version; parts are listed only when they differ", async () => {
  const { aboutVersion } = await import("../src/lib/settings.js");
  // An installed copy: the packager stamps every part with the app's version.
  assert.deepEqual(aboutVersion({ apiVersion: "0.1.12", webVersion: "0.1.12", desktopVersion: "0.1.12" }), { version: "v0.1.12", parts: null });
  // From source the workspaces keep their own numbers: said, not hidden.
  assert.deepEqual(aboutVersion({ apiVersion: "0.1.3", webVersion: "0.1.0", desktopVersion: "0.1.12" }),
    { version: "v0.1.12", parts: "service v0.1.3, interface v0.1.0" });
  assert.deepEqual(aboutVersion({ apiVersion: "0.1.12", webVersion: "0.1.0", desktopVersion: "0.1.12" }),
    { version: "v0.1.12", parts: "interface v0.1.0" });
});
