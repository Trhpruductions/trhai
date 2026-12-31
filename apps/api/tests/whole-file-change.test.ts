import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pageProblems } from "../src/services/pageCheck.js";
import { filesInReply, onlyPartOf } from "../src/services/wholeFileChange.js";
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
