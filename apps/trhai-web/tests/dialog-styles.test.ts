import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// What the dialogs' behaviour rests on in the stylesheets and the markup. A browser is what
// shows these working (see the pull requests that added them); this keeps the pieces from
// being taken out by an edit that looks harmless.

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(path.join(here, "..", "src", ...parts), "utf8");
/** One rule's declarations, by its selector, with the comments left out. */
function rule(css: string, selector: string): string {
  const plain = css.split("/*").map((part, index) => (index === 0 ? part : part.slice(part.indexOf("*/") + 2))).join("");
  const at = plain.split("}").find((block) => block.split("{")[0].trim() === selector);
  assert.ok(at, `no rule for ${selector}`);
  return at.split("{")[1].split(/\s+/).join(" ").trim();
}

test("a dialog another has opened over is not shown: an inert layer that holds a dialog is hidden", () => {
  // The hook makes the earlier dialog inert (tests/focus.test.ts). Without this rule it is still
  // drawn, and in the order the page has it - so the one on top could be the one out of reach.
  const declarations = rule(read("app", "globals.css"), '[inert]:has(> [aria-modal="true"])');
  assert.ok(declarations.includes("visibility: hidden"), declarations);
  // Every dialog built on the hook sits directly in its own layer and says it is modal, which is what the rule looks for.
  for (const file of [["components", "UpdateNotices.tsx"], ["components", "SetupScreen.tsx"], ["components", "RequiredUpdate.tsx"], ["components", "PaywallScreen.tsx"], ["components", "ConsentPrompt.tsx"], ["components", "LegalDialog.tsx"], ["os", "shell", "CommandPalette.tsx"]]) {
    const source = read(...file);
    assert.ok(source.includes("useDialogFocus"), `${file.join("/")} uses the hook`);
    assert.ok(source.includes('aria-modal="true"'), `${file.join("/")} marks its dialog modal`);
  }
});

test("What's new opens at its top: only the notes scroll, between the title and Got it", () => {
  const css = read("components", "paywall.css");
  // The dialog itself no longer scrolls. When it did, putting the keyboard on "Got it" scrolled a
  // long list to its end, and the title was out of sight in the app's own default window.
  const dialog = rule(css, ".paywall.whatsnew");
  assert.ok(dialog.includes("display: flex") && dialog.includes("flex-direction: column") && dialog.includes("overflow: hidden"), dialog);
  const list = rule(css, ".paywall.whatsnew > .whatsnew-list");
  assert.ok(list.includes("overflow-y: auto") && list.includes("min-height: 0"), list);

  const source = read("components", "UpdateNotices.tsx");
  // The list can take the keyboard, so the arrow keys scroll it; the keyboard still starts on "Got it".
  assert.ok(source.includes('className="whatsnew-list" tabIndex={0}'), "the notes list is not reachable with the keyboard");
  assert.ok(source.includes("data-autofocus"), '"Got it" is not named as where the keyboard starts');
  assert.ok(read("hooks", "useDialogFocus.ts").includes('"[data-autofocus]"'), "the hook does not look for the control a dialog names");
});

test("when a dialog closes, the keyboard goes back without scrolling what is behind it", () => {
  // First-run setup is long and its last button is where the keyboard was. Scrolled into view when
  // What's new closed in front of it, that button took the dialog to its end.
  assert.ok(read("hooks", "useDialogFocus.ts").includes("before?.focus?.({ preventScroll: true })"));
});
