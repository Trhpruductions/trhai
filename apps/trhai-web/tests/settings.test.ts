import test from "node:test";
import assert from "node:assert/strict";
import { filterSections, isSectionId, sectionNeedsBringingIntoView, sections } from "../src/lib/settings.js";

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

test("a section that opens out of sight is brought into view, and one in sight is left alone", () => {
  // The page's visible part runs from 48 to 785 (below the top bar).
  assert.equal(sectionNeedsBringingIntoView(-273, 48, 785), true, "above: the list had scrolled the page down (seen 2026-12-08)");
  assert.equal(sectionNeedsBringingIntoView(1200, 48, 785), true, "below: a narrow window puts the body under the list");
  assert.equal(sectionNeedsBringingIntoView(760, 48, 785), true, "only its very top showing is not in view");
  assert.equal(sectionNeedsBringingIntoView(58, 48, 785), false);
  assert.equal(sectionNeedsBringingIntoView(48, 48, 785), false);
});
