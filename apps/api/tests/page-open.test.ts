import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// The other tests run with no browser; these are about what the browser sees.
delete process.env.TRHAI_PAGE_BROWSER;
const { checkPage, compare, keepsDataElsewhere, pageBrowser } = await import("../src/services/pageOpen.js");
const { workspaceRoot } = await import("../src/services/workspace.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { armCommandsFor, disarmCommands } = await import("../src/services/commandRunner.js");
const { fakeEngine } = await import("./helpers/fakeEngine.js");
const { putBackForRetry, rememberForRetry } = await import("../src/services/taskSnapshot.js");

const none = !pageBrowser() && "no Edge or Chrome on this PC";

const project = (name: string, files: Record<string, string>): string => {
  const folder = path.join(workspaceRoot(), name);
  for (const [relative, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
    writeFileSync(path.join(folder, relative), text);
  }
  return folder;
};

const server = `import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
createServer((request, response) => {
  if (request.url === "/todos") {
    writeFileSync("asked.txt", "yes");
    return response.end(JSON.stringify(["Buy milk", "Call the bank", "Wash the car"]));
  }
  if (request.url !== "/") return response.writeHead(404).end();
  response.writeHead(200, { "content-type": "text/html" }).end(readFileSync("public/index.html"));
}).listen(process.env.PORT ?? 4400);
`;
const page = (extra: string, script: string) => `<!doctype html><title>Todos</title><ul id="list"></ul>${extra}<script>
  async function draw() {
    const todos = await (await fetch("/todos")).json();
    for (const todo of todos) document.getElementById("list").append(Object.assign(document.createElement("li"), { textContent: todo }));
    ${script}
  }
  draw();
</script>`;
const todos = (name: string, index: string) => project(name, { "package.json": `{"type":"module"}`, "server.js": server, "public/index.html": index });

test("a count worked out before the list arrives is not passed off as done; one drawn with the list is", { skip: none, timeout: 90_000 }, async () => {
  const before = todos("count-before", page("", ""));
  const early = todos("count-early", page(`<p id="count"></p>`, "").replace("draw();\n", `draw();\n  document.getElementById("count").textContent = "Todos left: " + document.querySelectorAll("li").length;\n`));
  const wrong = await checkPage(before, early, { mayRun: true });
  assert.deepEqual(wrong.broken, []);
  assert.match(wrong.doubts.join(), /says "Todos left: 0".*3 rows/);

  const late = todos("count-late", page(`<p id="count"></p>`, `document.getElementById("count").textContent = "Todos left: " + todos.length;`));
  const right = await checkPage(before, late, { mayRun: true });
  assert.deepEqual([right.broken, right.doubts], [[], []]);
  assert.match(right.note, /loads with no new errors\. New on it: "Todos left: 3"/);
  // It ran on a copy: what the server wrote is not in the project.
  assert.equal(existsSync(path.join(late, "asked.txt")), false);
});

test("an error on opening, or on using a new button, is found; one that was there before is not", { skip: none, timeout: 90_000 }, async () => {
  const before = project("error-before", { "index.html": `<p>Hello</p><script>missingBefore();</script>` });
  const opens = project("error-opens", { "index.html": `<p>Hello</p><script>missingBefore();</script><script>document.querySelector("#gone").remove();</script>` });
  const found = await checkPage(before, opens, { mayRun: false });
  assert.equal(found.broken.length, 1);
  assert.match(found.broken[0], /TypeError/);

  const pressed = project("error-pressed", { "index.html": `<p>Hello</p><button id="go">Go</button><script>missingBefore();</script><script>document.getElementById("go").onclick = () => clearEverything();</script>` });
  assert.match((await checkPage(before, pressed, { mayRun: false })).broken.join(), /clearEverything is not defined/);
});

test("a server the change wrote is not started without a yes, and the packages of the project are left alone", { skip: none, timeout: 90_000 }, async () => {
  const before = project("new-server-before", { "public/index.html": "<p>Hi</p>" });
  const after = todos("new-server-after", page("", ""));
  writeFileSync(path.join(after, "marker.txt"), "here");
  mkdirSync(path.join(after, "node_modules", "kept"), { recursive: true });
  writeFileSync(path.join(after, "node_modules", "kept", "index.js"), "kept");
  const held = await checkPage(before, after, { mayRun: false });
  assert.match(held.note, /could not open the page.*not said yes/);
  await checkPage(before, after, { mayRun: true });
  assert.equal(readFileSync(path.join(after, "node_modules", "kept", "index.js"), "utf8"), "kept");
  assert.equal(existsSync(path.join(after, "asked.txt")), false);
});

test("nothing is opened that has no page, and a page that needs building is said to", { skip: none, timeout: 60_000 }, async () => {
  const empty = project("no-page-before", { "keep.txt": "" });
  const api = project("no-page", { "server.js": server });
  assert.deepEqual(await checkPage(empty, api, { mayRun: true }), { broken: [], doubts: [], note: "" });
  const built = project("to-build", { "index.html": `<div id="root"></div><script type="module" src="/main.jsx"></script>`, "main.jsx": "export default 1;" });
  assert.match((await checkPage(empty, built, { mayRun: true })).note, /has to be built/);
});

test("what only the internet would have given is not called broken", () => {
  const seen = { errors: [] as string[], lines: ["Hello"], lists: [] as number[], ticked: false, controls: [] as string[], offline: false };
  const result = compare(seen, { ...seen, errors: ["ReferenceError: axios is not defined"], offline: true });
  assert.deepEqual(result.broken, []);
  assert.match(result.note, /could not check it/);
  // Money and clock noughts are not a count of nothing.
  const list = { ...seen, lists: [3] };
  assert.deepEqual(compare(seen, { ...list, lines: ["Hello", "Total: $0.00", "0:00 left", "3 days left"] }).doubts, []);
  // A count of what is left has to be one a list on the page could give.
  const says = (line: string, page = list) => compare(seen, { ...page, lines: ["Hello", line] }).doubts.length;
  assert.deepEqual([says("Todos left: 2"), says("0 items remaining"), says("Todos left: 3"), says("3 tasks left")], [1, 1, 0, 0]);
  assert.equal(says("Todos left: 2", { ...list, ticked: true }), 0, "one of the three is ticked off");
  assert.equal(says("Todos left: 2", { ...list, lists: [3, 2] }), 0, "it counts the other list");
});

// The whole job from chat, with a stand-in for the model and a real browser.
const early = page(`<p id="count"></p>`, "").replace("draw();\n", `draw();\n  document.getElementById("count").textContent = "Todos left: " + document.querySelectorAll("li").length;\n`);
const late = page(`<p id="count"></p>`, `document.getElementById("count").textContent = "Todos left: " + todos.length;`);

const job = async (name: string, rewrites: (asked: string) => string) => {
  todos(name, page("", ""));
  disarmCommands();
  const prompts: string[] = [];
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => {
      if (request.messages?.some((message) => message.role === "tool")) return { message: { content: "Done." } };
      const asked = request.messages?.map((message) => message.content).join("\n") ?? "";
      prompts.push(asked);
      return { message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: `${name}/public/index.html`, content: rewrites(asked) } } }] } };
    }
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  const ask = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: name, userMessage });
  const close = async () => { delete process.env.TRHAI_ENGINE_URL; await engine.close(); };
  const asked = await ask(`add a count of the todos left to ${name}`);
  return { asked, done: await ask("yes"), ask, close, prompts };
};

test("a change that opens wrong is sent back, and is done once the page is right", { skip: none, timeout: 120_000 }, async () => {
  const { asked, done, close, prompts } = await job("tally-fixed-app", (prompt) => (/says "Todos left: 0"/.test(prompt) ? late : early));
  try {
    assert.match(asked.assistantMessage, /starts its server to open the page[\s\S]*Say yes/);
    assert.ok(prompts.some((prompt) => /says "Todos left: 0"/.test(prompt)), "what the page said goes back to the model");
    assert.match(done.assistantMessage, /I opened the page: it loads with no new errors\. New on it: "Todos left: 3"[\s\S]*All steps are done\./);
    assert.match(done.assistantMessage, /shows it loads, not that it does what you asked/);
  } finally {
    await close();
  }
});

test("a page that still looks wrong is not called done, and can be taken back", { skip: none, timeout: 120_000 }, async () => {
  const { done, ask, close } = await job("tally-stuck-app", () => early);
  try {
    assert.equal(done.strategy, "failed", done.assistantMessage);
    assert.match(done.assistantMessage, /something looks wrong[\s\S]*Todos left: 0[\s\S]*not calling this done/);
    assert.doesNotMatch(done.assistantMessage, /All steps are done/);
    assert.match((await ask("undo the task")).assistantMessage, /Put back as it was: public\/index\.html/);
  } finally {
    await close();
  }
});

// One edit asked for in chat, with no task and no list of steps.
test("a single edit that breaks the page is not passed off as done; a good one says the page was opened", { skip: none, timeout: 120_000 }, async () => {
  project("one-off-app", { "index.html": "<!doctype html><title>Sum</title><p>Sum</p><script>window.ready = true;</script>" });
  armCommandsFor(60_000);
  let next = "";
  const engine = await fakeEngine({
    models: ["qwen3:4b"],
    reply: (request) => (request.messages?.some((message) => message.role === "tool")
      ? { message: { content: "Done, the button is in." } }
      : { message: { content: "", tool_calls: [{ function: { name: "write_file", arguments: { path: "one-off-app/index.html", content: next } } }] } })
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  const ask = (userMessage: string) => runAssistantOrchestrator({ mode: "general", sessionId: "one-off", userMessage });
  try {
    next = `<!doctype html><title>Sum</title><p>Sum</p><button id="go">Go</button><script>document.getElementById("gone").onclick = null;</script>`;
    const broke = await ask("write the file one-off-app/index.html with a go button");
    assert.match(broke.assistantMessage, /^I opened one-off-app's page and it is not right:\n- When the page is opened: TypeError[\s\S]*this is not done/);

    next = `<!doctype html><title>Sum</title><p>Sum</p><button id="go">Go</button><script>document.getElementById("go").onclick = () => {};</script>`;
    const worked = await ask("write the file one-off-app/index.html again with a working go button");
    assert.match(worked.assistantMessage, /I opened the page: it loads with no new errors\./);
    assert.doesNotMatch(worked.assistantMessage, /not right/);
  } finally {
    disarmCommands();
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

// Seen in the installed app on 2026-12-31: with nothing on the list, a count that never counts
// reads 0 and looks right.
const listPage = (script: string) => `<!doctype html><title>List</title><form id="add"><input name="title" placeholder="title"><button type="submit">Add</button></form>
<ul id="list"></ul><div id="left">Todos left: 0</div><script>
const list = document.getElementById("list"), left = document.getElementById("left");
const items = JSON.parse(localStorage.getItem("items") || "[]");
const count = () => { left.textContent = "Todos left: " + list.children.length; };
const row = (title) => { const li = document.createElement("li"); li.textContent = title; list.appendChild(li); };
const add = (title) => { items.push(title); localStorage.setItem("items", JSON.stringify(items)); row(title); };
${script}
</script>`;

test("an empty list does not hide a count that never counts: items are added and the page reloaded", { skip: none, timeout: 120_000 }, async () => {
  const was = project("count-was", { "index.html": listPage(`setTimeout(() => items.forEach(row), 50); document.getElementById("add").onsubmit = (e) => { e.preventDefault(); add(e.target.title.value); };`) });

  const wrong = project("count-wrong", { "index.html": listPage(`document.getElementById("add").addEventListener("submit", count); document.addEventListener("DOMContentLoaded", count);
setTimeout(() => items.forEach(row), 50); document.getElementById("add").onsubmit = (e) => { e.preventDefault(); add(e.target.title.value); };`) });
  const caught = await checkPage(was, wrong, { mayRun: false });
  assert.deepEqual(caught.broken, []);
  assert.equal(caught.doubts.length, 1);
  assert.match(caught.doubts[0], /does not follow the list\.[\s\S]*After I added 2 items[\s\S]*After a reload, with 2 rows/);

  const right = project("count-right", { "index.html": listPage(`setTimeout(() => { items.forEach(row); count(); }, 50); document.getElementById("add").onsubmit = (e) => { e.preventDefault(); add(e.target.title.value); count(); };`) });
  const passed = await checkPage(was, right, { mayRun: false });
  assert.deepEqual(passed.doubts, []);
  assert.match(passed.note, /added two items and reloaded it, and its count kept up/);
});

test("a count with no way to add an item is said to be unchecked, and a database is left alone", { skip: none, timeout: 120_000 }, async () => {
  const bare = project("count-bare", { "index.html": `<!doctype html><title>List</title><div>Todos left: 0</div>` });
  const seen = await checkPage(path.join(bare, "not-there"), bare, { mayRun: false });
  assert.match(seen.note, /that number is not checked: it has no form I could add an item with/);

  assert.equal(keepsDataElsewhere(project("uses-db", { "package.json": JSON.stringify({ dependencies: { mysql2: "^3.0.0" } }) })), true);
  assert.equal(keepsDataElsewhere(project("calls-out", { "server.js": `await fetch("https://api.example.com/items", { method: "POST" });` })), true);
  assert.equal(keepsDataElsewhere(project("own-files", { "server.js": 'const base = "http://" + request.headers.host; fetch("http://localhost:4400/api");' })), false);
});

// Seen in the installed app: retries built on the failed try, and the model wrote its button in three times.
test("each new try starts from the page as it was, and so does one asked for with continue", { skip: none, timeout: 180_000 }, async () => {
  const onDisk: string[] = [];
  const { done, ask, close, prompts } = await job("tally-again-app", () => {
    onDisk.push(readFileSync(path.join(workspaceRoot(), "tally-again-app/public/index.html"), "utf8"));
    return early;
  });
  try {
    assert.match(done.assistantMessage, /not calling this done[\s\S]*from how it was before/);
    assert.ok(prompts.some((prompt) => /An earlier try at this was taken out again/.test(prompt)), "the next try is told why");
    const before = onDisk.length;
    assert.ok(before >= 3, `three tries, saw ${before}`);
    await ask("continue");
    assert.ok(onDisk.length > before, "continue tries again");
    assert.ok(onDisk.every((text) => text === page("", "")), "every try found the page as it was");
    assert.match(readFileSync(path.join(workspaceRoot(), "tally-again-app/public/index.html"), "utf8"), /querySelectorAll/);
  } finally {
    await close();
  }
});

test("a failed try is not taken out from under an edit made by hand", () => {
  const folder = project("by-hand-app", { "index.html": "tried" });
  const file = path.join(folder, "index.html");
  rememberForRetry("by-hand", 1, folder, new Map([["index.html", Buffer.from("before")]]), ["index.html"]);
  writeFileSync(file, "mine now");
  assert.deepEqual(putBackForRetry("by-hand", 1, folder), []);
  assert.equal(readFileSync(file, "utf8"), "mine now");
  rememberForRetry("by-hand", 2, folder, new Map([["index.html", Buffer.from("before")]]), ["index.html"]);
  assert.deepEqual(putBackForRetry("by-hand", 2, folder), ["index.html"]);
  assert.equal(readFileSync(file, "utf8"), "before");
});

test("a new button that takes the page away is found; one that shows something else is not", { skip: none, timeout: 120_000 }, async () => {
  const tabs = (button: string, rest: string) => `<!doctype html><title>Tabs</title><h1>List</h1><nav><button type="button">Todos</button>${button}</nav>
<section id="a"><form><label>title</label><input><label>about</label><textarea></textarea><button type="button">Add</button></form><ul><li>One</li><li>Two</li><li>Three</li></ul></section>${rest}`;
  const was = project("blank-was", { "index.html": tabs("", "") });
  const broken = project("blank-broken", { "index.html": tabs(`<button type="button" id="go">Count</button>`, `<script>document.getElementById("go").onclick = () => { document.getElementById("a").hidden = true; };</script>`) });
  assert.match((await checkPage(was, broken, { mayRun: false })).doubts.join(), /Pressing "Count" takes most of the page away/);
  const view = project("blank-view", { "index.html": tabs(`<button type="button" id="go">Stats</button>`, `<section id="b" hidden><p>3 things to do</p></section><script>document.getElementById("go").onclick = () => { document.getElementById("a").hidden = true; document.getElementById("b").hidden = false; };</script>`) });
  assert.deepEqual((await checkPage(was, view, { mayRun: false })).doubts, []);
});

test("a new button is named, not read as the line it shares with the old one", () => {
  const before = { errors: [], offline: false, lines: ["Tip Calculator", "Calculate"], lists: [], ticked: false, controls: ["button|go|||Calculate"] };
  const after = { ...before, lines: ["Tip Calculator", "Calculate Reset"], controls: ["button|go|||Calculate", "button|reset|||Reset"] };
  assert.match(compare(before, after).note, /New on it: a "Reset" button\.$/);
});
