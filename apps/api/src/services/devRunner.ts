// Does a development task one step at a time, checking each before the next.
//
// A step is done only when what it did can be seen to have worked: a build that compiled, tests that
// passed. Anything else is a failure with its reason, and the task waits there.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildErrors, missingPackage, repairNote } from "./buildErrors.js";
import { createUnrealClass } from "./unrealClass.js";
import { readUnrealLog } from "./unrealLog.js";
import { notBuiltWords, unrealProject } from "./unrealProject.js";
import { pageProblems } from "./pageCheck.js";
import { rememberingWhatWasThere } from "./putBack.js";
import { checkPage, serverScript } from "./pageOpen.js";
import {
  addRepair, finishDevStep, getDevTask, maxRepairs, nextDevStep, repairsMade, startDevStep,
  type DevStep, type DevTask
} from "./devTaskStore.js";
import { detectProject } from "./projectDetect.js";
import { addItem, noteCheck, readProjectRecord, writeProjectRecord } from "./projectRecord.js";
import { indexProject, matchFiles } from "./projectIndex.js";
import { noteChangesOf, putBackForRetry, putBackUnfinished, rememberForRetry, snapshotBefore, takeSnapshot } from "./taskSnapshot.js";
import { earlierTry } from "./wholeFileChange.js";
import { changedChecks, readChecks, restoreChecks } from "./testGuard.js";
import { describeTestRun, detectTestCommand, runProjectTests } from "./testRunner.js";
import { workspaceRoot } from "./workspace.js";

export type StepOutcome = {
  ok: boolean;
  result: string;
  files?: string[];
  /** A failed check that changing the code could put right: what to tell whoever changes it. */
  problem?: string;
  /** Parts of a change that could not be written, so the change is not whole. */
  unmade?: string[];
};

/** Makes the change a task is for. It is the caller's, because writing code takes the model. */
export type DevChange = (task: DevTask, step: DevStep) => Promise<StepOutcome>;

export type DevRunOptions = {
  change?: DevChange;
  onStep?: (step: DevStep) => void;
  /** The turn's Stop: no further step is started. */
  cancel?: AbortSignal;
  /** Commands may run without their own yes, so a server the change wrote may be started to check it. */
  machineAccess?: boolean;
};

/** The folder a task works on: one folder of the workspace, never a path that leads elsewhere. */
function projectFolder(project: string): string | null {
  if (!project || project !== path.basename(project) || project.startsWith(".")) return null;
  const folder = path.join(workspaceRoot(), project);
  return existsSync(folder) ? folder : null;
}

async function doStep(task: DevTask, step: DevStep, change?: DevChange, mayRun = false): Promise<StepOutcome> {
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
    const caveat = !checked ? " (made; not tested, as nothing here can build or test it)" : compiledOnly ? " (compiles; not built into the game or tested)" : "";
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
  const half = putBackUnfinished(task.id, folder);
  const { scaffold } = step;
  if (scaffold) return noteChangesOf(task.id, folder, async () => writeClass(task.project, folder, scaffold));
  const outcome = await noteChangesOf(task.id, folder, () => changeKeepingChecks(task, step, folder, keepingItWorking(folder, change!, mayRun)));
  return half.length === 0 ? outcome : { ...outcome, result: `The last try was cut off partway, so what it had half done to ${half.join(", ")} was put back first.\n${outcome.result}` };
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

/**
 * A change that breaks the pages or scripts goes back to be repaired, twice at most. One that is
 * still broken is taken back out: a project that worked before is not left not working. A page is
 * also opened and looked at; what only looks wrong on it is left in place and not called done.
 */
function keepingItWorking(folder: string, change: DevChange, mayRun: boolean): DevChange {
  return async (task, step) => {
    if (unrealProject(folder)) return change(task, step);
    // Where there are tests, they say whether the code runs, and their failures come back with more to go
    // on. What they seldom see is a page and its script falling out of step.
    const tested = detectTestCommand(folder).ok;
    const problems = () => pageProblems(folder).filter((problem) => !tested || !problem.key.startsWith("parse:"));
    // Another go at a change that failed its check starts from before it, not on top of it.
    putBackForRetry(task.id, step.id, folder);
    const before = new Set(problems().map((problem) => problem.key));
    const was = new Map(indexProject(folder).map((file) => [file.relative, readFileSync(path.join(folder, file.relative))]));
    // The index leaves out .env, logs, lock files, build folders and more, so it cannot say what is new.
    const earlier = rememberingWhatWasThere(folder, was);
    const outcome = await change(task, step);
    if (!outcome.ok || outcome.files?.length === 0) return outcome;
    const files = new Set(outcome.files ?? []);
    const inProject = (file: string) => file.slice(task.project.length + 1);
    const contents = (file: string): Buffer | null => existsSync(path.join(folder, inProject(file))) ? readFileSync(path.join(folder, inProject(file))) : null;
    const restore = () => earlier.putBack([...files].map(inProject));
    const broken = () => problems().filter((problem) => !before.has(problem.key)).map((problem) => `- ${problem.text}`);
    // What reading the files finds first; only files that read are worth opening.
    const examine = async () => {
      const read = broken();
      if (read.length > 0) return { wrong: read, doubts: [] as string[], note: "" };
      // A server the project had before is one the person said yes to; one this change wrote is not.
      const was = snapshotBefore(task.id);
      const page = await checkPage(was, folder, { mayRun: mayRun || (existsSync(was) && serverScript(was) !== null) });
      return { wrong: page.broken.map((problem) => `- ${problem}`), doubts: page.doubts.map((doubt) => `- ${doubt}`), note: page.note };
    };
    // The parts the latest try could not write count against it as much as what the page shows.
    let unmade = outcome.unmade ?? [];
    let seen = await examine();
    // A retry can come out worse than what it was to repair, so the last try that broke nothing is kept.
    const sound = () => ({ contents: [...files].map((file) => [file, contents(file)] as const), seen, unmade });
    let fallback = seen.wrong.length === 0 ? sound() : null;
    for (let attempt = 0; attempt < 2 && seen.wrong.length + seen.doubts.length + unmade.length > 0; attempt += 1) {
      // Each try is made on the files as they were: built on the last one, a small model writes its
      // button and script in a second time beside the first.
      const tried = [...files].map((file) => [file, contents(file)] as const);
      restore();
      const again = await change(task, {
        ...step, repair: true,
        problem: `${earlierTry}, so the files are as they were before it. Make the whole change, without these faults:\n${[...seen.wrong, ...seen.doubts, ...unmade].join("\n")}`
      });
      const made = (again.files ?? []).some((file) => !(contents(file)?.equals(was.get(inProject(file)) ?? Buffer.alloc(0)) ?? false));
      if (!again.ok || !made) {
        // Nothing came of it: the last try is what there is to report on.
        restore();
        for (const [file, content] of tried) if (content) writeFileSync(path.join(folder, inProject(file)), content);
        break;
      }
      // The very same change again: a third try would get it a third time.
      const repeated = (again.files ?? []).every((file) => files.has(file))
        && tried.every(([file, content]) => content === null ? contents(file) === null : contents(file)?.equals(content) === true);
      files.clear();
      for (const file of again.files ?? []) files.add(file);
      if (repeated) break;
      unmade = again.unmade ?? [];
      seen = await examine();
      if (seen.wrong.length === 0) fallback = sound();
    }
    if (seen.wrong.length > 0 && fallback) {
      restore();
      files.clear();
      for (const [file, content] of fallback.contents) {
        files.add(file);
        if (content === null) continue;
        mkdirSync(path.dirname(path.join(folder, inProject(file))), { recursive: true });
        writeFileSync(path.join(folder, inProject(file)), content);
      }
      ({ seen, unmade } = fallback);
    }
    const { wrong } = seen;
    const changed = `Changed: ${[...files].join(", ")}`;
    if (wrong.length === 0 && seen.doubts.length === 0 && unmade.length === 0) return { ...outcome, files: [...files], result: seen.note ? `${changed}\n${seen.note}` : changed };
    if (wrong.length === 0) {
      const known = new Map<string, Buffer>();
      const changedFiles = [...files].map(inProject).filter((file) => {
        const content = earlier.of(file);
        if (content) known.set(file, content);
        return content !== undefined;
      });
      rememberForRetry(task.id, step.id, folder, known, changedFiles);
      return {
        ok: false,
        files: [...files],
        result: [
          changed,
          ...(seen.doubts.length > 0 ? ["I opened the page and something looks wrong:", ...seen.doubts] : []),
          ...(unmade.length > 0 ? ["Part of it was not made:", ...unmade] : []),
          `So I am not calling this done. The change is still there: say "continue" for another go from how it was before, or "undo the task" to take it out.`
        ].join("\n")
      };
    }
    restore();
    earlier.forget();
    return {
      ok: false,
      files: [],
      result: `It changed ${[...files].join(", ")}, but that broke ${task.project}:\n${wrong.join("\n")}\nI put it back as it was.`
    };
  };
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
export async function runNextDevStep(key: string, id: string, change?: DevChange, mayRun = false): Promise<(StepOutcome & { step: DevStep }) | null> {
  const task = getDevTask(key, id);
  const next = task && nextDevStep(task);
  if (!task || !next) return null;
  const step = startDevStep(key, id, next.id);
  if (!step) return null;
  let outcome: StepOutcome;
  try {
    outcome = await doStep(task, step, change, mayRun);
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
    const outcome = await runNextDevStep(key, id, options.change, options.machineAccess);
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
