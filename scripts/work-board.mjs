// The work board: docs/work-board/board.json is the record; this writes the readable page from it.
//   node scripts/work-board.mjs                 writes docs/work-board/README.md
//   node scripts/work-board.mjs --html <file>   also writes a page that updates itself while open
//   node scripts/work-board.mjs start <id>      starts that task's stopwatch (stopping any other)
//   node scripts/work-board.mjs stop            stops the stopwatch
//   node scripts/work-board.mjs estimate <id> <minutes>
//
// A usage.json beside the page (the owner's plan limits, as last read) is shown on the page only. It is account
// information, so it never goes into the board's record or the README.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page } from "./work-board-page.mjs";
import { spentSeconds, startTimer, stopTimers, totals, words } from "./work-board-time.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => { const at = args.indexOf(name); return at >= 0 ? args.splice(at, 2)[1] : undefined; };
const data = flag("--data");
const html = flag("--html");
const file = data ? path.resolve(data) : path.join(here, "..", "docs", "work-board", "board.json");
const board = JSON.parse(readFileSync(file, "utf8"));
const now = Date.now();

const [command, id, minutes] = args;
if (command) {
  if (command === "start") startTimer(board, Number(id), now);
  else if (command === "stop") stopTimers(board, now);
  else if (command === "estimate") {
    const task = board.tasks.find((candidate) => candidate.id === Number(id));
    if (!task || !(Number(minutes) > 0)) throw new Error("estimate needs a task number and a number of minutes");
    task.estimate = Number(minutes);
  } else throw new Error(`unknown command ${command}`);
  writeFileSync(file, JSON.stringify(board, null, 1).replace(/\n/g, "\r\n"));
}

for (const task of board.tasks) {
  if (!board.statuses.includes(task.status)) throw new Error(`task ${task.id}: unknown status ${task.status}`);
  // A task is completed only with what proved it written down.
  if (task.status === "Completed" && !task.verification) throw new Error(`task ${task.id}: completed without verification`);
  if (task.status === "Blocked" && !task.notes) throw new Error(`task ${task.id}: blocked without the blocker`);
}

const count = (tasks, status) => tasks.filter((task) => task.status === status).length;
const done = count(board.tasks, "Completed");
const summary = board.statuses.map((status) => `${status}: ${count(board.tasks, status)}`).join(" · ");
const phases = board.phases.map((name, index) => {
  const tasks = board.tasks.filter((task) => task.phase === index + 1);
  return { name, tasks, done: count(tasks, "Completed") };
});

const left = totals(board, now);
const md = [`# Work board`, ``, `## ${board.initiative}`, ``, `${done} of ${board.tasks.length} tasks completed. ${summary}. Updated ${board.updated}.`, ``,
  `Estimated working time left: about ${words(left.total)}, of which ${words(left.checks)} is checking before pull requests. ${left.waiting.length} items waiting on the owner are not counted.`, ``,
  `| Milestone | Completed | Testing | In progress | Blocked |`, `| --- | --- | --- | --- | --- |`,
  ...phases.map((phase) => `| ${phase.name} | ${phase.done} of ${phase.tasks.length} | ${count(phase.tasks, "Testing")} | ${count(phase.tasks, "In Progress")} | ${count(phase.tasks, "Blocked")} |`),
  ``, `### Known issues`, ``, ...board.knownIssues.map((issue) => `- ${issue}`), ``];
for (const [index, phase] of phases.entries()) {
  md.push(`### Phase ${index + 1}: ${phase.name}`, ``);
  for (const task of phase.tasks) {
    md.push(`#### ${task.id}. ${task.title} (${task.status})`, ``, task.description, ``,
      `- Priority: ${task.priority}. Category: ${task.category}. Depends on: ${task.depends.join(", ") || "nothing"}.`,
      `- Accepted when: ${task.acceptance}.`, `- Tested by: ${task.testing}.`,
      `- Verification: ${task.verification || "not yet"}`,
      `- Time: ${task.estimate ? `estimated ${words(task.estimate * 60)}` : "not estimated"}${task.spent || task.since ? `, ${words(spentSeconds(task, now))} counted` : ""}.`,
      ...(task.notes ? [`- Notes: ${task.notes}`] : []), ``);
  }
}
md.push(`## Earlier work on this board`, ``, ...board.earlier.map((item) => `- (${item.status}) ${item.title}${item.notes ? ` — ${item.notes}` : ""}`), ``);
writeFileSync(path.join(path.dirname(file), "README.md"), md.join("\n"));

if (html) {
  let usage = null;
  try {
    usage = JSON.parse(readFileSync(path.join(path.dirname(path.resolve(html)), "usage.json"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  writeFileSync(html, page(board, now, usage));
}
