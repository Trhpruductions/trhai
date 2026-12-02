import test from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_BRAND } from "@ascend/shared";
import { viewTitle, views } from "../src/os/views";

// What the browser tab is called: the workspace, so a screen reader's window list and the
// taskbar tell them apart, with the product last; the product alone on Home.

test("the tab is named after the workspace, and after the product alone on Home", () => {
  const name = PUBLIC_BRAND.name;
  assert.equal(viewTitle("home"), name);
  assert.equal(viewTitle("settings"), `Settings · ${name}`);
  assert.equal(viewTitle("chat"), `AI Chat · ${name}`);
  for (const view of views) assert.ok(viewTitle(view.id).endsWith(name), view.id);
});
