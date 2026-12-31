// What a step of a plan left on disk, looked at before the step is called done.
//
// A step's own reply was the only evidence that it happened (workPlan.ts stepSucceeded). A tool that
// writes a file says where it landed (ToolResult.path); this keeps those paths for the step that is
// running, and afterwards looks for each file. One that is not there - or that a maker left empty -
// means the step did not happen, whatever the reply says, and the plan stops there like any other
// step that failed.
//
// The same goes for what a step adds to a list: a task, a calendar event, a schedule. The tool
// that added it says which (ToolResult.made), and after the step it is looked for in its list.
//
// The paths are kept per step through AsyncLocalStorage, not per conversation: two requests in one
// conversation at once must not see each other's files, and a step with no conversation id is
// checked too. Outside a plan nothing is kept.

import { AsyncLocalStorage } from "node:async_hooks";
import { statSync } from "node:fs";
import path from "node:path";
import { resolveInWorkspace } from "./workspace.js";

export type StepFile = { tool: string; path: string };

/** Something a tool added to one of the person's lists, by the id the list keeps it under. */
export type StepItem = { kind: "task" | "event" | "schedule"; id: string; name: string };

const watched = new AsyncLocalStorage<{ files: StepFile[]; items: StepItem[] }>();

/** Called for every tool that ran and named the file it wrote. Nothing is kept unless a step is being watched. */
export function noteStepFile(tool: string, shownPath: string): void {
  const files = watched.getStore()?.files;
  if (!files || !shownPath) return;
  if (!files.some((file) => file.tool === tool && file.path === shownPath)) files.push({ tool, path: shownPath });
}

/** Called for every tool that ran and added something to a list. Nothing is kept unless a step is being watched. */
export function noteStepItem(item: StepItem): void {
  const items = watched.getStore()?.items;
  if (!items || !item.id) return;
  if (!items.some((kept) => kept.kind === item.kind && kept.id === item.id)) items.push(item);
}

/** Run one step, and return with it the files its tools said they wrote and the items they said they added. */
export async function watchingStep<T>(run: () => Promise<T>): Promise<{ result: T; files: StepFile[]; items: StepItem[] }> {
  const files: StepFile[] = [];
  const items: StepItem[] = [];
  const result = await watched.run({ files, items }, run);
  return { result, files, items };
}

/** The tools that take an item of a kind away on purpose: a step that ran one is not judged for that kind. */
const takesAway: Record<StepItem["kind"], readonly string[]> = {
  task: ["remove_task", "complete_task"],
  event: ["remove_event"],
  schedule: []
};

/** How each list is read now. A kind with no reader here (no session, say) is not judged. */
export type StepLists = Partial<Record<StepItem["kind"], () => ReadonlyArray<{ id: string }>>>;

/** The items a step's tools reported adding that are not in their list now. */
export function goneAfterStep(items: StepItem[], toolsUsed: Array<{ name: string }> = [], lists: StepLists = {}): StepItem[] {
  const gone: StepItem[] = [];
  for (const kind of [...new Set(items.map((item) => item.kind))]) {
    if (toolsUsed.some((tool) => takesAway[kind].includes(tool.name))) continue;
    const read = lists[kind];
    if (!read) continue;
    let ids: Set<string>;
    try {
      ids = new Set(read().map((entry) => entry.id));
    } catch {
      // A list that cannot be read now says nothing either way.
      continue;
    }
    gone.push(...items.filter((item) => item.kind === kind && !ids.has(item.id)));
  }
  return gone;
}

const listOf: Record<StepItem["kind"], string> = { task: "your tasks", event: "your calendar", schedule: "your schedules" };

/** What the report says for a step whose added item is not in its list. */
export function goneItemsNote(gone: StepItem[]): string {
  const shown = gone.slice(0, 3);
  const names = shown.map((item) => `"${item.name}"`).join(", ") + (gone.length > 3 ? ` and ${gone.length - 3} more` : "");
  const lists = [...new Set(shown.map((item) => listOf[item.kind]))].join(" or ");
  return gone.length === 1
    ? `It reported adding ${names}, but it is not in ${lists} now.`
    : `It reported adding ${names}, but they are not in ${lists} now.`;
}

/** These write what they are given, and an empty file can be what was asked for. Every other tool here makes a file with something in it. */
const mayWriteNothing = new Set(["write_file", "edit_file", "move_file"]);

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
  if (toolsUsed.some((tool) => tool.name === "run_command" || tool.name === "move_file")) return [];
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
