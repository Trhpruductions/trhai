import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { devRequest } from "../src/services/devRequest.js";
import { pageProblems } from "../src/services/pageCheck.js";
import { applyEdit, editsInReply, filesInReply, onlyPartOf } from "../src/services/wholeFileChange.js";
import { runAssistantOrchestrator } from "../src/services/orchestrator.js";
import { workspaceRoot } from "../src/services/workspace.js";
import { fakeEngine } from "./helpers/fakeEngine.js";

const root = workspaceRoot();
const put = (file: string, body: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), body); };
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const page = (boxes: string, ids: string[]) => [
  "<!doctype html>", "<html>", "<body>", boxes, "<button id=\"go\">=</button>", "<div id=\"result\"></div>", "<script>",
  "document.getElementById(\"go\").addEventListener(\"click\", () => {",
  ...ids.map((id) => `  const ${id} = Number(document.getElementById("${id}").value);`),
  `  document.getElementById("result").textContent = String(${ids.join(" + ")});`,
  "});", "</script>", "</body>", "</html>", ""
].join("\n");

const before = page("<input id=\"a\"><input id=\"b\">", ["a", "b"]);
// What the app's model did on 2026-12-31: new boxes on the page, the script still reading the old ones.
const half = page("<input id=\"bill\"><input id=\"percent\">", ["a", "b"]);
const whole = page("<input id=\"bill\"><input id=\"percent\">", ["bill", "percent"]);

const project = (name: string) => {
  put(`${name}/index.html`, before);
  put(`${name}/server.js`, "import { createServer } from 'node:http';\ncreateServer((q, r) => r.end('ok')).listen(0);\n");
  put(`${name}/package.json`, JSON.stringify({ name, type: "module" }));
};
const sent = (text: string) => ({ message: { content: `=== index.html ===\n\`\`\`\n${text}\`\`\`\n` } });
const request = "In my sum-page project, change it so I type the bill and a percent.";

test("a page whose script looks for boxes that are gone is found out", () => {
  project("checked-page");
  const folder = path.join(root, "checked-page");
  assert.deepEqual(pageProblems(folder), []);
  put("checked-page/index.html", half);
  const found = pageProblems(folder).map((problem) => problem.text).join("\n");
  assert.match(found, /looks for id "a"/);
  assert.match(found, /input with id "bill" that no script uses/);
  put("checked-page/index.html", whole.replace("});", "}"));
  assert.match(pageProblems(folder)[0].text, /no longer runs/);
  put("checked-page/index.html", whole);
  put("checked-page/server.js", "const = 1;\n");
  assert.match(pageProblems(folder)[0].text, /server\.js no longer runs/);
});

test("files are read out of a reply, and a piece of a file is not taken for it", () => {
  const found = filesInReply("Here you go.\n\n=== public/index.html ===\n```html\n<p>hi</p>\n```\n\n**server.js**\n```js\nconst a = 1;\n```\n");
  assert.deepEqual(found, [{ path: "public/index.html", text: "<p>hi</p>" }, { path: "server.js", text: "const a = 1;" }]);
  assert.deepEqual(filesInReply("=== server.js ===\n```js\nconst a = 1;\n"), [], "cut off in the middle");
  assert.match(String(onlyPartOf(before, "<input id=\"bill\">\n")), /piece of the page/);
  assert.match(String(onlyPartOf("const a = 1;\n", "const a = 1;\n// ... rest of the code\n")), /left out/);
  assert.equal(onlyPartOf(before, whole), null);
});

async function changed(name: string, replies: string[]) {
  project(name);
  let asked = 0;
  const engine = await fakeEngine({ models: ["qwen3:4b"], reply: () => sent(replies[Math.min(asked++, replies.length - 1)]) });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const reply = await runAssistantOrchestrator({ mode: "general", sessionId: name, userMessage: request.replace("sum-page", name) });
    return { reply: reply.assistantMessage, asked, chats: engine.chats };
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
}

test("a change that breaks the page goes back to be repaired", async () => {
  const { reply, chats } = await changed("repaired-page", [half, whole]);
  assert.equal(read("repaired-page/index.html"), whole);
  assert.match(reply, /All steps are done/);
  assert.match(reply, /pages and scripts still read and match/);
  assert.match(JSON.stringify(chats[1].messages), /looks for id/);
  assert.ok(!chats[0].tools?.length, "asked with the files alone, no tools");
});

test("a change that stays broken is taken back out", async () => {
  const { reply, asked } = await changed("broken-page", [half]);
  assert.equal(asked, 2, "once, then a try to mend it that sent the same back: no point in a third");
  assert.equal(read("broken-page/index.html"), before);
  assert.match(reply, /FAILED[\s\S]*put it back as it was/);
});

// Asked of the installed app on 2026-12-31: it ran add_task, and the project was not touched.
test("a change to a project that shares words with the to-do list is work on the project", () => {
  const folders = { all: ["todo-list-app", "tip-calculator", "calculator"], unreal: [] };
  for (const message of [
    "In my todo-list-app project, add a search box above the list that filters the todos as I type.",
    "add a search box that filters the todos to todo-list-app",
    "In my todo list project, add a count of the todos left"
  ]) assert.deepEqual(devRequest(message, folders)?.candidates, ["todo-list-app"], message);
  for (const message of ["add milk to my todo list", "add a task to my todo list to fix the calculator", "remind me to add a search box"]) {
    assert.equal(devRequest(message, folders), null, message);
  }
});

// Asked of the app's own model on 2026-12-31: a search box that filters a list. It added the box only.
test("a box added with no script behind it is found out, even on a page with forms", () => {
  project("listed-page");
  const folder = path.join(root, "listed-page");
  const listed = before.replace("<input id=\"a\"><input id=\"b\">", "<form><input name=\"title\"></form><input id=\"a\"><input id=\"b\">");
  put("listed-page/index.html", listed);
  assert.deepEqual(pageProblems(folder), []);
  put("listed-page/index.html", listed.replace("<button", "<input type=\"text\" class=\"search\">\n<button"));
  assert.match(pageProblems(folder).map((problem) => problem.text).join("\n"), /input marked "search" that no script uses/);
  // The word "search" elsewhere in a script is not the box being used.
  const boxed = listed.replace("<button", "<input type=\"text\" class=\"search\">\n<button");
  put("listed-page/index.html", boxed.replace("<script>", "<script>const asked = location.search;"));
  assert.equal(pageProblems(folder).length, 1);
  put("listed-page/index.html", boxed.replace("<script>", "<script>document.querySelector('.search').oninput = () => {};"));
  assert.deepEqual(pageProblems(folder), []);
});

test("edits are read out of a reply and made only where the lines are there once", () => {
  const [edit] = editsInReply("=== public/app.js ===\n<<<<<<< FIND\nconst a = 1;\n=======\nconst a = 2;\n>>>>>>> END\n");
  assert.deepEqual(edit, { path: "public/app.js", find: "const a = 1;", put: "const a = 2;" });
  assert.deepEqual(editsInReply("=== a.js ===\n<<<<<<< FIND\nx\n=======\ny\n"), [], "cut off in the middle");
  assert.deepEqual(applyEdit("  const a = 1;\nb();\n", edit), { text: "  const a = 2;\nb();\n" }, "as written, inside the line's indent");
  assert.deepEqual(applyEdit("\tif (x) {\n\t\ty();\n\t}\n", { path: "a.js", find: "if (x) {\n  y();\n}", put: "z();" }), { text: "z();\n" });
  assert.match(JSON.stringify(applyEdit("a();\na();\n", { path: "a.js", find: "a();", put: "b();" })), /2 times/);
  assert.match(JSON.stringify(applyEdit("a();\n", { path: "a.js", find: "c();", put: "b();" })), /not in it/);
});

test("a project too big to write back is changed by edits to the file the request is about", async () => {
  project("big-page");
  const rows = Array.from({ length: 900 }, (_, at) => `<p>Row number ${at} of the list</p>`).join("\n");
  put("big-page/index.html", before.replace("<body>", `<body>\n${rows}\n<h1>Old title</h1>`));
  put("big-page/server.js", `import { createServer } from 'node:http';\n${"// handles the list of rows\n".repeat(900)}createServer((q, r) => r.end('ok')).listen(0);\n`);
  const engine = await fakeEngine({
    models: ["qwen3:4b"], window: 32768,
    reply: () => ({ message: { content: "=== index.html ===\n<<<<<<< FIND\n<h1>Old title</h1>\n=======\n<h1>New title</h1>\n>>>>>>> END\n" } })
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const reply = await runAssistantOrchestrator({ mode: "general", sessionId: "big", userMessage: "In my big-page project, change the title on the page to say New title." });
    assert.match(read("big-page/index.html"), /New title/, reply.assistantMessage);
    assert.match(JSON.stringify(engine.chats[0].messages), /Reply with edits only/);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});
