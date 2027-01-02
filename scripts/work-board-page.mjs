// The live page of the work board. It reloads itself when the board changes, and its clocks tick in the browser.
import { createHash } from "node:crypto";
import { counted, spentSeconds, totals, words } from "./work-board-time.mjs";

const e = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (status) => status.replace(" ", "");

/** The clock data a ticking element reads: seconds counted, when it was started, and the estimate. */
const clock = (task) => `data-spent="${task.spent ?? 0}" data-since="${task.since ? Date.parse(task.since) : ""}" data-est="${(task.estimate ?? 0) * 60}" data-counted="${counted(task) ? 1 : 0}"`;

function timeChip(task, now) {
  if (task.status === "Completed") return task.spent ? `<em class="time">took ${words(spentSeconds(task, now))}</em>` : "";
  if (task.since) return `<em class="time run" ${clock(task)}></em>`;
  if (task.status === "Blocked" || task.needsYou) return `<em class="time wait">waiting on you</em>`;
  if (!task.estimate) return `<em class="time">no estimate</em>`;
  const spent = task.spent ? `${words(task.spent)} spent · ` : "";
  const left = task.estimate * 60 - (task.spent ?? 0);
  return `<em class="time">${spent}${left > 0 ? `~${words(left)} left` : `over by ${words(-left)}`}</em>`;
}

function card(task, prefix, key, now) {
  const rows = task.description === undefined
    ? `<p>${e(task.notes || "")}</p>`
    : `<p>${e(task.description)}</p><dl><dt>Priority</dt><dd>${e(task.priority)} · ${e(task.category)} · depends on ${task.depends.join(", ") || "nothing"}</dd>
<dt>Accepted when</dt><dd>${e(task.acceptance)}</dd><dt>Tested by</dt><dd>${e(task.testing)}</dd><dt>Verification</dt><dd>${e(task.verification || "not yet")}</dd>
<dt>Time</dt><dd>${task.estimate ? `estimated ${words(task.estimate * 60)}` : "not estimated"}${task.spent || task.since ? `, ${words(spentSeconds(task, now))} counted so far` : ", not timed yet"}</dd>
${task.notes ? `<dt>Notes</dt><dd>${e(task.notes)}</dd>` : ""}</dl>`;
  return `<details data-k="${prefix}${key}" data-s="${slug(task.status)}" data-text="${e(`${task.id ?? ""} ${task.title} ${task.category ?? ""}`.toLowerCase())}" class="${slug(task.status)}${task.since ? " running" : ""}">
<summary>${task.id ? `<b>${task.id}</b>` : ""}<span>${e(task.title)}</span>${timeChip(task, now)}<i>${task.status}</i></summary>${rows}</details>`;
}

const styles = `
:root{--bg:#05080f;--glass:rgba(14,22,40,.72);--line:rgba(128,168,255,.16);--text:#e8f1ff;--dim:#8a9ab5;--cyan:#3bd4ff;--violet:#8f80ff;--ok:#3ddc97;--warn:#ffb648}
*{box-sizing:border-box}
body{background:radial-gradient(900px 420px at 15% -10%,rgba(59,212,255,.13),transparent 60%),radial-gradient(800px 420px at 100% 0,rgba(143,128,255,.13),transparent 60%),var(--bg);color:var(--text);font:14px/1.45 "Segoe UI",system-ui,sans-serif;margin:0;padding:18px 22px 60px}
h1{font-size:17px;margin:0 0 10px;letter-spacing:.02em}
h2{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);margin:22px 0 8px}
.panel{position:relative;background:linear-gradient(180deg,rgba(128,168,255,.08),transparent 45%),var(--glass);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.panel::before{content:"";position:absolute;top:-1px;left:12%;right:12%;height:1px;background:linear-gradient(90deg,transparent,var(--cyan),var(--violet),transparent)}
.top{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.label{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim)}
.big{font:600 34px/1.15 Consolas,ui-monospace,monospace;font-variant-numeric:tabular-nums;margin:4px 0;color:var(--cyan)}
.big.idle{color:var(--dim);font-size:22px}
.sub{color:var(--dim);font-size:12px}
.over{color:var(--warn)}
.stale{display:none;color:var(--warn);font-size:12px;margin-top:6px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px;margin-top:12px}
.tile{padding:8px 10px;text-align:center}.tile strong{display:block;font-size:22px}.tile span{font-size:11px;color:var(--dim);text-transform:uppercase;letter-spacing:.08em}
.bar{height:8px;background:rgba(128,168,255,.12);border-radius:99px;overflow:hidden;margin:10px 0 4px;display:flex}
.bar>i{display:block;height:100%}.bar>.d{background:var(--ok)}.bar>.t{background:var(--violet)}.bar>.p{background:var(--cyan)}
.phase{display:grid;grid-template-columns:minmax(120px,190px) 1fr 110px;gap:10px;align-items:center;font-size:13px}.phase .bar{margin:4px 0}.phase .sub{text-align:right;font-variant-numeric:tabular-nums}
.meter-note{margin:-2px 0 6px}
.filters{display:flex;flex-wrap:wrap;gap:6px;margin:22px 0 4px}
button,input{font:inherit;color:var(--text);background:var(--glass);border:1px solid var(--line);border-radius:99px;padding:5px 12px}
button{cursor:pointer}button[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan)}
input{flex:1;min-width:150px}
details{background:var(--glass);border:1px solid var(--line);border-left:3px solid var(--line);border-radius:8px;margin-bottom:5px;padding:7px 10px}
summary{cursor:pointer;display:flex;gap:10px;align-items:baseline}summary span{flex:1;min-width:0}summary b{color:var(--dim);min-width:20px;font-weight:600}
i{font-style:normal;color:var(--dim);font-size:12px;white-space:nowrap}
em.time{font:normal 12px Consolas,ui-monospace,monospace;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums}
em.time.run{color:var(--cyan)}em.time.wait{color:var(--warn)}
details.InProgress{border-left-color:var(--cyan)}details.InProgress i{color:var(--cyan)}
details.Testing{border-left-color:var(--violet)}details.Testing i{color:var(--violet)}
details.Completed{border-left-color:var(--ok)}details.Completed i{color:var(--ok)}
details.Blocked{border-left-color:var(--warn)}details.Blocked i{color:var(--warn)}
details.running{border-color:var(--cyan);box-shadow:0 0 18px rgba(59,212,255,.18)}
.result{white-space:pre-wrap;font-family:Consolas,ui-monospace,monospace}
dt{color:var(--dim);font-size:11px;text-transform:uppercase;margin-top:6px}dd{margin:0}p{margin:6px 0}ul{margin:0;padding-left:18px}
[hidden]{display:none!important}`;

/* Runs in the page. Everything it shows comes from the data attributes written above; it keeps no time of its own. */
const script = `
const two = (n) => String(n).padStart(2, "0");
const stopwatch = (s) => two(Math.floor(s / 3600)) + ":" + two(Math.floor(s / 60) % 60) + ":" + two(s % 60);
const spell = (s) => s < 60 ? s + " s" : s < 3600 ? Math.floor(s / 60) + " m " + two(s % 60) + " s" : Math.floor(s / 3600) + " h " + two(Math.floor(s / 60) % 60) + " m " + two(s % 60) + " s";
const spentOf = (el) => Math.round(Number(el.dataset.spent) + (el.dataset.since ? Math.max(0, Date.now() - Number(el.dataset.since)) / 1000 : 0));
const leftOf = (el) => Number(el.dataset.est) - spentOf(el);
function tick() {
  for (const el of document.querySelectorAll("em.time.run")) {
    const left = leftOf(el);
    el.textContent = stopwatch(spentOf(el)) + (Number(el.dataset.est) ? (left >= 0 ? " · " + spell(left) + " left" : " · over by " + spell(-left)) : "");
    el.classList.toggle("over", Number(el.dataset.est) > 0 && left < 0);
  }
  for (const el of document.querySelectorAll("[data-now]")) {
    el.querySelector(".big").textContent = stopwatch(spentOf(el));
    const left = leftOf(el);
    const line = el.querySelector(".left");
    line.textContent = !Number(el.dataset.est) ? "no estimate for this one" : left >= 0 ? "about " + spell(left) + " left" : "over the estimate by " + spell(-left);
    line.classList.toggle("over", Number(el.dataset.est) > 0 && left < 0);
  }
  /* The total falls only by what a running task still had left: going over an estimate does not take time off the rest. */
  for (const el of document.querySelectorAll("[data-total]")) {
    let total = Number(el.dataset.total);
    for (const run of document.querySelectorAll("[data-now][data-counted='1']")) {
      const atBuild = Math.max(0, Number(run.dataset.est) - Number(run.dataset.atbuild));
      total -= atBuild - Math.max(0, leftOf(run));
    }
    el.textContent = spell(Math.max(0, Math.round(total)));
  }
  for (const el of document.querySelectorAll("[data-until]")) {
    const s = Math.round((Number(el.dataset.until) - Date.now()) / 1000);
    el.textContent = s <= 0 ? "Has reset since this was read." : "Resets in " + (s >= 86400 ? Math.floor(s / 86400) + " d " + Math.floor((s % 86400) / 3600) + " h" : spell(s));
  }
  for (const el of document.querySelectorAll("[data-read]")) {
    const minutes = Math.floor((Date.now() - Number(el.dataset.read)) / 60000);
    el.textContent = minutes < 1 ? "just now" : minutes < 90 ? minutes + " minutes ago" : Math.floor(minutes / 60) + " hours ago";
    el.classList.toggle("over", minutes >= 60);
  }
  const quiet = Math.floor((Date.now() - Number(document.body.dataset.built)) / 60000);
  for (const el of document.querySelectorAll(".stale")) {
    el.style.display = quiet >= 30 && document.querySelector("[data-now]") ? "block" : "none";
    el.textContent = "The board has not changed for " + quiet + " minutes, so this stopwatch may have been left running.";
  }
}
const open = new Set(JSON.parse(sessionStorage.open || "[]"));
for (const d of document.querySelectorAll("details")) { d.open = open.has(d.dataset.k); d.addEventListener("toggle", () => { d.open ? open.add(d.dataset.k) : open.delete(d.dataset.k); sessionStorage.open = JSON.stringify([...open]); }); }
const search = document.querySelector("input");
function filter() {
  const chosen = sessionStorage.filter || "all";
  const sought = search.value.trim().toLowerCase();
  sessionStorage.search = search.value;
  for (const b of document.querySelectorAll("[data-filter]")) b.setAttribute("aria-pressed", b.dataset.filter === chosen);
  for (const d of document.querySelectorAll(".list details")) {
    const statusFits = chosen === "all" || chosen.split(",").includes(d.dataset.s);
    d.hidden = !(statusFits && d.dataset.text.includes(sought));
  }
  for (const group of document.querySelectorAll(".list section")) group.hidden = !group.querySelector("details:not([hidden])");
}
for (const b of document.querySelectorAll("[data-filter]")) b.addEventListener("click", () => { sessionStorage.filter = b.dataset.filter; filter(); });
search.value = sessionStorage.search || "";
search.addEventListener("input", filter);
filter(); tick(); setInterval(tick, 1000);
scrollTo(0, Number(sessionStorage.y || 0)); addEventListener("scroll", () => { sessionStorage.y = scrollY; });
setInterval(() => fetch(location.href, { cache: "no-store" }).then((r) => r.text()).then((t) => { const m = /data-v="(\\w+)"/.exec(t); if (m && m[1] !== document.body.dataset.v) location.reload(); }).catch(() => {}), 3000);`;

/** The owner's plan limits. Only what the app reports: percentages and reset times, and money for the month. */
function usagePanel(usage) {
  if (!usage) return "";
  const meter = (label, percent, note) => `<div class="phase"><span>${e(label)}</span><div class="bar"><i class="p" style="width:${Math.min(100, percent)}%"></i></div><span class="sub">${percent}% used</span></div>
<div class="sub meter-note">${note}</div>`;
  const windows = usage.windows.map((window) => meter(window.label, window.percentUsed,
    `<span data-until="${Date.parse(window.resetsAt)}"></span>`)).join("");
  const month = usage.month
    ? meter("This month, usage credits", usage.month.percentUsed,
      `${e(usage.month.spent)} of ${e(usage.month.monthlyLimit)} ${e(usage.month.currency)} spent. Usage credits are turned ${usage.month.enabled ? "on" : "off"}.`)
    : "";
  return `<h2>Your Claude limits${usage.plan ? ` · ${e(usage.plan)} plan` : ""}</h2><div class="panel">${windows}${month}
<div class="sub">Read <span data-read="${Date.parse(usage.readAt)}"></span>; it updates when I next read it. The app reports percentages, not token counts, and there is no monthly token limit: the monthly figure is money.</div></div>`;
}

const appStates = { "waiting-for-yes": "waiting for your yes", ready: "under way", done: "done", failed: "failed", stopped: "stopped" };

/** The development tasks your app runs, from the short copy it keeps for the board. */
function appTasksPanel(feed) {
  if (!feed?.tasks?.length) return "";
  const rows = feed.tasks.map((task, n) => {
    const steps = task.steps.map((step) => `<li>${e(step.title)} <span class="sub">${e(step.state === "waiting" ? "not started" : step.state)}</span>${step.files ? `<div class="sub">${e(step.files.join(", "))}</div>` : ""}${step.result ? `<div class="sub result">${e(step.result)}</div>` : ""}</li>`).join("");
    const running = task.steps.some((step) => step.state === "running");
    const state = task.undone ? "undone" : running ? "running" : appStates[task.state] ?? task.state;
    return `<details data-k="a${n}-${e(task.updatedAt)}" class="${running ? "running" : task.state === "done" ? "Completed" : task.state === "failed" ? "Blocked" : "Testing"}"${running ? " open" : ""}><summary><span>${e(task.goal)} <span class="sub">${e(task.project)}</span></span><i>${e(state)}</i></summary><ol>${steps}</ol></details>`;
  }).join("");
  return `<h2>Your app's development tasks</h2>${rows}`;
}

export function page(board, now, usage = null, feed = null) {
  const count = (status) => board.tasks.filter((task) => task.status === status).length;
  const share = (status, of) => (100 * of.filter((task) => task.status === status).length) / (of.length || 1);
  const bar = (tasks) => `<div class="bar"><i class="d" style="width:${share("Completed", tasks)}%"></i><i class="t" style="width:${share("Testing", tasks)}%"></i><i class="p" style="width:${share("In Progress", tasks)}%"></i></div>`;
  const sum = totals(board, now);
  const running = [...board.tasks, ...board.earlier].filter((task) => task.since);

  const nowPanel = running.length
    ? running.map((task) => `<div class="panel" data-now ${clock(task)} data-atbuild="${spentSeconds(task, now)}">
<div class="label">Working on now</div><div>${task.id ? `#${task.id} ` : ""}${e(task.title)}</div><div class="big"></div><div class="sub left"></div>
<div class="sub">estimated at ${task.estimate ? words(task.estimate * 60) : "nothing yet"}</div><div class="stale"></div></div>`).join("")
    : `<div class="panel"><div class="label">Working on now</div><div class="big idle">Nothing. The stopwatch is stopped.</div>
<div class="sub">It starts again when I pick up the next task.</div></div>`;

  const leftPanel = `<div class="panel"><div class="label">Estimated working time left</div><div class="big" data-total="${sum.total}">${words(sum.total)}</div>
<div class="sub">${words(sum.tasks)} on the ${board.tasks.length} tasks · ${words(sum.earlier)} on earlier items · ${words(sum.checks)} of checks before pull requests</div>
<div class="sub">This is time spent working, not a time of day: it only passes while I am working.
${sum.waiting.length} item${sum.waiting.length === 1 ? "" : "s"} waiting on you ${sum.waiting.length === 1 ? "is" : "are"} not counted.${sum.unestimated ? ` ${sum.unestimated} not estimated.` : ""}</div></div>`;

  const tiles = [["Completed", count("Completed")], ["Testing", count("Testing")], ["In progress", count("In Progress")], ["Blocked", count("Blocked")], ["Not started", count("Backlog") + count("Ready")]]
    .map(([label, value]) => `<div class="panel tile"><strong>${value}</strong><span>${label}</span></div>`).join("");

  const phases = board.phases.map((name, index) => {
    const tasks = board.tasks.filter((task) => task.phase === index + 1);
    const left = tasks.reduce((total, task) => total + (counted(task) && task.estimate ? Math.max(0, task.estimate * 60 - spentSeconds(task, now)) : 0), 0);
    return { name, tasks, left, done: tasks.filter((task) => task.status === "Completed").length };
  });

  const waiting = sum.waiting.map((task) => `<li>${task.id ? `#${task.id} ` : ""}${e(task.title)}${task.notes ? ` <span class="sub">— ${e(task.notes)}</span>` : ""}</li>`).join("");
  const filters = [["all", "All"], ["InProgress", "In progress"], ["Testing", "Testing"], ["Blocked", "Blocked"], ["Backlog,Ready", "Not started"], ["Completed", "Completed"]]
    .map(([value, label]) => `<button type="button" data-filter="${value}">${label}</button>`).join("");

  const body = `<h1>${e(board.initiative)}</h1>
<div class="top">${nowPanel}${leftPanel}</div>
<div class="tiles">${tiles}</div>
${appTasksPanel(feed)}
${usagePanel(usage)}
${bar(board.tasks)}<div class="sub">${count("Completed")} of ${board.tasks.length} completed (green) · ${count("Testing")} being tested (violet) · ${count("In Progress")} in progress (cyan)</div>
${waiting ? `<h2>Waiting on you</h2><div class="panel"><ul>${waiting}</ul></div>` : ""}
<h2>Milestones</h2><div class="panel">${phases.map((phase) => `<div class="phase"><span>${e(phase.name)}</span>${bar(phase.tasks)}<span class="sub">${phase.done}/${phase.tasks.length} · ${phase.left ? `~${words(phase.left)}` : "—"}</span></div>`).join("")}</div>
<h2>Known issues</h2><div class="panel"><ul>${board.knownIssues.map((issue) => `<li>${e(issue)}</li>`).join("")}</ul></div>
<div class="filters">${filters}<input type="search" placeholder="Find a task" aria-label="Find a task"></div>
<div class="list">${phases.map((phase, index) => `<section><h2>${e(phase.name)}</h2>${phase.tasks.map((task) => card(task, "t", task.id, now)).join("")}</section>`).join("")}
<section><h2>Earlier work</h2>${board.earlier.map((item, n) => card(item, "e", n, now)).join("")}</section></div>`;

  // Of what the board says, not of the drawing: a running clock changes the drawing every second,
  // and the page reloaded itself each time it looked.
  const version = createHash("sha256").update(JSON.stringify([board, usage, feed])).digest("hex").slice(0, 16);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Work board</title><style>${styles}</style></head>
<body data-v="${version}" data-built="${now}">${body}<script>${script}</script></body></html>`;
}
