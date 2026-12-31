// Does a development task one step at a time, checking each before the next.
//
// A step is done only when what it did can be seen to have worked: a build that compiled, tests that
// passed. Anything else is a failure with its reason, and the task waits there.

import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { buildErrors, missingPackage, repairNote } from "./buildErrors.js";
import { createUnrealClass } from "./unrealClass.js";
import { readUnrealLog } from "./unrealLog.js";
import { notBuiltWords } from "./unrealProject.js";
import {
  addRepair, finishDevStep, getDevTask, maxRepairs, nextDevStep, repairsMade, startDevStep,
  type DevStep, type DevTask
} from "./devTaskStore.js";
import { detectProject } from "./projectDetect.js";
import { addItem, noteCheck, readProjectRecord, writeProjectRecord } from "./projectRecord.js";
import { indexProject, matchFiles } from "./projectIndex.js";
import { noteChangesOf, takeSnapshot } from "./taskSnapshot.js";
import { changedChecks, readChecks, restoreChecks } from "./testGuard.js";
import { describeTestRun, detectTestCommand, runProjectTests } from "./testRunner.js";
import { workspaceRoot } from "./workspace.js";

export type StepOutcome = {
  ok: boolean;
  result: string;
  files?: string[];
  /** A failed check that changing the code could put right: what to tell whoever changes it. */
  problem?: string;
};

/** Makes the change a task is for. It is the caller's, because writing code takes the model. */
export type DevChange = (task: DevTask, step: DevStep) => Promise<StepOutcome>;

export type DevRunOptions = {
  change?: DevChange;
  onStep?: (step: DevStep) => void;
  /** The turn's Stop: no further step is started. */
  cancel?: AbortSignal;
};

/** The folder a task works on: one folder of the workspace, never a path that leads elsewhere. */
function projectFolder(project: string): string | null {
  if (!project || project !== path.basename(project) || project.startsWith(".")) return null;
  const folder = path.join(workspaceRoot(), project);
  return existsSync(folder) ? folder : null;
}

async function doStep(task: DevTask, step: DevStep, change?: DevChange): Promise<StepOutcome> {
  if (task.fresh && !task.undone && task.project === path.basename(task.project)) mkdirSync(path.join(workspaceRoot(), task.project), { recursive: true });
  const folder = projectFolder(task.project);
  if (!folder) return { ok: false, result: `There is no folder called ${task.project} in the workspace any more.` };

  if (step.kind === "look") {
    // Short: it is one line of a report, not the answer to "what is this project".
    const facts = detectProject(folder);
    const kinds = facts.kinds.length > 0 ? facts.kinds.join(", ") : "nothing in it says what kind it is";
    const matter = matchFiles(indexProject(folder), task.goal).slice(0, 4).map((match) => match.file.relative);
    return {
      ok: true,
      result: `${task.project}: ${kinds}.${facts.entryPoints.length > 0 ? ` Starts at ${facts.entryPoints.join(", ")}.` : ""}`
        + (matter.length > 0 ? `\nFiles this is about: ${matter.join(", ")}.` : "")
    };
  }

  if (step.kind === "test") {
    const found = detectTestCommand(folder);
    if (!found.ok) {
      return {
        ok: false, result: `${task.project} could not be built or tested: ${found.reason}.`,
        // A new project is not finished until something checks it.
        ...(task.fresh ? { problem: `Nothing checks this project yet: ${found.reason}. Add a package.json whose test script runs a small check file, one that exits with an error when the project does not do what was asked.` } : {})
      };
    }
    const run = await runProjectTests(folder, found.command);
    const passed = run.ran && !run.problem && !run.timedOut && run.exitCode === 0 && (run.counts?.failed ?? 0) === 0;
    let said = describeTestRun(task.project, found.command, run).content;
    // A run that could not start, or ran out of time, says nothing about the code.
    if (!run.ran || run.timedOut) return { ok: false, result: said };
    noteCheck(folder, passed, said.split("\n")[0], new Date().toISOString());
    if (passed) {
      if (!step.diagnose) return { ok: true, result: said };
      // A game can build and still crash: what it wrote down is what there is to go on.
      const seen = found.command.kind === "unreal" && /\b(?:crash\w*|errors?|log|warnings?)\b/i.test(task.goal) ? loggedProblem(folder) : "";
      return {
        ok: true,
        result: `${said}\nNothing fails now, so the fix cannot be checked by this alone.${seen ? "\nThe game's own log has something to go on." : ""}`,
        ...(seen ? { problem: seen } : {})
      };
    }
    // A build refused for something outside the code (the game is still open, say) prints no lines.
    if (run.problem && run.tail.length === 0) return { ok: false, result: said };
    // Looking for what fails: finding it is the step done.
    const output = run.output ?? run.tail.join("\n");
    // Where it went wrong says more than the last lines of a stack, so it is shown in their place.
    const placed = buildErrors(output, folder).filter((error) => error.file);
    if (placed.length > 0) said = `${said.split("\nLast lines:")[0]}\nWhere:\n${placed.map((error) => `- ${error.file}, line ${error.line}: ${error.message}`).join("\n")}`;
    const missing = missingPackage(output);
    if (missing) return { ok: false, result: `${said}\nA package it needs, ${missing}, is not installed. I do not install packages without your yes.` };
    const problem = repairNote(folder, {
      ...(run.problem ? { build: run.problem } : {}),
      failedTests: run.failures,
      output,
      checks: [...readChecks(folder).files.keys()]
    });
    return { ok: step.diagnose === true, result: said, problem };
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
    const checked = task.steps.some((candidate) => candidate.kind === "test");
    const compiledOnly = task.steps.some((candidate) => candidate.result?.includes(notBuiltWords));
    const caveat = !checked ? " (not checked: nothing here can build or test it)" : compiledOnly ? " (compiles; not built into the game or tested)" : "";
    const added = addItem(record, "done", `${today}: ${task.goal}${caveat}`, today);
    if ("refused" in added) return { ok: true, result: added.refused };
    record.updated = today;
    writeProjectRecord(folder, record);
    return { ok: true, result: `Noted in ${task.project}'s record.` };
  }

  if (!change && !step.scaffold) return { ok: false, result: "There is no way to write the change from here." };
  // A copy first: without a way back, nothing is changed.
  try {
    takeSnapshot(task.id, task.project, folder);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, result: `A copy of ${task.project} as it is now could not be kept (${reason}), so nothing was changed.` };
  }
  const { scaffold } = step;
  if (scaffold) return noteChangesOf(task.id, folder, async () => writeClass(task.project, folder, scaffold));
  return noteChangesOf(task.id, folder, () => changeKeepingChecks(task, step, folder, change!));
}

function writeClass(project: string, folder: string, wanted: NonNullable<DevStep["scaffold"]>): StepOutcome {
  const made = createUnrealClass(folder, wanted.name, wanted.parent);
  if (!made.ok) return { ok: false, result: `No class was written: ${made.reason}.` };
  const files = made.files.map((file) => `${project}/${file}`);
  return {
    ok: true,
    files,
    result: `Changed: ${files.join(", ")}\n${made.type} is a new ${made.base}. It does nothing yet.`
      + (made.added ? ` ${made.added} was added to the modules the game is built with.` : "")
  };
}

/** The crashes and errors of the latest run, as words for the model that is to mend them. */
function loggedProblem(folder: string): string {
  const read = readUnrealLog(folder);
  const bad = read.entries.filter((entry) => entry.level !== "warning").slice(0, 6).map((entry) => `- ${entry.text}`);
  if (bad.length === 0 && !read.crash) return "";
  return [
    "The game builds, and this is what it wrote down when it last ran:",
    ...(read.crash ? [read.crash.message] : []),
    ...bad
  ].join("\n").slice(0, 2000);
}

async function changeKeepingChecks(task: DevTask, step: DevStep, folder: string, change: DevChange): Promise<StepOutcome> {
  // Unless tests are what was asked for, the ones already there are left as they are.
  if (/\b(?:tests?|specs?)\b/i.test(task.goal)) return change(task, step);
  const checks = readChecks(folder);
  if (changedChecks(folder, checks).length > 0) return change(task, step);
  const outcome = await change(task, step);
  const undone = restoreChecks(folder, checks);
  if (undone.length === 0) return outcome;
  const note = `It tried to change ${undone.join(" and ")}, which checks the work, so that was put back.`;
  const files = outcome.files?.filter((file) => !undone.some((check) => file === `${task.project}/${check}`));
  // Nothing left after putting it back is no change at all.
  if (files && files.length === 0) return { ok: false, result: note };
  return { ...outcome, ...(files ? { files } : {}), result: `${outcome.result}\n${note}` };
}

/** Runs the next step of a task that has had its yes. Null when there is none to run. */
export async function runNextDevStep(key: string, id: string, change?: DevChange): Promise<(StepOutcome & { step: DevStep }) | null> {
  const task = getDevTask(key, id);
  const next = task && nextDevStep(task);
  if (!task || !next) return null;
  const step = startDevStep(key, id, next.id);
  if (!step) return null;
  let outcome: StepOutcome;
  try {
    outcome = await doStep(task, step, change);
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
export async function runDevTask(key: string, id: string, options: DevRunOptions = {}): Promise<DevTask | null> {
  for (;;) {
    const task = getDevTask(key, id);
    const next = task && nextDevStep(task);
    if (!task || task.state !== "ready" || !next || options.cancel?.aborted) return task;
    options.onStep?.(next);
    const outcome = await runNextDevStep(key, id, options.change);
    if (!outcome) return getDevTask(key, id);
    // A failed check after a change goes back to the code, a limited number of times.
    if (!outcome.ok && !(outcome.problem && options.change && addRepair(key, id, outcome.step.id, outcome.problem))) return getDevTask(key, id);
  }
}

/** What the person is told: every step and how it went, and what to say next. */
export function devTaskReport(task: DevTask): string {
  const lines = task.steps.map((step, index) => {
    const said = step.result ? `\n${step.result.split("\n").map((line) => `   ${line}`).join("\n")}` : "";
    const state = step.state === "done" ? "done" : step.state === "failed" ? "FAILED" : step.state === "interrupted" ? "interrupted" : step.state === "running" ? "running" : "not started";
    return `${index + 1}. ${step.title}: ${state}.${said}`;
  });
  const stuck = repairsMade(task) >= maxRepairs && task.steps.some((step) => step.kind === "test" && step.state === "failed" && !step.superseded);
  const after = task.undone ? "Since undone: the project is as it was before this task."
    : task.state === "done" ? "All steps are done."
    : task.state === "failed" ? "The same step failed three times, so I have stopped."
      : task.state === "stopped" ? "Stopped."
        : stuck
          ? `I tried to fix it ${maxRepairs} times and it still fails, so I have stopped there. The changes are still in the files. Fix the rest yourself, then say "continue" to check again, or say "undo the task" to put the project back as it was.`
          : "Say \"continue\" to carry on from where it is.";
  return [`${task.goal} (${task.project})`, ...lines, after].join("\n");
}
