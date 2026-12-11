import test from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_BRAND } from "@ascend/shared";
import { viewFromHash, viewTitle, views } from "../src/os/views";

// What the browser tab is called: the workspace, so a screen reader's window list and the
// taskbar tell them apart, with the product last; the product alone on Home.

test("the tab is named after the workspace, and after the product alone on Home", () => {
  const name = PUBLIC_BRAND.name;
  assert.equal(viewTitle("home"), name);
  assert.equal(viewTitle("settings"), `Settings · ${name}`);
  assert.equal(viewTitle("chat"), `AI Chat · ${name}`);
  for (const view of views) assert.ok(viewTitle(view.id).endsWith(name), view.id);
});

test("Business, Growth and Projects are workspaces of their own, and the first ten keep their Alt+number places", () => {
  assert.deepEqual(views.slice(0, 10).map((view) => view.id), ["home", "chat", "voice", "memory", "files", "browser", "code", "tasks", "automation", "tools"]);
  for (const id of ["business", "growth", "projects"] as const) {
    const view = views.find((entry) => entry.id === id);
    assert.ok(view, id);
    assert.equal(view.group, "Work");
    assert.equal(viewFromHash(`#${id}`), id);
    assert.equal(viewTitle(id).endsWith(PUBLIC_BRAND.name), true);
  }
  assert.equal(new Set(views.map((view) => view.id)).size, views.length, "no workspace is listed twice");
  assert.equal(new Set(views.map((view) => view.icon)).size, views.length, "and none shares an icon");
});
