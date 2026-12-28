import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// inspect_project: what a project is, read from its own files. Real folders in a temp workspace.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-inspect-"));
process.env.ASCEND_WORKSPACE = workspace;

const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { detectProject, describeProject } = await import("../src/services/projectDetect.js");
const { wantsProjectInspected } = await import("../src/services/actionIntent.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");

function project(name: string, files: Record<string, string>): string {
  const root = path.join(workspace, name);
  for (const [relative, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    writeFileSync(path.join(root, relative), content);
  }
  mkdirSync(root, { recursive: true });
  return root;
}

test("a Next.js app: kind, package manager, the commands it declares and nothing it does not", () => {
  const root = project("shop-app", {
    "package.json": JSON.stringify({ scripts: { dev: "next dev", build: "next build" }, dependencies: { next: "16", react: "19" }, devDependencies: { typescript: "5" } }),
    "pnpm-lock.yaml": "",
    "tsconfig.json": "{}",
    "src/app/page.tsx": "export default function Page() { return null; }",
    "node_modules/react/index.js": "module.exports = {};"
  });
  const facts = detectProject(root);
  for (const kind of ["Node.js", "React", "Next.js", "TypeScript"]) assert.ok(facts.kinds.includes(kind), kind);
  assert.equal(facts.packageManager, "pnpm");
  assert.deepEqual(facts.commands.map((entry) => entry.command), ["pnpm run dev", "pnpm run build"]);
  assert.equal(facts.languages.find((entry) => entry.name === "JavaScript"), undefined, "node_modules is not the project");
  assert.match(describeProject("shop-app", facts), /nothing was run or changed/);
});

test("Python, C#, CMake, Godot and Unreal are told apart by their own files", () => {
  const python = detectProject(project("bot", { "requirements.txt": "discord.py>=2\n# a comment\nrequests==2.0\n", "main.py": "", "tests/test_bot.py": "" }));
  assert.ok(python.kinds.includes("Python"));
  assert.deepEqual(python.dependencies, ["discord.py", "requests"]);
  assert.deepEqual(python.commands.map((entry) => entry.command), ["python -m pip install -r requirements.txt", "python -m pytest"]);
  assert.ok(python.entryPoints.includes("main.py"));

  const csharp = detectProject(project("tool", { "tool.csproj": '<Project><ItemGroup><PackageReference Include="Serilog" Version="3" /></ItemGroup></Project>', "Program.cs": "" }));
  assert.ok(csharp.kinds.includes("C# (.NET)"));
  assert.deepEqual(csharp.dependencies, ["Serilog"]);

  assert.ok(detectProject(project("native", { "CMakeLists.txt": "", "src/main.cpp": "" })).kinds.includes("C++ (CMake)"));
  assert.ok(detectProject(project("game", { "project.godot": 'run/main_scene="res://main.tscn"' })).entryPoints.includes("res://main.tscn"));

  const unreal = detectProject(project("shooter", { "Shooter.uproject": JSON.stringify({ EngineAssociation: "5.8", Modules: [{ Name: "Shooter" }] }) }));
  assert.ok(unreal.kinds.includes("Unreal Engine project") && unreal.kinds.includes("Unreal 5.8"));
  assert.ok(unreal.entryPoints.includes("module Shooter"));
  assert.deepEqual(unreal.commands, [], "no command is made up for it");
});

test("a secrets file is never opened, and a folder of projects says which they are", () => {
  const root = project("both", {
    ".env": "TOKEN=do-not-read-me",
    "web/package.json": "{}",
    "api/requirements.txt": ""
  });
  const facts = detectProject(root);
  assert.deepEqual(facts.inner.sort(), ["api", "web"]);
  assert.doesNotMatch(describeProject("both", facts), /do-not-read-me/);
});

test("the tool only reads, is offered when asked, and says so when there is no such folder", async () => {
  assert.equal(permissionLevelOf("inspect_project"), 1);
  project("notes-app", { "index.html": "<h1>Notes</h1>" });
  const found = await runTool({ name: "inspect_project", arguments: { project: "notes-app" } }, { memories: [], knowledge: [] });
  assert.equal(found.ok, true);
  assert.match(found.content, /^notes-app: web page\./);
  const missing = await runTool({ name: "inspect_project", arguments: { project: "no-such-thing" } }, { memories: [], knowledge: [] });
  assert.equal(missing.ok, false);

  for (const asked of ["what kind of project is shop-app?", "how do I build shop-app... what's the build command?", "analyse my shop project", "what are the entry points of this repo?", "how do I test the shop app?"]) {
    assert.equal(wantsProjectInspected(asked), true, asked);
  }
  for (const other of ["run the tests", "what's left on the shop app?", "zip up my shop app", "build me a todo app", "what kind of dog is that?"]) {
    assert.equal(wantsProjectInspected(other), false, other);
  }
  assert.deepEqual(actionAskedFor("what kind of project is shop-app?")?.tools, ["inspect_project"]);
  const offered = (inspection: boolean) => availableTools(false, { inspection }).some((tool) => tool.function.name === "inspect_project");
  assert.equal(offered(true), true);
  assert.equal(offered(false), false);
});
