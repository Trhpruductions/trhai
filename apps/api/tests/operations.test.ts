import test from "node:test";
import assert from "node:assert/strict";
import { webCheckUrl, operationsFrom, summarise, type OperationFacts } from "../src/services/operations.js";

const GB = 1024 ** 3;

function healthy(): OperationFacts {
  return {
    api: { uptimeSeconds: 600 },
    web: { reachable: true, url: "http://127.0.0.1:3210" },
    desktop: { applicable: true, installed: true },
    engine: { reachable: true, version: "b11366", reason: null, loaded: ["qwen2.5-3b"], installed: ["qwen2.5-3b", "qwen3-8b"], wanted: "qwen2.5-3b" },
    piper: { available: true, detail: "4 voices, speaking as Ryan" },
    whisper: { available: true, detail: "Model ggml-base.en" },
    ffmpeg: { found: true },
    workspace: { path: "C:/Vexora/workspace", writable: true, freeBytes: 200 * GB },
    appData: { path: "C:/Users/me/AppData/Local/TRHAI/runtime", freeBytes: 200 * GB },
    stores: { failing: [], locked: [] },
    schedules: { count: 2 },
    memory: { freeBytes: 4 * GB, totalBytes: 8 * GB }
  };
}

const row = (facts: OperationFacts, id: string) => operationsFrom(facts).find((entry) => entry.id === id)!;

test("a healthy machine has every row ok and no fix to give", () => {
  const rows = operationsFrom(healthy());
  assert.ok(rows.every((entry) => entry.status === "ok"), JSON.stringify(rows.filter((r) => r.status !== "ok")));
  assert.ok(rows.every((entry) => entry.fix === undefined));
  assert.deepEqual(summarise(rows), { ready: rows.length, total: rows.length, failing: 0, warnings: 0 });
});

test("every row that is not ok says what to do about it", () => {
  const broken = healthy();
  broken.web.reachable = false;
  broken.engine = { reachable: false, version: null, reason: null, loaded: [], installed: [], wanted: "qwen2.5-3b" };
  broken.piper = { available: false, detail: "Piper is not installed on this machine." };
  broken.whisper = { available: false, detail: "whisper.cpp is not installed on this machine." };
  broken.ffmpeg = { found: false };
  broken.workspace.writable = false;
  broken.stores.locked = ["memory.json"];
  broken.memory = { freeBytes: 0.3 * GB, totalBytes: 8 * GB };
  broken.desktop.installed = false;
  for (const entry of operationsFrom(broken).filter((r) => r.status !== "ok")) {
    assert.ok(entry.fix && entry.fix.length > 10, `${entry.id} has no fix`);
  }
});

test("a missing web app or engine is a failure; missing voice, video or desktop only a warning", () => {
  const facts = healthy();
  facts.web.reachable = false;
  facts.engine = { reachable: false, version: null, reason: "not running", loaded: [], installed: [], wanted: "x" };
  assert.equal(row(facts, "web").status, "fail");
  assert.equal(row(facts, "engine").status, "fail");

  const optional = healthy();
  optional.piper = { available: false, detail: "no" };
  optional.whisper = { available: false, detail: "no" };
  optional.ffmpeg = { found: false };
  optional.desktop.installed = false;
  for (const id of ["piper", "whisper", "ffmpeg", "desktop"]) assert.equal(row(optional, id).status, "warn", id);
});

test("locked data outranks data that is merely not saving, and both are failures", () => {
  const locked = healthy();
  locked.stores = { failing: ["tasks.json"], locked: ["memory.json"] };
  assert.match(row(locked, "stores").detail, /Locked/);
  assert.equal(row(locked, "stores").status, "fail");
  const failing = healthy();
  failing.stores = { failing: ["tasks.json"], locked: [] };
  assert.match(row(failing, "stores").detail, /Not saving/);
  assert.equal(row(failing, "stores").status, "fail");
});

test("a different model answering is a warning, and no model at all is a failure", () => {
  const other = healthy();
  other.engine.wanted = "qwen2.5-coder-7b";
  other.engine.installed = ["qwen2.5-3b"];
  assert.equal(row(other, "model").status, "warn");
  assert.match(row(other, "model").detail, /qwen2.5-3b will answer instead/);
  const none = healthy();
  none.engine.installed = [];
  assert.equal(row(none, "model").status, "fail");
});

test("low free memory warns, plenty does not", () => {
  const low = healthy();
  low.memory = { freeBytes: 0.5 * GB, totalBytes: 8 * GB };
  assert.equal(row(low, "memory").status, "warn");
  const ok = healthy();
  ok.memory = { freeBytes: 1.2 * GB, totalBytes: 8 * GB };
  assert.equal(row(ok, "memory").status, "ok");
});

test("the desktop row is left out where there is no desktop shell to have", () => {
  const facts = healthy();
  facts.desktop = { applicable: false, installed: false };
  assert.equal(operationsFrom(facts).some((entry) => entry.id === "desktop"), false);
});

test("disk row only appears when free space could be read, and warns under 5 GB", () => {
  const unknown = healthy();
  unknown.workspace.freeBytes = null;
  assert.equal(operationsFrom(unknown).some((entry) => entry.id === "disk"), false);
  const low = healthy();
  low.workspace.freeBytes = 2 * GB;
  assert.equal(row(low, "disk").status, "warn");
});

test("the drive with the models and updates is checked too when it is not the workspace's", () => {
  // The case found on a real PC: the workspace on D: with plenty free, the system drive C: with
  // about 2 GB left. Only D: was checked, and the System screen said all was well.
  const split = healthy();
  split.workspace = { path: "D:/Vexora/workspace", writable: true, freeBytes: 400 * GB };
  split.appData = { path: "C:/Users/me/AppData/Local/TRHAI/runtime", freeBytes: 2.1 * GB };
  const rows = operationsFrom(split);
  assert.equal(row(split, "disk").status, "ok");
  assert.equal(row(split, "disk").detail, "400.0 GB free where the workspace is");
  const appDrive = row(split, "disk-app");
  assert.equal(appDrive.status, "warn");
  assert.equal(appDrive.detail, "2.1 GB free where the models, updates and saved data are (drive C)");
  assert.match(appDrive.fix ?? "", /update cannot install without room/);
  assert.equal(summarise(rows).warnings, 1);

  const roomy = healthy();
  roomy.workspace.path = "D:/Vexora/workspace";
  roomy.appData.freeBytes = 50 * GB;
  assert.equal(row(roomy, "disk-app").status, "ok");
  assert.equal(row(roomy, "disk-app").fix, undefined);
});

test("one drive for both is one row that says so, and the drive letter's case does not matter", () => {
  const same = healthy();
  same.workspace.path = "c:/Vexora/workspace";
  same.workspace.freeBytes = 2 * GB;
  assert.equal(operationsFrom(same).some((entry) => entry.id === "disk-app"), false);
  assert.equal(row(same, "disk").detail, "2.0 GB free where the workspace, the models and updates are");
  assert.match(row(same, "disk").fix ?? "", /models, updates and saved data/);
});

test("a workspace whose usual path is a junction is judged by the drive its files are really on", () => {
  // A new copy's workspace under the home folder on C:, placed on D: beside the models.
  const placed = healthy();
  placed.workspace = { path: "C:/Users/me/Vexora/workspace", storedAt: "D:/TRHAI-Storage/workspace", writable: true, freeBytes: 900 * GB };
  placed.appData = { path: "D:/TRHAI-Storage/runtime", freeBytes: 900 * GB };
  assert.equal(operationsFrom(placed).some((entry) => entry.id === "disk-app"), false);
  assert.equal(row(placed, "disk").detail, "900.0 GB free where the workspace, the models and updates are");

  const apart = healthy();
  apart.workspace = { path: "C:/Users/me/Vexora/workspace", storedAt: "C:/Users/me/Vexora/workspace", writable: true, freeBytes: 2 * GB };
  apart.appData = { path: "D:/TRHAI-Storage/runtime", freeBytes: 900 * GB };
  assert.equal(row(apart, "disk-app").detail, "900.0 GB free where the models, updates and saved data are (drive D)");
});

test("an app data drive whose free space could not be read has no row", () => {
  const unknown = healthy();
  unknown.workspace.path = "D:/Vexora/workspace";
  unknown.appData.freeBytes = null;
  assert.equal(operationsFrom(unknown).some((entry) => entry.id === "disk-app"), false);
});

test("the web app is looked for on the port it was moved to", () => {
  assert.equal(webCheckUrl({}), "http://127.0.0.1:3210");
  assert.equal(webCheckUrl({ ASCEND_WEB_PORT: " 3214 " }), "http://127.0.0.1:3214");
  assert.equal(webCheckUrl({ ASCEND_WEB_PORT: "3214", TRHAI_WEB_URL: "http://127.0.0.1:9000" }), "http://127.0.0.1:9000");
});
