// How a saved development task is put on screen. The service keeps the task; these only word it.

export type ShownDevStep = { id: number; title: string; state: "waiting" | "running" | "done" | "failed" | "interrupted"; files?: string[]; result?: string };

export type ShownDevTask = {
  id: string;
  goal: string;
  project: string;
  state: "waiting-for-yes" | "ready" | "done" | "failed" | "stopped";
  steps: ShownDevStep[];
  updatedAt: string;
  undone?: boolean;
};

/** The chip beside a task. A task that may run is only "running" when one of its steps is. */
export function devTaskState(task: ShownDevTask): { words: string; tone: "" | "ok" | "warn" | "danger" | "accent" } {
  if (task.undone) return { words: "Undone", tone: "" };
  if (task.state === "done") return { words: "Done", tone: "ok" };
  if (task.state === "failed") return { words: "Not working", tone: "danger" };
  if (task.state === "stopped") return { words: "Stopped", tone: "" };
  if (task.state === "waiting-for-yes") return { words: "Waiting for your yes", tone: "warn" };
  return task.steps.some((step) => step.state === "running") ? { words: "Working", tone: "accent" } : { words: "Not finished", tone: "warn" };
}

/** What can be said about it now, in the words the chat understands. Null while it is working, and once it is closed. */
export function devTaskAsk(task: ShownDevTask): { say: string; label: string } | null {
  if (task.state === "waiting-for-yes") return { say: "yes", label: "Answer in chat" };
  if (task.state === "ready") return task.steps.some((step) => step.state === "running") ? null : { say: "continue", label: "Continue in chat" };
  if (task.state === "done" && !task.undone && task.steps.some((step) => step.files?.length)) return { say: "undo the task", label: "Undo in chat" };
  return null;
}
