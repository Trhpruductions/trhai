// What a step of a plan left on disk, looked at before the step is called done.
//
// A step's own reply was the only evidence that it happened (workPlan.ts stepSucceeded). A tool that
// writes a file says where it landed (ToolResult.path); this keeps those paths for the step that is
// running, and afterwards looks for each file. One that is not there - or that a maker left empty -
// means the step did not happen, whatever the reply says, and the plan stops there like any other
// step that failed.
//
// The paths are kept per step through AsyncLocalStorage, not per conversation: two requests in one
// conversation at once must not see each other's files, and a step with no conversation id is
// checked too. Outside a plan nothing is kept.

import { AsyncLocalStorage } from "node:async_hooks";
import { statSync } from "node:fs";
import path from "node:path";
import { resolveInWorkspace } from "./workspace.js";

export type StepFile = { tool: string; path: string };

const stepFiles = new AsyncLocalStorage<StepFile[]>();

/** Called for every tool that ran and named the file it wrote. Nothing is kept unless a step is being watched. */
export function noteStepFile(tool: string, shownPath: string): void {
  const files = stepFiles.getStore();
  if (!files || !shownPath) return;
  if (!files.some((file) => file.tool === tool && file.path === shownPath)) files.push({ tool, path: shownPath });
}

/** Run one step, and return with it the files its tools said they wrote. */
export async function watchingStep<T>(run: () => Promise<T>): Promise<{ result: T; files: StepFile[] }> {
  const files: StepFile[] = [];
  const result = await stepFiles.run(files, run);
  return { result, files };
}

/** These write what they are given, and an empty file can be what was asked for. Every other tool here makes a file with something in it. */
const mayWriteNothing = new Set(["write_file", "edit_file"]);

/** Where a path a tool reported is on disk: in the workspace, or absolute. Null when that cannot be told, and then it is not judged. */
function onDisk(shownPath: string): string | null {
  const inside = resolveInWorkspace(shownPath);
  if (inside) return inside;
  return path.isAbsolute(shownPath) ? path.resolve(shownPath) : null;
}

/**
 * The files a step's tools reported writing that are not there now (or are empty, from a tool that
 * never makes an empty file), as the tools named them.
 *
 * A command run in the same step can move or remove anything, on purpose, so a step that ran one
 * is not judged.
 */
export function missingAfterStep(files: StepFile[], toolsUsed: Array<{ name: string }> = []): string[] {
  if (toolsUsed.some((tool) => tool.name === "run_command")) return [];
  const missing: string[] = [];
  for (const file of files) {
    const full = onDisk(file.path);
    if (!full) continue;
    let size: number | null = null;
    try {
      const stat = statSync(full);
      size = stat.isFile() ? stat.size : null;
    } catch {
      size = null;
    }
    const there = size !== null && (size > 0 || mayWriteNothing.has(file.tool));
    if (!there && !missing.includes(file.path)) missing.push(file.path);
  }
  return missing;
}

/** What the report says for a step whose file is not there. */
export function missingFilesNote(missing: string[]): string {
  const names = missing.slice(0, 3).join(", ") + (missing.length > 3 ? ` and ${missing.length - 3} more` : "");
  return missing.length === 1
    ? `It reported writing ${names}, but that file is not there (or is empty).`
    : `It reported writing ${names}, but those files are not there (or are empty).`;
}
