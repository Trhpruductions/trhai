import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// A scheduled question the assistant could not answer was logged as "Ran". Seen live on 2026-12-06: with no
// model running, "Summarise my notes" came back as "I couldn't answer that just now. No local model..." and
// the Tasks screen showed it in green, as a run that worked. A reply is not the work: the run log now says
// Failed, with the reply as the reason.

const dataDir = mkdtempSync(path.join(tmpdir(), "trhai-sched-failed-"));
const workspace = mkdtempSync(path.join(tmpdir(), "trhai-sched-failed-ws-"));
process.env.ASCEND_WORKSPACE = workspace;
process.env.ASSIST_SCHEDULE_FILE = path.join(dataDir, "schedules.json");
process.env.ASSIST_MEMORY_FILE = path.join(dataDir, "memory.json");
process.env.ASSIST_CONVERSATION_FILE = path.join(dataDir, "conversations.json");
process.env.ASSIST_KNOWLEDGE_FILE = path.join(dataDir, "knowledge.json");
process.env.ASSIST_TASKS_PERSIST = "off";
process.env.ASSIST_TASK_PERSIST = "off";

const { addSchedule, listScheduleRuns, listSchedules, resetSchedules } = await import("../src/services/scheduleStore.js");
const { isScheduleRunning, runNote, runScheduleNow, scheduledRunHappened } = await import("../src/services/scheduler.js");
const { planReport } = await import("../src/services/workPlan.js");

test.after(() => {
  for (const folder of [dataDir, workspace]) rmSync(folder, { recursive: true, force: true });
});

test("a reply that says the work did not happen is not a run that worked", () => {
  assert.equal(scheduledRunHappened({ strategy: "generated", assistantMessage: "Three files changed since yesterday." }), true);
  assert.equal(scheduledRunHappened({ strategy: "answer", assistantMessage: "Your api port is 9090." }), true);

  // The orchestrator's own mark for "could not answer" and "could not finish".
  assert.equal(scheduledRunHappened({
    strategy: "failed",
    assistantMessage: "I couldn't answer that just now. No local model: nothing is listening at http://127.0.0.1:4199."
  }), false);
  assert.equal(scheduledRunHappened({ strategy: "cannot", assistantMessage: "I can't send email from this PC." }), false);

  // An action held for a yes: nobody is there to give it when a timer fires.
  assert.equal(scheduledRunHappened({
    strategy: "generated", assistantMessage: "Delete notes.txt? Say yes to go ahead.",
    pendingConfirmation: { tool: "delete_file", verb: "delete", target: "notes.txt" }
  }), false);
});

test("a request in several steps has to have finished all of them", () => {
  const all = planReport([{ step: "list my files", done: true, said: "" }, { step: "read notes.txt", done: true, said: "" }], [], false);
  const partWay = planReport([{ step: "list my files", done: true, said: "" }, { step: "read notes.txt", done: false, said: "" }], ["add milk to my list"], false);
  assert.equal(scheduledRunHappened({ strategy: "steps", assistantMessage: all }), true);
  assert.equal(scheduledRunHappened({ strategy: "steps", assistantMessage: partWay }), false);
});

/** Runs one schedule now and waits for its outcome to land in the log. */
async function runToTheEnd(id: string): Promise<void> {
  assert.equal(runScheduleNow(id), "started");
  const deadline = Date.now() + 15_000;
  while (isScheduleRunning(id)) {
    if (Date.now() > deadline) throw new Error("the scheduled run did not finish in 15 seconds");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function withEngineAt(url: string, run: () => Promise<void>) {
  const previous = process.env.TRHAI_ENGINE_URL;
  process.env.TRHAI_ENGINE_URL = url;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.TRHAI_ENGINE_URL; else process.env.TRHAI_ENGINE_URL = previous;
  }
}

test("with no model running, a scheduled question is logged as failed, with the reason", async () => {
  resetSchedules();
  const id = "failed-1";
  assert.ok(addSchedule({ id, name: "Morning summary", action: { kind: "ask", prompt: "Explain what a REST API is" }, cadence: { kind: "daily", minuteOfDay: 540 } }));

  // A port nothing listens on: the engine is not there.
  await withEngineAt("http://127.0.0.1:9", () => runToTheEnd(id));

  const [schedule] = listSchedules();
  assert.equal(schedule.lastStatus, "failed");
  assert.match(schedule.lastDetail ?? "", /^I couldn't answer that just now\./);
  const [run] = listScheduleRuns(id) ?? [];
  assert.equal(run.status, "failed");
  assert.match(run.detail ?? "", /^I couldn't answer that just now\./);
  assert.equal(typeof run.durationMs, "number", "it reported back, so it is over, not in progress");
  resetSchedules();
});

test("a scheduled question the model answers is still logged as a run that worked", async () => {
  resetSchedules();
  const id = "worked-1";
  assert.ok(addSchedule({ id, name: "REST", action: { kind: "ask", prompt: "Explain what a REST API is" }, cadence: { kind: "daily", minuteOfDay: 540 } }));

  const replies: ScriptedReply[] = [{ message: { content: "A REST API lets programs talk over HTTP using plain requests." } }];
  const engine = await fakeEngine({ models: ["qwen3-vl-4b-abliterated"], reply: replies });
  try {
    await withEngineAt(engine.baseUrl, () => runToTheEnd(id));
  } finally {
    await engine.close();
  }

  const [run] = listScheduleRuns(id) ?? [];
  assert.equal(run.status, "ok");
  assert.match(run.detail ?? "", /REST API lets programs talk/);
  resetSchedules();
});

test("a run's note that had to be cut says so", () => {
  assert.equal(runNote("Three files changed."), "Three files changed.");
  assert.equal(runNote(""), "");
  const long = `${"word ".repeat(60)}end`;
  const note = runNote(long);
  assert.equal(note.length <= 200, true);
  assert.equal(note.endsWith("…"), true, "cut, and marked as cut");
  assert.equal(note.endsWith(" …"), false, "no space left before the mark");
  assert.equal(runNote("x".repeat(200)), "x".repeat(200), "exactly as long as allowed: not cut");
});
