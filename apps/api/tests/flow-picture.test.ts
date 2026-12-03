import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { once } from "node:events";

// GENERATE IMAGE in an automation flow (KNOWN_ISSUES #6): until 2026-12-03 the step could only be shown in a
// dry run. It now runs the make_picture tool a chat request runs (flowPicture.ts), from the Automation window
// through POST /v1/flow/picture and from a schedule through the scheduler. Making a real picture needs the
// graphics card (picture-maker.test.ts has a stand-in for the engine); here nothing is installed, and what
// is proven is that the step reaches the picture maker and reports its answer - never a picture that was not made.

const dataDir = mkdtempSync(path.join(tmpdir(), "ascend-flow-picture-"));
const workspace = mkdtempSync(path.join(tmpdir(), "ascend-flow-picture-ws-"));
const runtime = mkdtempSync(path.join(tmpdir(), "ascend-flow-picture-runtime-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.TRHAI_RUNTIME_DIR = runtime;
delete process.env.TRHAI_PICTURE_PROGRAM;
process.env.ASSIST_SCHEDULE_FILE = path.join(dataDir, "schedules.json");
process.env.ASSIST_FLOW_FILE = path.join(dataDir, "flow.json");
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_ACCOUNTS_FILE = path.join(dataDir, "accounts.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASCEND_PREFERENCES_FILE = path.join(dataDir, "preferences.json");

const { createApp } = await import("../src/server.js");
const { saveFlow } = await import("../src/services/flowStore.js");
const { addSchedule, listScheduleRuns, resetSchedules } = await import("../src/services/scheduleStore.js");
const { isScheduleRunning, runScheduleNow } = await import("../src/services/scheduler.js");

test.after(() => {
  for (const folder of [dataDir, workspace, runtime]) rmSync(folder, { recursive: true, force: true });
});

const pictureFlow = {
  id: "flow-picture",
  name: "Morning picture",
  nodes: [{ id: "p", type: "generate-image", config: { prompt: "a lighthouse at sunset" } }]
};

test("the Automation window's GENERATE IMAGE asks this PC's picture maker, and passes on what it says", async () => {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = async (body: unknown) => {
    const response = await fetch(`${base}/v1/flow/picture`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as { data?: { ok: boolean; message: string; path?: string }; message?: string } };
  };
  try {
    const empty = await ask({ prompt: "   " });
    assert.equal(empty.status, 400);
    assert.match(empty.body.message ?? "", /describe the picture/);

    const made = await ask({ prompt: "a lighthouse at sunset" });
    assert.equal(made.status, 200);
    assert.equal(made.body.data?.ok, false);
    assert.match(made.body.data?.message ?? "", /not installed/, "the picture maker's own words");
    assert.equal(made.body.data?.path, undefined, "no picture claimed");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("a scheduled flow's GENERATE IMAGE runs too, and a picture that could not be made is a failed run with the reason", async () => {
  resetSchedules();
  assert.ok(saveFlow(pictureFlow), "the flow is valid");
  addSchedule({ id: "fp-1", name: "Morning picture", action: { kind: "flow" }, cadence: { kind: "interval", minutes: 60 }, now: new Date() });
  assert.equal(runScheduleNow("fp-1"), "started");
  for (let waited = 0; isScheduleRunning("fp-1") && waited < 5000; waited += 20) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const [run] = listScheduleRuns("fp-1") ?? [];
  assert.equal(run?.status, "failed", "not ok: nothing was made");
  assert.match(run?.detail ?? "", /Morning picture: 1 failed/);
});
