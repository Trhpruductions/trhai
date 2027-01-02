import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TRHAI_PAGE_BROWSER;
const { checkPage, pageBrowser, tryButtons } = await import("../src/services/pageOpen.js");
const skip = pageBrowser() ? false : "no browser on this PC";

const page = (body: string) => [{ path: "index.html", content: `<!DOCTYPE html><html><body>${body}</body></html>` }];
// The stopwatch the 7B wrote: the time it shows is never worked out again.
const stopwatch = (step: string) => page(`<p id="t">00:00:00</p><button onclick="start()">Start</button><button>Reset</button>
<script>let at, ms = 0; function start() { at = Date.now(); setInterval(() => { ${step} document.getElementById("t").textContent = "00:00:" + String(Math.floor(ms / 1000)).padStart(2, "0"); }, 100); }</script>`);

test("a stopwatch whose time never moves is found, and a working one is not", { skip }, async () => {
  assert.deepEqual(await tryButtons(stopwatch(""), false), ['pressing "Start" changes nothing on the page']);
  assert.deepEqual(await tryButtons(stopwatch("ms = Date.now() - at;"), false), []);
});

test("boxes are filled before pressing, and an answer in a pop-up or on a form counts", { skip }, async () => {
  const converter = page(`<input id="m" type="number"><button onclick="if (m.value) o.textContent = m.value * 1.6">Convert</button><p id="o"></p>
<form><input type="email" required><button>Send</button></form>
<script>document.querySelector("form").addEventListener("submit", () => alert("Thank you"));</script>
<button>Add</button>`);
  assert.deepEqual(await tryButtons(converter, false), ['pressing "Add" changes nothing on the page']);
});

test("a button that throws is reported", { skip }, async () => {
  const found = await tryButtons(page(`<button onclick="nothingHere()">Start</button>`), false);
  assert.ok(found?.some((fault) => /nothingHere is not defined/.test(fault)), String(found));
});

test("a reset that does not go back to zero is reported", { skip }, async () => {
  const files = page(`<p id="t">00:00</p><button onclick="t.textContent='51:40'">Reset</button>`);
  assert.deepEqual(await tryButtons(files, false), ['pressing "Reset" does not put the time back to zero']);
});

test("a button named in the request is looked for among the buttons, not in the code", { skip }, async () => {
  const files = page(`<div class="lap"></div><button id="go" onclick="this.textContent='Pause'">Start</button><button>Reset</button><script>function lap() {}</script>`);
  assert.deepEqual(await tryButtons(files, false, ["start", "pause", "reset", "lap"]), ["there is no lap button"]);
});

// Written by the 7B on this PC: Stop and Lap are switched off and nothing ever switches them on.
const timer = (onStart: string, onStop: string, off = "") => page(`<p id="t">00:00</p><button onclick="go()">Start</button>
<button id="s" ${off} onclick="${onStop}">Stop</button><button id="l" ${off} onclick="t.nextElementSibling; list.innerHTML += '<li>' + t.textContent + '</li>'">Lap</button><ul id="list"></ul>
<script>let n = 0, tick; function go() { ${onStart} tick = setInterval(() => { n += 1; t.textContent = "00:" + String(Math.floor(n / 10)).padStart(2, "0"); }, 100); }</script>`);

test("a timer is started, lapped and stopped", { skip }, async () => {
  assert.deepEqual(await tryButtons(timer("", "clearInterval(tick)"), false), []);
  assert.deepEqual(await tryButtons(timer("s.disabled = l.disabled = false;", "clearInterval(tick)", "disabled"), false), []);
  assert.deepEqual(await tryButtons(timer("", "clearInterval(tick)", "disabled"), false),
    ['the "Stop" button stays switched off while it runs', 'the "Lap" button stays switched off while it runs']);
  assert.deepEqual(await tryButtons(timer("", ""), false), ['pressing "Stop" does not stop the time']);
});

test("after a change, a button it broke is sent back and an old fault is only said", { skip }, async () => {
  const folder = (body: string) => {
    const at = mkdtempSync(path.join(os.tmpdir(), "press-change-"));
    writeFileSync(path.join(at, "index.html"), page(body)[0].content);
    return at;
  };
  const works = '<p id="o"></p><button onclick="o.textContent+=1">Add</button><button>Send</button>';
  const broke = '<p id="o"></p><button>Add</button><button>Send</button>';
  const seen = await checkPage(folder(works), folder(broke), { mayRun: false });
  assert.deepEqual(seen.broken, ['When its buttons are pressed: pressing "Add" changes nothing on the page']);
  assert.match(seen.note, /I still find: pressing "Send" changes nothing/);
});
