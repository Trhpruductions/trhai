// Time on the work board: a stopwatch per task, and how much working time is left.
//
// `estimate` is minutes of working time, `spent` is seconds already counted, `since` is when a running stopwatch was
// started. A stopwatch runs only while a task is really being worked on: it is started and stopped by hand
// (`work-board.mjs start <id>`, `stop`), never inferred from a task's status.

/** The full check before a pull request (about 6 minutes here) and the two on GitHub (about 14), once per group. */
export const checkMinutes = 20;
export const tasksPerCheck = 5;

export function spentSeconds(task, now) {
  const running = task.since ? Math.max(0, (now - Date.parse(task.since)) / 1000) : 0;
  return Math.round((task.spent ?? 0) + running);
}

export function startTimer(board, id, now) {
  const task = board.tasks.find((candidate) => candidate.id === id);
  if (!task) throw new Error(`no task ${id}`);
  if (task.status === "Completed") throw new Error(`task ${id} is already completed`);
  // One thing at a time: whatever was running is stopped and keeps its time.
  stopTimers(board, now);
  task.since = new Date(now).toISOString();
  if (task.status === "Backlog" || task.status === "Ready") task.status = "In Progress";
}

export function stopTimers(board, now) {
  for (const task of [...board.tasks, ...board.earlier]) {
    if (!task.since) continue;
    task.spent = spentSeconds(task, now);
    delete task.since;
  }
}

/** Left to do by me: not completed, not blocked, and not waiting for a yes from the owner. */
export const counted = (task) => task.status !== "Completed" && task.status !== "Blocked" && !task.needsYou;

export function remainingSeconds(task, now) {
  if (!counted(task) || !task.estimate) return 0;
  return Math.max(0, task.estimate * 60 - spentSeconds(task, now));
}

export function totals(board, now) {
  const tasks = board.tasks.filter(counted);
  const earlier = board.earlier.filter(counted);
  const sum = (list) => list.reduce((total, task) => total + remainingSeconds(task, now), 0);
  const checks = Math.ceil((tasks.length + earlier.length) / tasksPerCheck) * checkMinutes * 60;
  const waiting = [...board.tasks, ...board.earlier].filter((task) => task.status !== "Completed" && (task.status === "Blocked" || task.needsYou));
  const unestimated = [...tasks, ...earlier].filter((task) => !task.estimate).length;
  return { tasks: sum(tasks), earlier: sum(earlier), checks, total: sum(tasks) + sum(earlier) + checks, waiting, unestimated };
}

/** "3 h 05 m", "12 m", "under a minute". */
export function words(seconds) {
  if (seconds < 60) return "under a minute";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} m` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} m`;
}
