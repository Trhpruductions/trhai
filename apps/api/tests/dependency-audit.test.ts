import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// audit_dependencies (dependencyAudit.ts): a project's npm packages checked for known
// vulnerabilities with npm's own audit, and its report read into counts, packages and fixes. The
// report is read from npm's JSON as npm 10 prints it; nothing here reaches the registry.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-audit-"));
process.env.ASCEND_WORKSPACE = workspace;
const { asksForDependencyAudit, auditableProject, describeAudit, readAuditReport } = await import("../src/services/dependencyAudit.js");
const { runTool, availableTools } = await import("../src/services/agentTools.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");

test.after(() => rmSync(workspace, { recursive: true, force: true }));

// What `npm audit --json` printed (npm 10, auditReportVersion 2), trimmed to the fields that are read.
const report = JSON.stringify({
  auditReportVersion: 2,
  vulnerabilities: {
    mkdirp: { name: "mkdirp", severity: "critical", isDirect: true, via: ["minimist"], range: "0.4.1 - 0.5.1", fixAvailable: true },
    minimist: { name: "minimist", severity: "critical", isDirect: false, via: [{ source: 1097678, title: "Prototype Pollution in minimist", url: "https://github.com/advisories/GHSA-xvch-5gv4-984h", severity: "critical", range: "<0.2.4" }], fixAvailable: true },
    "node-fetch": { name: "node-fetch", severity: "high", isDirect: true, via: [{ title: "node-fetch forwards secure headers to untrusted sites", severity: "high" }], fixAvailable: { name: "node-fetch", version: "3.3.2", isSemVerMajor: true } },
    semver: { name: "semver", severity: "moderate", isDirect: false, via: [{ title: "semver vulnerable to Regular Expression Denial of Service", severity: "moderate" }], fixAvailable: false }
  },
  metadata: {
    vulnerabilities: { info: 0, low: 0, moderate: 1, high: 1, critical: 2, total: 4 },
    dependencies: { prod: 120, dev: 290, optional: 2, peer: 0, peerOptional: 0, total: 412 }
  }
});

test("npm's report is read: counts by severity, the worst first, and what mends each", () => {
  const read = readAuditReport(report);
  assert.equal(read.ok, true);
  if (!read.ok) return;
  assert.equal(read.total, 4);
  assert.equal(read.packages, 412);
  assert.deepEqual(read.counts, { critical: 2, high: 1, moderate: 1, low: 0, info: 0 });
  assert.deepEqual(read.findings.map((finding) => [finding.name, finding.severity, finding.fix]), [
    ["mkdirp", "critical", "fix"],
    ["minimist", "critical", "fix"],
    ["node-fetch", "high", "breaking"],
    ["semver", "moderate", "none"]
  ]);
  assert.equal(read.findings[0].title, "through minimist", "a package that is only bad through another says which");
  assert.equal(read.findings[1].title, "Prototype Pollution in minimist");
  // A warning line printed before the JSON does not stop it being read.
  assert.equal(readAuditReport(`npm warn config production Use \`--omit=dev\` instead.\n${report}`).ok, true);
});

test("the person is told the counts, each package, and that nothing was changed", () => {
  const read = readAuditReport(report);
  const told = describeAudit("shop-app", read, 3.2);
  assert.equal(told.ok, true);
  const lines = told.content.split("\n");
  assert.equal(lines[0], "4 known vulnerabilities in its 412 packages: 2 critical, 1 high, 1 moderate (npm audit in shop-app, 3.2s).");
  assert.equal(lines[1], "- mkdirp (critical, used directly): through minimist; npm audit fix mends it");
  assert.match(told.content, /- node-fetch \(high, used directly\): node-fetch forwards secure headers to untrusted sites; only a major upgrade mends it \(npm audit fix --force\)/);
  assert.match(told.content, /- semver \(moderate\): semver vulnerable to Regular Expression Denial of Service; no fix published yet/);
  assert.equal(lines.at(-1), "2 can be fixed with `npm audit fix`; 1 only with a major upgrade (`npm audit fix --force`, which can break the app). Nothing was changed.");

  const clean = readAuditReport(JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }, dependencies: { total: 57 } } }));
  assert.deepEqual(describeAudit("notes", clean, 1), { ok: true, content: "No known vulnerabilities in its 57 packages (npm audit in notes, 1s)." });
});

test("more than ten packages are cut to the worst ten, and the rest counted", () => {
  const many = Object.fromEntries(Array.from({ length: 14 }, (_, index) => [`pkg${String(index).padStart(2, "0")}`, { name: `pkg${String(index).padStart(2, "0")}`, severity: index < 2 ? "high" : "low", via: [{ title: `Issue ${index}` }], fixAvailable: true }]));
  const read = readAuditReport(JSON.stringify({ vulnerabilities: many, metadata: { vulnerabilities: { high: 2, low: 12, total: 14 }, dependencies: { total: 99 } } }));
  const told = describeAudit("big", read, 2);
  assert.equal(told.content.split("\n").filter((line) => line.startsWith("- ")).length, 10);
  assert.match(told.content, /^- pkg00 \(high\)/m, "the high ones first");
  assert.match(told.content, /\(and 4 more packages\)/);
});

test("npm's own errors are told plainly: no lock file, no network, anything else", () => {
  assert.deepEqual(readAuditReport(JSON.stringify({ error: { code: "ENOLOCK", summary: "This command requires an existing lockfile." } })),
    { ok: false, reason: "it has no package-lock.json, which npm audit reads; running npm install makes one" });
  assert.deepEqual(readAuditReport(JSON.stringify({ error: { code: "ENOTFOUND", summary: "request to https://registry.npmjs.org failed" } })),
    { ok: false, reason: "the package registry could not be reached (is the PC online?)" });
  assert.deepEqual(readAuditReport(JSON.stringify({ error: { code: "E500", summary: "Internal error\nmore detail" } })), { ok: false, reason: "Internal error" });
  assert.deepEqual(readAuditReport("not json at all"), { ok: false, reason: "npm audit did not give a report that could be read" });
  assert.deepEqual(readAuditReport("{}"), { ok: false, reason: "npm audit did not give a report that could be read" });
  assert.deepEqual(describeAudit("x", { ok: false, reason: "npm is not installed on this PC (or not on its PATH)" }, 0),
    { ok: false, content: "The packages in x could not be checked: npm is not installed on this PC (or not on its PATH)." });
});

test("only an npm project with a lock file is audited; the tool says why not before running anything", async () => {
  const folder = (name: string, files: Record<string, string>) => {
    const dir = path.join(workspace, name);
    mkdirSync(dir, { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
    return dir;
  };
  assert.deepEqual(auditableProject(folder("locked", { "package.json": "{}", "package-lock.json": "{}" })), { ok: true });
  assert.deepEqual(auditableProject(folder("shrinkwrapped", { "package.json": "{}", "npm-shrinkwrap.json": "{}" })), { ok: true });
  assert.match((auditableProject(folder("unlocked", { "package.json": "{}" })) as { reason: string }).reason, /no package-lock\.json/);
  assert.match((auditableProject(folder("python", { "requirements.txt": "flask" })) as { reason: string }).reason, /Python project/);
  assert.match((auditableProject(folder("plain", { "notes.txt": "hi" })) as { reason: string }).reason, /no package\.json/);

  const context = { memories: [], knowledge: [] };
  assert.deepEqual(await runTool({ name: "audit_dependencies", arguments: { project: "unlocked" } }, context),
    { ok: false, content: "The packages in unlocked could not be checked: it has no package-lock.json, which npm audit reads; running npm install makes one." });
  assert.deepEqual(await runTool({ name: "audit_dependencies", arguments: { project: "nowhere" } }, context),
    { ok: false, content: `There is no project folder called "nowhere" in the workspace, so nothing was checked.` });
  assert.deepEqual(await runTool({ name: "audit_dependencies", arguments: {} }, context),
    { ok: false, content: "audit_dependencies needs project: the folder in the workspace whose packages to check. Nothing was checked." });
});

test("it is offered, and required, when the packages' safety is asked about, and not otherwise", () => {
  for (const asked of [
    "npm audit my shop app", "are there any vulnerabilities in shop-app?", "are my app's packages safe?",
    "check the dependencies for security issues", "audit the dependencies of notes", "any CVEs in my project?",
    "run a security check on my app's packages"
  ]) {
    assert.equal(asksForDependencyAudit(asked), true, asked);
    assert.deepEqual(actionAskedFor(asked)?.tools, ["audit_dependencies"], asked);
  }
  for (const asked of ["audit my spending this month", "what packages did I order?", "make me a safe password", "run the tests", "what's a dependency injection?"]) {
    assert.equal(asksForDependencyAudit(asked), false, asked);
  }
  const offered = (options: Parameters<typeof availableTools>[1]) => availableTools(false, options).map((tool) => tool.function.name);
  assert.ok(offered({ audit: true }).includes("audit_dependencies"));
  assert.ok(!offered({ audit: false }).includes("audit_dependencies"));
});
