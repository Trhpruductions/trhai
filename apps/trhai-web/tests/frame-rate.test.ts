import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { readdirSync, statSync } from "node:fs";
import { backgroundFps, backgroundPollMs, frameIntervalFor, framesWorth, pollDue, trackWindowFront } from "../src/lib/frameRate.js";

// The core and the particles are drawn on the same graphics card a game or OBS is using. Behind
// another program they drop to a few frames a second; in front, they are at full rate again.

test("full rate in front, a few frames a second behind another program", () => {
  assert.equal(frameIntervalFor(30, true), 1000 / 30);
  assert.equal(frameIntervalFor(30, false), 1000 / backgroundFps);
  assert.ok(backgroundFps <= 10, "a handful of frames, not a slightly slower animation");
  assert.equal(frameIntervalFor(5, false), 1000 / 5, "never faster than asked for");
});

test("a slower rate moves the same distance, and a stall does not jump", () => {
  assert.equal(framesWorth(1000 / 60), 1);
  assert.equal(framesWorth(1000 / backgroundFps), 60 / backgroundFps, "a background frame is worth all the frames it skipped");
  assert.equal(framesWorth(5000), 60 / backgroundFps, "capped: a window that stalled resumes, it does not leap");
  assert.equal(framesWorth(-5), 0);
});

test("both animations use it", () => {
  for (const file of ["CoreGL.tsx", "ParticleField.tsx"]) {
    const source = readFileSync(path.resolve(import.meta.dirname, "..", "src", "components", file), "utf8");
    assert.match(source, /frameIntervalFor\(targetFps, windowInFront\(\)\)/, `${file} slows down behind another program`);
    assert.match(source, /framesWorth\(nowMs - lastDrawAt\)/, `${file} keeps its speed at the slower rate`);
  }
});

// The owner: "im not stoping discord music or webbrouser this should no evr lag me out in any shape or form".
// Behind the browser or a game the page goes quiet: the backdrop slows like the core, the endless decoration
// pauses, and the live readings (each one starts nvidia-smi) are taken every twenty seconds, not every four.

const src = path.resolve(import.meta.dirname, "..", "src");
const read = (...parts: string[]) => readFileSync(path.join(src, ...parts), "utf8");

test("the backdrop slows down behind another program too, at the same speed", () => {
  const source = read("os", "shell", "Backdrop.tsx");
  assert.match(source, /frameIntervalFor\(ambientFps, inFront\)/);
  assert.match(source, /if \(!inFront && now - lastPlace < frameIntervalFor\(ambientFps, false\)\) return;/, "placing reads the layout: not every frame behind");
  assert.match(source, /framesWorth\(now - lastDraw\)/, "a slower rate moves the same distance");
});

test("the live readings: every few seconds in front, every twenty seconds behind, at once when in front again", () => {
  assert.equal(pollDue(0, 4000, 4000, true), true);
  assert.equal(pollDue(0, 3000, 4000, true), false);
  assert.equal(pollDue(0, 3960, 4000, true), true, "a timer firing a little early still reads");
  assert.equal(pollDue(0, 16_000, 4000, false), false);
  assert.equal(pollDue(0, backgroundPollMs, 4000, false), true);
  assert.ok(backgroundPollMs >= 15_000);
  assert.equal(pollDue(0, 60_000, 60_000, false), true, "never more often behind than in front");

  const system = read("os", "state", "system.tsx");
  assert.match(system, /pollDue\(lastLiveAt, Date\.now\(\), pollMs, windowInFront\(\)\)/);
  assert.match(system, /window\.addEventListener\("focus", onFocus\)/);
  assert.match(read("os", "views", "SystemView.tsx"), /pollDue\(lastAt, Date\.now\(\), 5000, windowInFront\(\)\)/);
});

test("the page says when another program is in front, from the first screen on", () => {
  const attributes = new Map<string, string>();
  const root = {
    setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    removeAttribute: (name: string) => { attributes.delete(name); }
  } as unknown as HTMLElement;
  const listeners = new Map<string, () => void>();
  let focused = false;
  const view = {
    document: { hasFocus: () => focused },
    addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener); },
    removeEventListener: (type: string) => { listeners.delete(type); }
  } as unknown as Window;

  const undo = trackWindowFront(root, view);
  assert.equal(attributes.get("data-window"), "back", "opened behind another program");
  focused = true;
  listeners.get("focus")?.();
  assert.equal(attributes.has("data-window"), false);
  listeners.get("blur")?.();
  assert.equal(attributes.get("data-window"), "back");
  undo();
  assert.equal(listeners.size, 0);
  assert.equal(attributes.has("data-window"), false);

  assert.match(read("components", "AppGate.tsx"), /useEffect\(\(\) => trackWindowFront\(\), \[\]\)/);
  assert.match(read("app", "globals.css"), /html\[data-window="back"\] \{\s*--ambient-motion: paused;\s*\}/);
});

function stylesheets(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) return stylesheets(full);
    return entry.endsWith(".css") ? [full] : [];
  });
}

// What shows work in progress keeps moving behind another program: someone glancing over from the browser
// should see it is still thinking, speaking or listening.
const showsWork = [
  ".cc-action-speaking", ".cc-stage-dot.on", ".cc-mic.live", ".trh-mic.live", ".gate-progress-track::after", ".gate-spinner",
  ".liveops-mark-running", ".os-mic.busy", ".os-skeleton", ".os-cursor", ".os-thinking span"
];

test("every endless decorative animation pauses behind another program; only what shows work keeps moving", () => {
  const files = stylesheets(src);
  assert.ok(files.length >= 5, `only ${files.length} stylesheets found`);
  const seenWork = new Set<string>();
  let decorative = 0;
  for (const file of files) {
    for (const rule of readFileSync(file, "utf8").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim().replace(/\s+/g, " ");
      const body = rule[2];
      if (!/animation\s*:[^;]*infinite/.test(body)) continue;
      const work = showsWork.find((entry) => selector.endsWith(entry));
      if (work) { seenWork.add(work); continue; }
      decorative += 1;
      assert.match(body, /animation-play-state: var\(--ambient-motion, running\);/, `${path.basename(file)}: "${selector.slice(-60)}" keeps drawing behind another program`);
    }
  }
  assert.ok(decorative >= 30, `only ${decorative} decorative animations found: is the check reading the stylesheets?`);
  assert.deepEqual([...seenWork].sort(), [...showsWork].sort(), "every entry in the list still names a real rule");
});
