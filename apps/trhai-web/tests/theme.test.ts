import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  accents, applyTheme, backdropModes, defaultAccent, defaultBackdrop, defaultTheme, isAccent, isThemeChoice, readStoredAccent,
  readStoredBackdrop, readStoredTheme, resolveTheme, themeBootScript, themeChoices, writeStoredAccent, writeStoredBackdrop,
  writeStoredTheme
} from "../src/lib/theme.js";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value)
  };
}

test("every real accent is recognised", () => {
  for (const accent of accents) assert.equal(isAccent(accent), true);
});

test("anything not on the list is rejected, not guessed at", () => {
  assert.equal(isAccent("teal"), false);
  assert.equal(isAccent(""), false);
  assert.equal(isAccent(undefined), false);
  assert.equal(isAccent(42), false);
});

test("no stored value falls back to the default", () => {
  assert.equal(readStoredAccent(memoryStorage()), defaultAccent);
});

test("a stored choice round-trips", () => {
  const storage = memoryStorage();
  writeStoredAccent(storage, "violet");
  assert.equal(readStoredAccent(storage), "violet");
});

test("a corrupted stored value falls back rather than applying garbage", () => {
  const storage = memoryStorage();
  storage.setItem("trhai.accent.v1", "not-a-real-accent");
  assert.equal(readStoredAccent(storage), defaultAccent);
});

test("a hostile storage never throws", () => {
  const hostile = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); }
  };
  assert.doesNotThrow(() => readStoredAccent(hostile));
  assert.doesNotThrow(() => writeStoredAccent(hostile, "amber"));
});

test("missing storage (no window) is handled, not a crash", () => {
  assert.equal(readStoredAccent(undefined), defaultAccent);
  assert.doesNotThrow(() => writeStoredAccent(undefined, "cyan"));
});

test("the boot script only ever writes one of the real accent values", () => {
  const script = themeBootScript();
  for (const accent of accents) assert.match(script, new RegExp(accent));
  // No accent name should be constructed from anything but this fixed list —
  // the script has to end up unable to set an attribute value that isn't one
  // of these, which the valid.indexOf check enforces.
  assert.match(script, /valid\.indexOf\(a\)!==-1/);
});

// --- the background ---------------------------------------------------------

test("the background starts as the living scene and a choice round-trips", () => {
  const storage = memoryStorage();
  assert.equal(readStoredBackdrop(storage), defaultBackdrop);
  assert.equal(defaultBackdrop, "living");
  writeStoredBackdrop(storage, "plain");
  assert.equal(readStoredBackdrop(storage), "plain");
});

test("a corrupted or unreadable background choice falls back", () => {
  const storage = memoryStorage();
  storage.setItem("trhai.backdrop.v1", "javascript:alert(1)");
  assert.equal(readStoredBackdrop(storage), defaultBackdrop);
  const hostile = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readStoredBackdrop(hostile), defaultBackdrop);
  assert.doesNotThrow(() => writeStoredBackdrop(hostile, "still"));
  assert.equal(readStoredBackdrop(undefined), defaultBackdrop);
});

test("the boot script only ever sets one of the real background modes", () => {
  const script = themeBootScript();
  for (const mode of backdropModes) assert.match(script, new RegExp(mode));
  assert.match(script, /modes\.indexOf\(b\)!==-1/);
  assert.match(script, /data-backdrop/);
});

// --- light or dark --------------------------------------------------------------

/** A stand-in for the browser's "prefers light" switch, which can be flipped the way Windows flips it. */
function preference(light: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    matches: light,
    addEventListener: (_: string, listener: () => void) => void listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => void listeners.delete(listener)
  };
  return {
    view: { matchMedia: () => list as unknown as MediaQueryList },
    flip(next: boolean) { list.matches = next; for (const listener of [...listeners]) listener(); },
    watching: () => listeners.size
  };
}

function fakeRoot() {
  const attributes = new Map<string, string>();
  return {
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    getAttribute: (name: string) => attributes.get(name) ?? null
  };
}

test("dark is the default; a theme choice round-trips; anything else falls back", () => {
  const storage = memoryStorage();
  assert.equal(defaultTheme, "dark", "the system as it was drawn stays the default");
  assert.equal(readStoredTheme(storage), "dark");
  writeStoredTheme(storage, "light");
  assert.equal(readStoredTheme(storage), "light");
  storage.setItem("trhai.theme.v1", "sepia");
  assert.equal(readStoredTheme(storage), "dark");
  const hostile = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readStoredTheme(hostile), "dark");
  assert.doesNotThrow(() => writeStoredTheme(hostile, "system"));
  assert.deepEqual(themeChoices, ["dark", "light", "system"]);
  assert.equal(isThemeChoice("system"), true);
  assert.equal(isThemeChoice("auto"), false);
});

test("Match Windows is light or dark as Windows is; the other two ignore it", () => {
  assert.equal(resolveTheme("system", true), "light");
  assert.equal(resolveTheme("system", false), "dark");
  assert.equal(resolveTheme("dark", true), "dark");
  assert.equal(resolveTheme("light", false), "light");
});

test("Match Windows keeps following Windows while it is chosen, and stops when something else is", () => {
  const windows = preference(false);
  const root = fakeRoot();
  assert.equal(applyTheme("system", root as unknown as HTMLElement, windows.view), "dark");
  assert.equal(root.getAttribute("data-theme"), "dark");
  windows.flip(true);
  assert.equal(root.getAttribute("data-theme"), "light", "Windows turned light, so did the app");
  assert.equal(windows.watching(), 1);

  assert.equal(applyTheme("dark", root as unknown as HTMLElement, windows.view), "dark");
  assert.equal(windows.watching(), 0, "the old watch is dropped");
  windows.flip(false);
  windows.flip(true);
  assert.equal(root.getAttribute("data-theme"), "dark", "a fixed choice is not moved by Windows");

  applyTheme("system", root as unknown as HTMLElement, windows.view);
  applyTheme("system", root as unknown as HTMLElement, windows.view);
  assert.equal(windows.watching(), 1, "choosing it twice still leaves one watch");
  applyTheme("dark", root as unknown as HTMLElement, windows.view);
});

test("the boot script, run as the page runs it, puts the stored theme on the page before anything draws", () => {
  const run = (stored: string | null, prefersLight: boolean) => {
    const root = fakeRoot();
    const sandbox = {
      localStorage: { getItem: (key: string) => (key === "trhai.theme.v1" ? stored : null) },
      document: { documentElement: root },
      window: { matchMedia: () => ({ matches: prefersLight }) }
    };
    vm.runInNewContext(themeBootScript(), sandbox);
    return root.getAttribute("data-theme");
  };
  assert.equal(run(null, true), "dark", "nothing chosen: dark, whatever Windows says");
  assert.equal(run("light", false), "light");
  assert.equal(run("dark", true), "dark");
  assert.equal(run("system", true), "light");
  assert.equal(run("system", false), "dark");
  assert.equal(run("<script>", true), "dark", "anything else is dark, never the stored text");
});

test("the light theme cannot touch the dark one, and steps aside for Windows' high-contrast themes", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(path.join(here, "../src/os/light.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => !selector.startsWith("@media"));
  assert.ok(selectors.length > 30, `only ${selectors.length} rules found`);
  for (const group of selectors) {
    for (const selector of group.split(",")) assert.match(selector.trim(), /^:root\[data-theme="light"\]/, selector);
  }
  // Everything after the palette is colour on components: inside (forced-colors: none), so a high-contrast theme's own rules win.
  const media = css.indexOf("@media (forced-colors: none)");
  assert.ok(media > 0);
  assert.ok(css.indexOf(".os-backdrop") > media && css.indexOf(".os-input") > media);
  const shell = readFileSync(path.join(here, "../src/os/TrhaiOS.tsx"), "utf8");
  assert.match(shell, /import "\.\/light\.css";/);
  assert.match(shell, /applyTheme\(readStoredTheme\(optionalStorage\(\)\)\)/);
});
