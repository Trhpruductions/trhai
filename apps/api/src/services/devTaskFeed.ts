// The development tasks, copied in plain words for the work board on this PC.
//
// The saved tasks are kept in the app's own data, which the board cannot read. This writes a short copy into the
// workspace, and only when the board has made its folder there: nothing is written for anyone who runs no board.
// It is rewritten from the tasks as they stand on every change, so what is erased there is gone here too.

import { existsSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DevTask } from "./devTaskStore.js";
import { workspaceRoot } from "./workspace.js";

const shownTasks = 8;
const shortLines = 4;

const short = (text: string, length: number): string => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

export const devTaskFeedFolder = (): string => path.join(workspaceRoot(), ".aethqorin", "board");

export function writeDevTaskFeed(tasks: DevTask[], now = new Date()): void {
  try {
    const folder = devTaskFeedFolder();
    if (!existsSync(folder)) return;
    const shown = [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, shownTasks).map((task) => ({
      goal: short(task.goal, 300),
      project: task.project,
      state: task.state,
      ...(task.undone ? { undone: true } : {}),
      updatedAt: task.updatedAt,
      steps: task.steps.map((step) => ({
        title: short(step.title, 200),
        state: step.state,
        ...(step.files?.length ? { files: step.files.slice(0, 10) } : {}),
        ...(step.result ? { result: short(step.result.split("\n").slice(0, shortLines).join("\n"), 500) } : {})
      }))
    }));
    const file = path.join(folder, "dev-tasks.json");
    writeFileSync(`${file}.tmp`, JSON.stringify({ updatedAt: now.toISOString(), tasks: shown }, null, 1));
    renameSync(`${file}.tmp`, file);
  } catch {
    // A copy for looking at: failing to write it must not stop a task.
  }
}
