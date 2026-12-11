import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// package_project: a project folder made into one zip, checked by opening it again, with dependencies, caches and
// anything that looks like a secret left out - and said. Real files in a temp workspace; the zip is read back by the
// reader here and (once, by hand) by Python's zipfile. The model in the loop tests is scripted.

const workspace = mkdtempSync(path.join(tmpdir(), "ascend-package-"));
process.env.ASCEND_WORKSPACE = workspace;

const { crc32, packageProject, readZip, secretReason, maxFiles } = await import("../src/services/packageProject.js");
const { wantsProjectPackaged } = await import("../src/services/actionIntent.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { availableTools } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

const day = new Date(2026, 11, 10, 12, 0, 0);
const put = (file: string, content: string | Buffer) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

function site(name = "shop-app"): string {
  const root = path.join(workspace, name);
  put(path.join(root, "index.html"), "<h1>Plant Shop</h1>\n".repeat(50));
  put(path.join(root, "css", "site.css"), "body { margin: 0 }\n".repeat(30));
  put(path.join(root, "js", "app.js"), "console.log('hi');\n");
  put(path.join(root, "photo.bin"), Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919) % 251)));
  put(path.join(root, "node_modules", "left-pad", "index.js"), "module.exports = 1;\n");
  put(path.join(root, ".git", "config"), "[core]\n");
  put(path.join(root, ".env"), "TOKEN=do-not-ship\n");
  put(path.join(root, ".env.example"), "TOKEN=\n");
  put(path.join(root, "deploy.pem"), "-----BEGIN PRIVATE KEY-----\n");
  return root;
}

test("the checksum is the standard one", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test("secrets are named by what they are, and an example file is not one", () => {
  assert.equal(secretReason(".env"), "an environment file");
  assert.equal(secretReason(".env.production"), "an environment file");
  assert.equal(secretReason(".env.example"), null);
  assert.equal(secretReason("server.KEY"), "a private key or certificate");
  assert.equal(secretReason("id_ed25519"), "an SSH key");
  assert.equal(secretReason(".npmrc"), "a file that can hold a login token");
  assert.equal(secretReason("credentials.json"), "a credentials file");
  assert.equal(secretReason("index.html"), null);
  assert.equal(secretReason("environment.ts"), null);
});

test("a project is zipped with its files at the top, secrets and rebuilt folders left out, and the zip reads back", () => {
  const root = site();
  const out = path.join(workspace, "exports");
  const result = packageProject({ source: root, label: "shop-app", outDir: out, shownOutDir: "exports", now: day });
  assert.equal(result.ok, true, result.content);
  assert.equal(result.file, "exports/shop-app-20261210.zip");
  assert.match(result.content, /5 files/);
  assert.match(result.content, /every file read back with its size and checksum matching/);
  assert.match(result.content, /Left out because they are rebuilt: .*node_modules/);
  assert.match(result.content, /Left out because they look like secrets: \.env \(an environment file\), deploy\.pem \(a private key or certificate\)/);
  const back = readZip(path.join(out, "shop-app-20261210.zip"));
  assert.ok(back.ok);
  if (!back.ok) return;
  assert.deepEqual(back.entries.map((entry) => entry.name), [".env.example", "css/site.css", "index.html", "js/app.js", "photo.bin"]);
  assert.equal(back.entries.some((entry) => /node_modules|\.git\/|\.env$|\.pem$/.test(entry.name)), false);
  assert.equal(back.entries.find((entry) => entry.name === "photo.bin")?.size, 4000);
});

test("a second package the same day is a new file, never over the first", () => {
  const root = site();
  const out = path.join(workspace, "exports");
  const again = packageProject({ source: root, label: "shop-app", outDir: out, shownOutDir: "exports", now: day });
  assert.equal(again.ok, true);
  assert.equal(again.file, "exports/shop-app-20261210-2.zip");
  assert.ok(existsSync(path.join(out, "shop-app-20261210.zip")));
});

test("a zip that was damaged is said not to read, not accepted", () => {
  const root = site();
  const out = path.join(workspace, "exports");
  const made = packageProject({ source: root, label: "shop-app", outDir: out, shownOutDir: "exports", now: new Date(2026, 11, 11) });
  assert.equal(made.ok, true);
  const file = path.join(out, "shop-app-20261211.zip");
  const bytes = readFileSync(file);
  const flipped = Buffer.from(bytes);
  // the first byte of the first file's data (after its 30-byte header and its name), so the checksum is what must catch it
  flipped[30 + bytes.readUInt16LE(26)] ^= 0xff;
  writeFileSync(path.join(out, "damaged.zip"), flipped);
  assert.equal(readZip(path.join(out, "damaged.zip")).ok, false);
  writeFileSync(path.join(out, "short.zip"), bytes.subarray(0, 10));
  assert.equal(readZip(path.join(out, "short.zip")).ok, false);
  assert.equal(readZip(path.join(out, "missing.zip")).ok, false);
});

test("a folder with nothing left to package, or not a folder, makes no zip", () => {
  const out = path.join(workspace, "exports2");
  const onlySecrets = path.join(workspace, "only-secrets");
  put(path.join(onlySecrets, ".env"), "TOKEN=x\n");
  put(path.join(onlySecrets, "node_modules", "a", "b.js"), "x");
  const none = packageProject({ source: onlySecrets, label: "only-secrets", outDir: out, shownOutDir: "exports2", now: day });
  assert.equal(none.ok, false);
  assert.match(none.content, /nothing to package/);
  const notFolder = packageProject({ source: path.join(workspace, "no-such"), label: "no-such", outDir: out, shownOutDir: "exports2", now: day });
  assert.equal(notFolder.ok, false);
  assert.equal(existsSync(out), false, "no exports folder was made for nothing");
});

test("too many files are refused before anything is written", () => {
  const big = path.join(workspace, "big");
  mkdirSync(big, { recursive: true });
  for (let i = 0; i <= maxFiles; i += 1) writeFileSync(path.join(big, `f${i}.txt`), "x");
  const out = path.join(workspace, "exports3");
  const result = packageProject({ source: big, label: "big", outDir: out, shownOutDir: "exports3", now: day });
  assert.equal(result.ok, false);
  assert.match(result.content, /more than 5,000 files/);
  assert.equal(existsSync(out), false);
});

test("a link is not followed, so nothing from outside the project is in the zip", () => {
  const root = path.join(workspace, "with-link");
  put(path.join(root, "a.txt"), "inside");
  const outside = path.join(workspace, "outside-secret.txt");
  put(outside, "OUTSIDE");
  try { symlinkSync(outside, path.join(root, "leak.txt")); } catch { return; /* no permission to make links here */ }
  const out = path.join(workspace, "exports4");
  const result = packageProject({ source: root, label: "with-link", outDir: out, shownOutDir: "exports4", now: day });
  assert.equal(result.ok, true);
  const back = readZip(path.join(out, "with-link-20261210.zip"));
  assert.ok(back.ok && back.entries.map((entry) => entry.name).join() === "a.txt");
  assert.match(result.content, /1 link/);
});

test("requests to zip or package a project are caught; unzipping, zip codes and questions are not", () => {
  for (const yes of [
    "zip up my shop app so I can upload it", "package the project for deployment", "zip the shop-app folder", "make my site ready to deploy",
    "bundle my game", "archive my project", "zip it up for the client", "get my app ready to upload"
  ]) assert.equal(wantsProjectPackaged(yes), true, yes);
  for (const no of [
    "unzip the file I downloaded", "what is my zip code", "what is a zip file?", "open the zip", "extract the archive", "tell me a joke",
    "make an invoice for Dana", "build me a todo app"
  ]) assert.equal(wantsProjectPackaged(no), false, no);
  assert.deepEqual(actionAskedFor("zip up my shop app so I can upload it")?.tools, ["package_project"]);
});

async function run(question: string, replies: ScriptedReply[]) {
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return { result: await runAgent(config, question, { memories: [], knowledge: [], now: () => new Date(2026, 11, 12, 12, 0) } as never), engine };
  } finally {
    engine.server.close();
  }
}
const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);

test("through the loop: offered for the request, run, and the zip is really there", async () => {
  site("loop-app");
  assert.equal(permissionLevelOf("package_project"), 2);
  assert.equal(names(availableTools(true, { packaging: false })).includes("package_project"), false);
  const { result, engine } = await run("zip up my loop-app project so I can upload it", [
    { message: { content: "", tool_calls: [{ function: { name: "package_project", arguments: { project: "loop-app" } } }] } },
    { message: { content: "Done, it is zipped." } }
  ]);
  assert.ok(names(engine.chats[0]?.tools ?? []).includes("package_project"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.text, /Packaged loop-app into exports\/loop-app-20261212\.zip/);
  const back = readZip(path.join(workspace, "exports", "loop-app-20261212.zip"));
  assert.ok(back.ok && back.entries.length === 5);
});

test("not offered for ordinary requests; the whole workspace and a path outside it are refused", async () => {
  const other = await run("list three facts about the moon", [{ message: { content: "It has no air." } }]);
  assert.equal(names(other.engine.chats[0]?.tools ?? []).includes("package_project"), false);
  disarmCommands();
  try {
    const whole = await run("zip up my project", [
      { message: { content: "", tool_calls: [{ function: { name: "package_project", arguments: { project: "." } } }] } },
      { message: { content: "Done." } }
    ]);
    assert.equal(whole.result.ok, true);
    if (whole.result.ok) assert.match(whole.result.text, /whole workspace, not a project/);
    const outside = await run("zip up my project", [
      { message: { content: "", tool_calls: [{ function: { name: "package_project", arguments: { project: "../elsewhere" } } }] } },
      { message: { content: "Done." } }
    ]);
    assert.equal(outside.result.ok, true);
    if (outside.result.ok) assert.match(outside.result.text, /outside my workspace/i);
  } finally {
    armCommands();
  }
});
