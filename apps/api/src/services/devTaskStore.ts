// A development task: a goal for one project, split into steps that are done one at a time.
//
// One message gets a few rounds of tools and is over, so anything bigger than one change was never
// finished. A task is saved after every change to it: closing the app part-way loses the step that
// was running, which comes back as "interrupted", and nothing that was already finished.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { writeDevTaskFeed } from "./devTaskFeed.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";

/** What a step does. "change" is the only kind that asks a model; the others are the app's own work. */
export type DevStepKind = "look" | "change" | "build" | "test" | "record";
export type DevStepState = "waiting" | "running" | "done" | "failed" | "interrupted";

export type DevStep = {
  id: number;
  kind: DevStepKind;
  title: string;
  state: DevStepState;
  /** How many times it has been started. */
  tries: number;
  /** What came of the last try, in words. Never written before the try has ended. */
  result?: string;
  /** The project files it changed, from the record of what the tools wrote. */
  files?: string[];
  /** What fails, as it is given to the model that changes the code. */
  problem?: string;
  /** A change written from a fixed shape, with no model: a new Unreal C++ class. */
  scaffold?: { name: string; parent: string };
  /** A change made because a check failed after an earlier one. */
  repair?: boolean;
  /** A check run to find out what fails, before a fix: failing is not a failure of the task. */
  diagnose?: boolean;
  /** A failed check that a repair and a later check answer for. It stays on record. */
  superseded?: boolean;
};

export type DevTaskState = "waiting-for-yes" | "ready" | "done" | "failed" | "stopped";

export type DevTask = {
  id: string;
  goal: string;
  /** The folder in the workspace it works on. */
  project: string;
  state: DevTaskState;
  steps: DevStep[];
  createdAt: string;
  updatedAt: string;
  /** Everything it changed has been put back. */
  undone?: boolean;
  /** A project that did not exist: its folder is made when the writing starts. */
  fresh?: boolean;
};

export const maxDevTasks = 100;
/** A step that fails this many times ends the task: the same thing again is not going to work. */
export const maxStepTries = 3;
/** How often a task goes back to the code after a failed check, before it asks for help. */
export const maxRepairs = 2;
const maxText = 4000;

const filePath = (): string => process.env.ASSIST_DEV_TASK_FILE ?? dataFile("dev-tasks.json");

/** Newest last, for each person. */
const tasksByKey = new Map<string, DevTask[]>();
let loaded = false;

const clamp = (value: string): string => (value.length > maxText ? `${value.slice(0, maxText - 1)}…` : value);
const finished = (task: DevTask): boolean => task.state === "done" || task.state === "failed" || task.state === "stopped";

function isStep(value: unknown): value is DevStep {
  const step = value as Partial<DevStep> | null;
  return Boolean(step) && typeof step!.id === "number" && typeof step!.title === "string"
    && ["look", "change", "build", "test", "record"].includes(step!.kind as string)
    && ["waiting", "running", "done", "failed", "interrupted"].includes(step!.state as string)
    && typeof step!.tries === "number";
}

function isTask(value: unknown): value is DevTask {
  const task = value as Partial<DevTask> | null;
  return Boolean(task) && typeof task!.id === "string" && typeof task!.goal === "string" && typeof task!.project === "string"
    && ["waiting-for-yes", "ready", "done", "failed", "stopped"].includes(task!.state as string)
    && typeof task!.createdAt === "string" && typeof task!.updatedAt === "string"
    && Array.isArray(task!.steps) && task!.steps.every(isStep);
}

function load(): void {
  if (loaded) return;
  loaded = true;
  if (!existsSync(filePath())) return;
  try {
    const parsed = readProtectedJsonFile(filePath()) as { people?: Array<{ key?: unknown; tasks?: unknown[] }> };
    for (const person of parsed.people ?? []) {
      if (typeof person.key !== "string") continue;
      const tasks = (person.tasks ?? []).filter(isTask);
      // Nothing is running in a process that has only just read the file.
      for (const task of tasks) for (const step of task.steps) if (step.state === "running") step.state = "interrupted";
      tasksByKey.set(person.key, tasks);
    }
  } catch {
    // A file that cannot be read must not take the app down.
  }
}

function save(): void {
  writeDevTaskFeed([...tasksByKey.values()].flat());
  try {
    const file = filePath();
    mkdirSync(path.dirname(file), { recursive: true });
    assertProtectedJsonWritable(file);
    writeProtectedJsonFile(`${file}.tmp`, { version: 1, people: [...tasksByKey].map(([key, tasks]) => ({ key, tasks })) });
    renameSync(`${file}.tmp`, file);
    recordPersistSuccess("development tasks");
  } catch (error) {
    // Said, not swallowed: a task that will not survive a restart is worth knowing about.
    recordPersistFailure("development tasks", error);
  }
}

function touch(task: DevTask, now: Date): DevTask {
  task.updatedAt = now.toISOString();
  save();
  return task;
}

export function createDevTask(
  key: string,
  input: { goal: string; project: string; fresh?: boolean; steps: { kind: DevStepKind; title: string; diagnose?: boolean; scaffold?: DevStep["scaffold"] }[] },
  now = new Date()
): DevTask {
  load();
  if (input.steps.length === 0) throw new Error("a development task needs at least one step");
  const at = now.toISOString();
  const task: DevTask = {
    ...(input.fresh ? { fresh: true } : {}),
    id: randomUUID(),
    goal: clamp(input.goal),
    project: input.project,
    state: "waiting-for-yes",
    steps: input.steps.map((step, index) => ({
      id: index + 1, kind: step.kind, title: clamp(step.title), state: "waiting", tries: 0, ...(step.diagnose ? { diagnose: true } : {}),
      ...(step.scaffold ? { scaffold: step.scaffold } : {})
    })),
    createdAt: at,
    updatedAt: at
  };
  const tasks = [...(tasksByKey.get(key) ?? []), task];
  // The oldest finished ones go first; one still open is kept however old.
  while (tasks.length > maxDevTasks) {
    const oldest = tasks.findIndex(finished);
    tasks.splice(oldest < 0 ? 0 : oldest, 1);
  }
  tasksByKey.set(key, tasks);
  save();
  return task;
}

export function listDevTasks(key: string): DevTask[] {
  load();
  return [...(tasksByKey.get(key) ?? [])];
}

export function getDevTask(key: string, id: string): DevTask | null {
  return listDevTasks(key).find((task) => task.id === id) ?? null;
}

/** The newest task not yet finished: what "continue" means. */
export function openDevTask(key: string): DevTask | null {
  return listDevTasks(key).reverse().find((task) => !finished(task)) ?? null;
}

const settled = (step: DevStep): boolean => step.state === "done" || step.superseded === true;

export function nextDevStep(task: DevTask): DevStep | null {
  return task.steps.find((step) => !settled(step)) ?? null;
}

export const repairsMade = (task: DevTask): number => task.steps.filter((step) => step.repair).length;

/**
 * After a check that failed on a change: go back to the code, then check again. False when this is
 * not such a failure, or the task has had its repairs.
 */
export function addRepair(key: string, id: string, stepId: number, problem: string, now = new Date()): boolean {
  const task = getDevTask(key, id);
  const at = task?.steps.findIndex((step) => step.id === stepId) ?? -1;
  if (!task || task.state !== "ready" || at < 0 || repairsMade(task) >= maxRepairs) return false;
  const failed = task.steps[at];
  // A check that failed before anything was changed is not this task's to repair.
  if (failed.kind !== "test" || failed.state !== "failed" || !task.steps.slice(0, at).some((step) => step.kind === "change")) return false;
  const last = Math.max(...task.steps.map((step) => step.id));
  failed.superseded = true;
  task.steps.splice(at + 1, 0,
    { id: last + 1, kind: "change", title: `Fix what failed, attempt ${repairsMade(task) + 1} of ${maxRepairs}`, state: "waiting", tries: 0, problem: clamp(problem), repair: true },
    { id: last + 2, kind: "test", title: "Build and test again", state: "waiting", tries: 0 });
  touch(task, now);
  return true;
}

/** The person's yes: from here its steps may be run. */
export function approveDevTask(key: string, id: string, now = new Date()): DevTask | null {
  const task = getDevTask(key, id);
  if (!task || task.state !== "waiting-for-yes") return null;
  task.state = "ready";
  return touch(task, now);
}

/** Null when this is not the next step of a task that may run, or one of its steps is running already. */
export function startDevStep(key: string, id: string, stepId: number, now = new Date()): DevStep | null {
  const task = getDevTask(key, id);
  if (!task || task.state !== "ready" || task.steps.some((step) => step.state === "running")) return null;
  const step = nextDevStep(task);
  if (!step || step.id !== stepId) return null;
  step.state = "running";
  step.tries += 1;
  delete step.result;
  touch(task, now);
  return step;
}

export function finishDevStep(
  key: string, id: string, stepId: number, outcome: { ok: boolean; result: string; files?: string[]; problem?: string }, now = new Date()
): DevTask | null {
  const task = getDevTask(key, id);
  const step = task?.steps.find((candidate) => candidate.id === stepId);
  if (!task || !step || step.state !== "running") return null;
  step.state = outcome.ok ? "done" : "failed";
  step.result = clamp(outcome.result);
  // What a look at the failures found goes to the change that is to fix them.
  if (step.diagnose && outcome.problem) {
    const change = task.steps.find((candidate) => candidate.kind === "change" && candidate.state !== "done");
    if (change) change.problem = clamp(outcome.problem);
  }
  // Kept across tries: a second try that changes nothing does not unchange the first one's files.
  if (outcome.files?.length) step.files = [...new Set([...(step.files ?? []), ...outcome.files])];
  // A task stopped while this step ran stays stopped.
  if (task.state === "ready") {
    if (task.steps.every(settled)) task.state = "done";
    else if (!outcome.ok && step.tries >= maxStepTries) task.state = "failed";
  }
  return touch(task, now);
}

export function stopDevTask(key: string, id: string, now = new Date()): DevTask | null {
  const task = getDevTask(key, id);
  if (!task || finished(task)) return null;
  task.state = "stopped";
  return touch(task, now);
}

export function markDevTaskUndone(key: string, id: string, now = new Date()): DevTask | null {
  const task = getDevTask(key, id);
  if (!task) return null;
  task.undone = true;
  if (task.state !== "done") task.state = "stopped";
  return touch(task, now);
}

export function eraseDevTasks(key: string): number {
  load();
  const count = tasksByKey.get(key)?.length ?? 0;
  if (tasksByKey.delete(key)) save();
  return count;
}

/** As after a restart: what is on disk is read again. */
export function reloadDevTasksFromDisk(): void {
  tasksByKey.clear();
  loaded = false;
}
