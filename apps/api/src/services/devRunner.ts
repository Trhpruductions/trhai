// Does a development task one step at a time, checking each before the next.
//
// A step is done only when what it did can be seen to have worked: a build that compiled, tests that
// passed. Anything else is a failure with its reason, and the task waits there.

import { existsSync } from "node:fs";
import path from "node:path";
import {
  finishDevStep, getDevTask, nextDevStep, startDevStep,
  type DevStep, type DevTask
} from "./devTaskStore.js";
import { describeProject, detectProject } from "./projectDetect.js";
import { addItem, readProjectRecord, writeProjectRecord } from "./projectRecord.js";
import { describeTestRun, detectTestCommand, runProjectTests } from "./testRunner.js";
import { workspaceRoot } from "./workspace.js";

export type StepOutcome = { ok: boolean; result: string };

/** The folder a task works on: one folder of the workspace, never a path that leads elsewhere. */
function projectFolder(project: string): string | null {
  if (!project || project !== path.basename(project) || project.startsWith(".")) return null;
  const folder = path.join(workspaceRoot(), project);
  return existsSync(folder) ? folder : null;
}

async function doStep(task: DevTask, step: DevStep): Promise<StepOutcome> {
  const folder = projectFolder(task.project);
  if (!folder) return { ok: false, result: `There is no folder called ${task.project} in the workspace any more.` };

  if (step.kind === "look") {
    const facts = detectProject(folder);
    return { ok: true, result: describeProject(task.project, facts) };
  }

  if (step.kind === "test") {
    const found = detectTestCommand(folder);
    if (!found.ok) return { ok: false, result: `${task.project} could not be built or tested: ${found.reason}.` };
    const run = await runProjectTests(folder, found.command);
    const passed = run.ran && !run.problem && !run.timedOut && run.exitCode === 0 && (run.counts?.failed ?? 0) === 0;
    return { ok: passed, result: describeTestRun(task.project, found.command, run).content };
  }

  if (step.kind === "record") {
    const read = readProjectRecord(folder);
    // A record that cannot be read is the person's to mend, not to be written over.
    if (!read.ok && !read.missing) return { ok: false, result: read.reason };
    const today = new Date().toISOString().slice(0, 10);
    const record = read.ok ? read.record : {
      version: 1 as const, name: task.project, purpose: "", stack: "",
      done: [], open: [], issues: [], decisions: [], created: today, updated: today
    };
    const added = addItem(record, "done", `${today}: ${task.goal}`, today);
    if ("refused" in added) return { ok: true, result: added.refused };
    record.updated = today;
    writeProjectRecord(folder, record);
    return { ok: true, result: `Noted in ${task.project}'s record.` };
  }

  return { ok: false, result: "Making a change is not something a task can do yet." };
}

/** Runs the next step of a task that has had its yes. Null when there is none to run. */
export async function runNextDevStep(key: string, id: string): Promise<(StepOutcome & { step: DevStep }) | null> {
  const task = getDevTask(key, id);
  const next = task && nextDevStep(task);
  if (!task || !next) return null;
  const step = startDevStep(key, id, next.id);
  if (!step) return null;
  let outcome: StepOutcome;
  try {
    outcome = await doStep(task, step);
  } catch (error) {
    outcome = { ok: false, result: `It stopped with an error: ${error instanceof Error ? error.message : String(error)}` };
  }
  finishDevStep(key, id, step.id, outcome);
  return { ...outcome, step };
}

/**
 * Runs steps until the task is done or one fails. A failed step is not tried again by itself:
 * the same thing again gives the same answer. Saying "continue" tries it once more.
 */
export async function runDevTask(key: string, id: string, onStep?: (step: DevStep) => void): Promise<DevTask | null> {
  for (;;) {
    const task = getDevTask(key, id);
    const next = task && nextDevStep(task);
    if (!task || task.state !== "ready" || !next) return task;
    onStep?.(next);
    const outcome = await runNextDevStep(key, id);
    if (!outcome || !outcome.ok) return getDevTask(key, id);
  }
}

/** What the person is told: every step and how it went, and what to say next. */
export function devTaskReport(task: DevTask): string {
  const lines = task.steps.map((step) => {
    const said = step.result ? `\n${step.result.split("\n").map((line) => `   ${line}`).join("\n")}` : "";
    const state = step.state === "done" ? "done" : step.state === "failed" ? "FAILED" : step.state === "interrupted" ? "interrupted" : step.state === "running" ? "running" : "not started";
    return `${step.id}. ${step.title}: ${state}.${said}`;
  });
  const after = task.state === "done" ? "All steps are done."
    : task.state === "failed" ? "The same step failed three times, so I have stopped."
      : task.state === "stopped" ? "Stopped."
        : "Say \"continue\" to carry on from where it is.";
  return [`${task.goal} (${task.project})`, ...lines, after].join("\n");
}
