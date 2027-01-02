import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { devRequest } from "../src/services/devRequest.js";
import { startOnProjectReply } from "../src/services/startProject.js";
import { workspaceRoot } from "../src/services/workspace.js";

const project = (name: string, files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(workspaceRoot(), name, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
};

test("continuing a project names the next thing on its own list, in words that start it", () => {
  project("wharfgame", { "docs/TODO.md": "# Left\n\n- [x] Build a shed\n- [ ] Save survivors: needs and position come back.\n- [ ] Barter window: two players swap\n" });
  const reply = startOnProjectReply("continue building wharfgame") ?? "";
  assert.match(reply, /Nothing is changed yet/);
  assert.match(reply, /Next on wharfgame's list \(docs\/TODO\.md\): Save survivors: needs and position come back\./);
  assert.match(reply, /After that: Barter window\./);
  const said = /say: "(.+)"/.exec(reply)?.[1] ?? "";
  assert.deepEqual(devRequest(said, { all: ["wharfgame"], unreal: [] })?.candidates, ["wharfgame"]);
});

test("a project with nothing left on its list is asked for one thing, as before", () => {
  project("lanterngame", { "TODO.md": "- [x] All of it\n" });
  const reply = startOnProjectReply("continue building lanterngame") ?? "";
  assert.match(reply, /I work one change at a time/);
  assert.doesNotMatch(reply, /Next on/);
});

// wharfgame above is the only project with something left, until the second is made here.
test("a bare \"continue building\" names the next thing, or asks which project", () => {
  const one = startOnProjectReply("continue building") ?? "";
  assert.match(one, /nothing is half done/i);
  assert.match(one, /Next on wharfgame's list/);
  project("quaygame", { "TODO.md": "- [ ] Tides\n" });
  const two = startOnProjectReply("Keep working on it.") ?? "";
  assert.match(two, /- quaygame\n- wharfgame/);
  assert.match(two, /"continue building quaygame"/);
  assert.equal(startOnProjectReply("continue"), null, "a bare continue stays about unfinished work");
});
