// The work board: docs/work-board/board.json is the record; this writes the readable page from it.
//   node scripts/work-board.mjs                 writes docs/work-board/README.md
//   node scripts/work-board.mjs --html <file>   also writes a page that updates itself while open
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const at = process.argv.indexOf("--data");
const file = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(here, "..", "docs", "work-board", "board.json");
const board = JSON.parse(readFileSync(file, "utf8"));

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

const md = [`# Work board`, ``, `## ${board.initiative}`, ``, `${done} of ${board.tasks.length} tasks completed. ${summary}. Updated ${board.updated}.`, ``,
  `| Milestone | Completed | Testing | In progress | Blocked |`, `| --- | --- | --- | --- | --- |`,
  ...phases.map((phase) => `| ${phase.name} | ${phase.done} of ${phase.tasks.length} | ${count(phase.tasks, "Testing")} | ${count(phase.tasks, "In Progress")} | ${count(phase.tasks, "Blocked")} |`),
  ``, `### Known issues`, ``, ...board.knownIssues.map((issue) => `- ${issue}`), ``];
for (const [index, phase] of phases.entries()) {
  md.push(`### Phase ${index + 1}: ${phase.name}`, ``);
  for (const task of phase.tasks) {
    md.push(`#### ${task.id}. ${task.title} (${task.status})`, ``, task.description, ``,
      `- Priority: ${task.priority}. Category: ${task.category}. Depends on: ${task.depends.join(", ") || "nothing"}.`,
      `- Accepted when: ${task.acceptance}.`, `- Tested by: ${task.testing}.`,
      `- Verification: ${task.verification || "not yet"}`, ...(task.notes ? [`- Notes: ${task.notes}`] : []), ``);
  }
}
md.push(`## Earlier work on this board`, ``, ...board.earlier.map((item) => `- (${item.status}) ${item.title}${item.notes ? ` — ${item.notes}` : ""}`), ``);
writeFileSync(path.join(path.dirname(file), "README.md"), md.join("\n"));

const out = process.argv.indexOf("--html");
if (out > 0) {
  const e = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const card = (task) => `<details data-k="t${task.id}" class="${task.status.replace(" ", "")}"><summary><b>${task.id}</b><span>${e(task.title)}</span><i>${task.status}</i></summary>
<p>${e(task.description)}</p><dl><dt>Priority</dt><dd>${task.priority} · ${e(task.category)} · depends on ${task.depends.join(", ") || "nothing"}</dd>
<dt>Accepted when</dt><dd>${e(task.acceptance)}</dd><dt>Tested by</dt><dd>${e(task.testing)}</dd><dt>Verification</dt><dd>${e(task.verification || "not yet")}</dd>
${task.notes ? `<dt>Notes</dt><dd>${e(task.notes)}</dd>` : ""}</dl></details>`;
  const active = board.tasks.filter((task) => ["In Progress", "Testing", "Blocked"].includes(task.status));
  const body = `<h1>${e(board.initiative)}</h1><div class="sub">${done} of ${board.tasks.length} tasks completed · ${summary}</div>
<div class="bar"><i style="width:${(100 * done) / board.tasks.length}%"></i></div>
<h2>Now</h2>${active.map(card).join("").replace(/data-k="t/g, 'data-k="n')}
<h2>Milestones</h2><ul>${phases.map((phase) => `<li>${e(phase.name)} <i>${phase.done} of ${phase.tasks.length}</i></li>`).join("")}</ul>
<h2>Known issues</h2><ul>${board.knownIssues.map((issue) => `<li>${e(issue)}</li>`).join("")}</ul>
${phases.map((phase, index) => `<h2>Phase ${index + 1}: ${e(phase.name)}</h2>${phase.tasks.map(card).join("")}`).join("")}
<h2>Earlier work</h2>${board.earlier.map((item, n) => `<details data-k="e${n}" class="${item.status.replace(" ", "")}"><summary><span>${e(item.title)}</span><i>${item.status}</i></summary><p>${e(item.notes || "")}</p></details>`).join("")}`;
  const version = createHash("sha256").update(body).digest("hex").slice(0, 16);
  writeFileSync(process.argv[out + 1], `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Work board</title><style>
body{background:#080b12;color:#e6edf7;font:14px/1.45 Segoe UI,system-ui,sans-serif;margin:0;padding:20px 26px}
h1{font-size:17px;color:#9fd8ff;margin:0 0 4px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#9fd8ff;border-top:1px solid #2a3a55;padding-top:10px;margin:18px 0 8px}
.sub{color:#8a99b0;font-size:12px}.bar{height:8px;background:#16202f;border-radius:99px;overflow:hidden;margin:8px 0}.bar>i{display:block;height:100%;background:linear-gradient(90deg,#3ddc97,#3bd4ff)}
details{background:#0e1420;border:1px solid #1b2638;border-radius:8px;margin-bottom:4px;padding:6px 10px}summary{cursor:pointer;display:flex;gap:10px}summary span{flex:1}summary b{color:#8a99b0;min-width:20px}i{font-style:normal;color:#8a99b0;font-size:12px}
details.InProgress{border-color:#3bd4ff}details.InProgress i{color:#3bd4ff}details.Testing i{color:#b18cff}details.Completed i{color:#3ddc97}details.Blocked i{color:#ffb648}
dt{color:#8a99b0;font-size:11px;text-transform:uppercase;margin-top:6px}dd{margin:0}p{margin:6px 0}ul{margin:0;padding-left:18px}</style></head>
<body data-v="${version}">${body}<script>
const open = new Set(JSON.parse(sessionStorage.open || "[]"));
for (const d of document.querySelectorAll("details")) { d.open = open.has(d.dataset.k); d.addEventListener("toggle", () => { d.open ? open.add(d.dataset.k) : open.delete(d.dataset.k); sessionStorage.open = JSON.stringify([...open]); }); }
scrollTo(0, Number(sessionStorage.y || 0)); addEventListener("scroll", () => { sessionStorage.y = scrollY; });
setInterval(() => fetch(location.href, { cache: "no-store" }).then((r) => r.text()).then((t) => { const m = /data-v="(\\w+)"/.exec(t); if (m && m[1] !== document.body.dataset.v) location.reload(); }).catch(() => {}), 3000);
</script></body></html>`);
}
