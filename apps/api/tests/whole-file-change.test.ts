import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { devRequest } from "../src/services/devRequest.js";
import { pageProblems } from "../src/services/pageCheck.js";
import { applyEdit, changeWholeFiles, editShape, editsInReply, filesInReply, linesThereOnce, onlyPartOf, partsAbout, withoutBody } from "../src/services/wholeFileChange.js";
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

test("changes are read out of a reply and made only beside a line that is there once", () => {
  const change = { file: "public/app.js", where: "instead of", line: "const a = 1;", code: "const a = 2;\n" };
  const [edit] = editsInReply(JSON.stringify({ changes: [change, { file: "x.js", where: "somewhere", line: "a", code: "b" }] }));
  assert.deepEqual(edit, { path: "public/app.js", where: "instead of", line: "const a = 1;", code: "const a = 2;\n" });
  assert.deepEqual(editsInReply(JSON.stringify({ changes: [change] }).slice(0, -20)), [], "cut off in the middle");
  assert.deepEqual(applyEdit("  const a = 1;\nb();\n", edit), { text: "const a = 2;\nb();\n" }, "whatever the line's indent");
  const made = (where: "before" | "after" | "instead of", line: string) => applyEdit("<div><p>hi</p></div>\nb();\n", { path: "a", where, line, code: "new" });
  assert.deepEqual(made("before", "<p>hi</p>"), { text: "new\n<div><p>hi</p></div>\nb();\n" }, "part of a line, to add beside it");
  assert.match(JSON.stringify(made("instead of", "<p>hi</p>")), /not in it/, "never part of a line, to replace it");
  assert.deepEqual(made("after", "b();"), { text: "<div><p>hi</p></div>\nb();\nnew\n" });
  assert.match(JSON.stringify(applyEdit("a();\na();\n", { path: "a.js", where: "after", line: "a();", code: "b();" })), /2 times/);
});

test("a project too big to write back is changed by edits to the file the request is about", async () => {
  project("big-page");
  const rows = Array.from({ length: 900 }, (_, at) => `<p>Row number ${at} of the list</p>`).join("\n");
  put("big-page/index.html", before.replace("<body>", `<body>\n${rows}\n<h1>Old title</h1>`));
  put("big-page/server.js", `import { createServer } from 'node:http';\n${"// handles the list of rows\n".repeat(900)}createServer((q, r) => r.end('ok')).listen(0);\n`);
  const engine = await fakeEngine({
    models: ["qwen3:4b"], window: 32768,
    reply: () => ({ message: { content: JSON.stringify({ changes: [{ file: "index.html", where: "instead of", line: "<h1>Old title</h1>", code: "<h1>New title</h1>" }] }) } })
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const reply = await runAssistantOrchestrator({ mode: "general", sessionId: "big", userMessage: "In my big-page project, change the title on the page to say New title." });
    assert.match(read("big-page/index.html"), /New title/, reply.assistantMessage);
    assert.match(JSON.stringify(engine.chats[0].messages), /Reply with a list of changes/);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("when one change cannot be made, all are asked for again and none is made twice", async () => {
  project("twice-page");
  const rows = Array.from({ length: 900 }, (_, at) => `<p>Row number ${at} of the list</p>`).join("\n");
  put("twice-page/index.html", before.replace("<body>", `<body>\n${rows}\n<h1>Old title</h1>`));
  put("twice-page/server.js", `import { createServer } from 'node:http';\n${"// handles the list of rows\n".repeat(900)}createServer((q, r) => r.end('ok')).listen(0);\n`);
  const add = { file: "index.html", where: "after", line: "<h1>Old title</h1>", code: "<h2>Under it</h2>" };
  const engine = await fakeEngine({
    models: ["qwen3:4b"], window: 32768,
    reply: [
      { message: { content: JSON.stringify({ changes: [add, { ...add, line: "<h9>not there</h9>" }] }) } },
      { message: { content: JSON.stringify({ changes: [add] }) } }
    ]
  });
  process.env.TRHAI_ENGINE_URL = engine.baseUrl;
  try {
    const reply = await runAssistantOrchestrator({ mode: "general", sessionId: "twice", userMessage: "In my twice-page project, add a second heading on the page." });
    assert.equal(read("twice-page/index.html").split("<h2>Under it</h2>").length - 1, 1, reply.assistantMessage);
    assert.match(JSON.stringify(engine.chats[1].messages), /this line is not in it/);
  } finally {
    delete process.env.TRHAI_ENGINE_URL;
    await engine.close();
  }
});

test("the only lines the model can name are those that are there once", () => {
  const page = "<form>\n  <h1>Todos</h1>\n</form>\n<form>\n</form>\n\n";
  assert.deepEqual(linesThereOnce(page), ["<h1>Todos</h1>"]);
  const shape = JSON.stringify(editShape([{ path: "a.html", text: page }, { path: "b.js", text: "}\n}\n" }]));
  assert.match(shape, /<h1>Todos<\/h1>/);
  assert.doesNotMatch(shape, /<form>|b\.js/);
});

// The model's own placing, 2026-12-31: the search script "before <script>", where it is only words.
test("script code written beside a page's script tag is put inside it", () => {
  const page = "<body>\n<script>\nlet a = 1;\n</script>\n</body>";
  const change = { path: "a.html", where: "before" as const, line: "<script>", code: "function find() {}" };
  assert.deepEqual(applyEdit(page, change), { text: "<body>\n<script>\nlet a = 1;\nfunction find() {}\n</script>\n</body>" });
  // As the model sent it: its own script tags, to go inside the page's.
  assert.deepEqual(applyEdit(page, { ...change, line: "</script>", code: "<script>\nfunction find() {}\n</script>" }), { text: "<body>\n<script>\nlet a = 1;\nfunction find() {}\n</script>\n</body>" });
  assert.deepEqual(applyEdit("<body>\n</body>", { ...change, line: "</body>" }), { text: "<body>\n<script>\nfunction find() {}\n</script>\n</body>" });
  assert.deepEqual(applyEdit(page, { ...change, code: "<input id=\"q\">" }), { text: "<body>\n<input id=\"q\">\n<script>\nlet a = 1;\n</script>\n</body>" });
});

// Written by the model, 2026-12-31: it looked inside "#todos", and the page has no such thing.
test("an id looked for at the start of a longer choice has to be on the page", () => {
  project("chosen");
  const folder = path.join(root, "chosen");
  const page = (script: string) => `<!doctype html><html><body><table id="list"></table><script>${script}</script></body></html>`;
  put("chosen/index.html", page("document.querySelectorAll('#list tbody tr'); document.querySelector('#gone, #list');"));
  assert.deepEqual(pageProblems(folder), []);
  put("chosen/index.html", page("document.querySelectorAll('#todos tbody tr');"));
  assert.match(pageProblems(folder)[0]?.text ?? "", /looks for id "todos"/);
});

const filler = (name: string) => [`void AHero::${name}()`, "{", ...Array.from({ length: 30 }, (_, at) => `\tSomethingElse${name}${at} = ${at};`), "}", ""];
const hero = ["#include \"Hero.h\"", "", ...Array.from({ length: 40 }, (_, at) => filler(`Other${at}`)).flat(),
  "void AHero::Eat()", "{", "\tFood += MealSize;", "}", ""].join("\n");

test("a big C++ file is shown in the parts the request is about, and a change lands in the whole of it", async () => {
  const part = partsAbout(hero, "make food fill twice as much", 2_000);
  assert.ok(part.length < hero.length / 4, String(part.length));
  assert.match(part, /#include "Hero\.h"/);
  assert.match(part, /void AHero::Eat\(\)\n\{\n\tFood \+= MealSize;\n\}/);
  assert.match(part, /\/\/ \.\.\. \d+ lines not shown \.\.\./);

  put("BigGame/BigGame.uproject", '{ "EngineAssociation": "5.8" }');
  put("BigGame/Source/BigGame/Private/Hero.cpp", hero);
  const edit = { what: "doubles a meal", file: "Source/BigGame/Private/Hero.cpp", where: "instead of", line: "Food += MealSize;", code: "\tFood += MealSize * 2;" };
  const engine = await fakeEngine({ models: ["m"], window: 13_056, reply: () => ({ message: { content: JSON.stringify({ changes: [edit] }) } }) });
  try {
    const done = await changeWholeFiles({ config: { baseUrl: engine.baseUrl, model: "m", timeoutMs: 20_000 } as never, project: "BigGame", goal: "make food fill twice as much" });
    assert.deepEqual(done?.files, ["BigGame/Source/BigGame/Private/Hero.cpp"], done?.result);
    assert.equal(read("BigGame/Source/BigGame/Private/Hero.cpp"), hero.replace("Food += MealSize;", "Food += MealSize * 2;"));
    assert.ok(JSON.stringify(engine.chats[0]).length < hero.length, "the whole file is not sent");
  } finally {
    await engine.close();
  }
});

const header = [
  "class UThing", "{", "public:", "\tvoid Eat(float Amount);", "", "private:", "\tUFUNCTION()", "\tvoid OnRep_Needs();", "};", ""
].join("\n");
const source = [
  "void UThing::SetNeeds(float Food)", "{", "\tValue = Food;", "}", "", "void UThing::OnRep_Needs()", "{", "\tTell();", "}", ""
].join("\n");
const into = (path: string, text: string, where: "before" | "after" | "instead of", line: string, code: string) => applyEdit(text, { path, where, line, code });

test("new C++ lines never part a marker or a name from what belongs to it", () => {
  const declared = into("T.h", header, "before", "void OnRep_Needs();", "\tvoid Restore(float Food);");
  assert.ok("text" in declared);
  assert.match(declared.text, /\tvoid Restore\(float Food\);\n\tUFUNCTION\(\)\n\tvoid OnRep_Needs\(\);/);
  assert.deepEqual(into("T.h", header, "before", "private:", "void OnRep_Needs();"), { why: "the header already declares it" });

  const added = "void UThing::Restore(float Food) { SetNeeds(Food); }";
  for (const [where, line] of [["after", "void UThing::SetNeeds(float Food)"], ["after", "Value = Food;"]] as const) {
    const made = into("T.cpp", source, where, line, added);
    assert.ok("text" in made, JSON.stringify(made));
    assert.match(made.text, /void UThing::SetNeeds\(float Food\)\n\{\n\tValue = Food;\n\}/, `${where} ${line}`);
    assert.ok(made.text.includes(added));
  }
  assert.deepEqual(into("T.cpp", source, "after", "void UThing::OnRep_Needs()", "{\n\tTell();\n}"), { why: "it was a block of code with no function name above it" });

  const replaced = into("T.cpp", source, "instead of", "void UThing::SetNeeds(float Food)", "void UThing::SetNeeds(float Food)\n{\n\tValue = Food * 2;\n}");
  assert.ok("text" in replaced);
  assert.equal(replaced.text, source.replace("Value = Food;", "Value = Food * 2;"));
});

test("something asked to be public is declared where others can call it", () => {
  const made = applyEdit(header, { path: "T.h", where: "before", line: "void OnRep_Needs();", code: "void Restore(float Food);", open: true });
  assert.ok("text" in made);
  assert.equal(made.text, header.replace("\tvoid Eat(float Amount);", "\tvoid Eat(float Amount);\n\tvoid Restore(float Food);"));
});

test("a declaration nothing gives a body is found", () => {
  const after = header.replace("\tvoid Eat(float Amount);", "\tvoid Eat(float Amount);\n\tvoid Restore(float Food);");
  assert.deepEqual(withoutBody(header, after, [source]), ["Restore"]);
  assert.deepEqual(withoutBody(header, after, [source + "void UThing::Restore(float Food) {}\n"]), []);
  assert.deepEqual(withoutBody(header, header.replace("public:", "public:\n\tfloat GetIt() const { return 1.f; }"), [source]), []);
});

test("a class's .cpp is shown beside its header however little the request says about it", async () => {
  put("PairGame/PairGame.uproject", '{ "EngineAssociation": "5.8" }');
  put("PairGame/Source/PairGame/Public/Health.h", "class UHealth\n{\npublic:\n\t// health health health restore\n\tvoid Heal(float Amount);\n};\n");
  put("PairGame/Source/PairGame/Private/Health.cpp", "void UHealth::Heal(float Amount)\n{\n}\n");
  for (let at = 0; at < 8; at += 1) put(`PairGame/Source/PairGame/Private/Other${at}.cpp`, `// restore health health health\nvoid Restore${at}Health()\n{\n${"\t// restore health\n".repeat(150)}}\n`);
  const engine = await fakeEngine({ models: ["m"], window: 13_056, reply: () => ({ message: { content: '{"changes":[]}' } }) });
  try {
    await changeWholeFiles({ config: { baseUrl: engine.baseUrl, model: "m", timeoutMs: 20_000 } as never, project: "PairGame", goal: "add a function that restores health" });
    assert.match(JSON.stringify(engine.chats[0]), /----- Source\/PairGame\/Private\/Health\.cpp -----/);
  } finally {
    await engine.close();
  }
});

test("a function that is already there is not written a second time", () => {
  const declared = header.replace("\tvoid Eat(float Amount);", "\tvoid Eat(float Amount);\n\tvoid Restore(float Food);");
  const inHeader = into("T.h", declared, "before", "private:", "void Restore(float Food) { Value = Food; }");
  assert.match("why" in inHeader ? inHeader.why : "", /^Restore is already there/);
  const inCpp = into("T.cpp", source, "before", "void UThing::OnRep_Needs()", "void UThing::SetNeeds(float Food)\n{\n\tValue = Food * 2;\n}");
  assert.match("why" in inCpp ? inCpp.why : "", /^SetNeeds is already there/);
  const body = into("T.cpp", source, "instead of", "Value = Food;", "\tValue = Food * 2;");
  assert.ok("text" in body);
});
