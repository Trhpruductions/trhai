import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// The owner, 2026-12-03: "make sure users can mute the voice play back". One switch mutes it
// (useSpeech's `enabled`, kept with the person's other choices); the top bar offers it on every screen,
// and nothing that speaks by itself does so while it is off.
const read = (file: string) => readFileSync(path.join(import.meta.dirname, "..", "src", file), "utf8");

test("the top bar has a mute button on every screen, the same switch as Read replies aloud", () => {
  const topBar = read("os/shell/TopBar.tsx");
  assert.match(topBar, /aria-label=\{speech\.enabled \? "Mute voice playback" : "Unmute voice playback"\}/);
  assert.match(topBar, /aria-pressed=\{!speech\.enabled\}/);
  assert.match(topBar, /onClick=\{\(\) => speech\.setEnabled\(!speech\.enabled\)\}/);
});

test("muting stops what is being read now, and nothing speaks by itself while muted", () => {
  const speech = read("hooks/useSpeech.ts");
  assert.match(speech, /const setEnabled = useCallback\(\(next: boolean\) => \{[\s\S]{0,200}if \(!next\) stop\(\);/, "muting stops speech at once");
  const assistant = read("os/state/assistant.tsx");
  // Replies read aloud, and reminders: the two things that speak without a click.
  assert.match(assistant, /useEffect\(\(\) => \{\s*if \(!speech\.enabled\) return;[\s\S]{0,400}speech\.speak\(speakableText\(newest\.text\)\)/);
  assert.match(assistant, /if \(speech\.enabled && !reminder\.failed\) speech\.speak\(/);
  // No other caller speaks by itself: the rest are "Hear it" previews a person clicks.
  const callers = [...assistant.matchAll(/speech\.speak\(/g)].length;
  assert.equal(callers, 2, "a new automatic speech.speak call must check speech.enabled");
});
