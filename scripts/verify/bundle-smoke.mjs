// The two services as the installed app runs them, started the way the desktop shell starts them.
//
// Every test in the repository runs the API from its TypeScript sources and never starts the web
// server. The installed app runs neither that way: its API is one bundled file,
// apps/api/dist/server.mjs (`npm run bundle --workspace @ascend/api`), and its window loads Next's
// standalone build served by scripts/serve.mjs (`npm run build`, then the three copies
// scripts/package-win.ps1 makes). Nothing ran either until the installer was built for a release.
//
// This starts both once, on free ports, with an empty data folder and no model engine, and checks:
//
//   1. The API's /health answers.
//   2. A request from the installed window's own origin (127.0.0.1:3210, marked cross-site by the
//      browser, as it is in the installed app) is answered. From 0.1.10 to 0.1.11 it was refused and
//      every installed copy sat on "Checking local service".
//   3. A request from a page on another site is refused.
//   4. A request done as steps, which needs no model, comes back with both steps done.
//   5. The web server answers with the app's page.
//   6. A script and a stylesheet that page names are served (the copies a standalone build needs).
//
// Then it stops both and removes the folder. Nothing touches the real app's data, ports 4000 and
// 3210, or the graphics card. It does not open a window: the Electron shell is not covered here.
//
//   npm run build && npm run bundle --workspace @ascend/api && npm run verify:bundle

import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const apiEntry = path.join(repo, "apps", "api", "dist", "server.mjs");
const web = path.join(repo, "apps", "trhai-web");
const standalone = path.join(web, ".next", "standalone", "apps", "trhai-web");
if (!existsSync(apiEntry)) {
  console.error(`no bundle at ${apiEntry}: run "npm run bundle --workspace @ascend/api" first`);
  process.exit(1);
}
if (!existsSync(path.join(standalone, "server.js"))) {
  console.error(`no standalone web build at ${standalone}: run "npm run build" first`);
  process.exit(1);
}

// What scripts/package-win.ps1 does in "web: assemble standalone": Next leaves the static files,
// public/ and the server script for the packager to place.
cpSync(path.join(web, ".next", "static"), path.join(standalone, ".next", "static"), { recursive: true });
if (existsSync(path.join(web, "public"))) cpSync(path.join(web, "public"), path.join(standalone, "public"), { recursive: true });
mkdirSync(path.join(standalone, "scripts"), { recursive: true });
for (const name of ["serve.mjs", "serve-options.mjs"]) cpSync(path.join(web, "scripts", name), path.join(standalone, "scripts", name));
const webEntry = path.join(standalone, "scripts", "serve.mjs");

/** A port nothing is listening on. */
const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const root = mkdtempSync(path.join(tmpdir(), "aethqorin-bundle-smoke-"));
for (const folder of ["data", "workspace", "runtime"]) mkdirSync(path.join(root, folder));
writeFileSync(path.join(root, ".env"), "");
const apiPort = await freePort();
const webPort = await freePort();
const deadPort = await freePort();

// What the desktop shell passes (apps/desktop/src/main.ts, ensurePackagedServices), and then only what
// keeps this copy to itself: its own folders, no engine, no update check, no scheduler, no machine access.
const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(apiPort),
  TRHAI_DATA_DIR: path.join(root, "data"),
  TRHAI_ENV_FILE: path.join(root, ".env"),
  TRHAI_VERSION: "0.0.0-smoke",
  TRHAI_DATA_KEY_FILE: path.join(root, "data.key"),
  TRHAI_RUNTIME_DIR: path.join(root, "runtime"),
  TRHAI_ARM_FILE: path.join(root, "arm.json"),
  TRHAI_TRIAL_MARKER: path.join(root, "marker"),
  ASCEND_WORKSPACE: path.join(root, "workspace"),
  TRHAI_ENGINE_URL: `http://127.0.0.1:${deadPort}`,
  TRHAI_UPDATE_CHECK: "off",
  TRHAI_REQUIRED_SETUP: "off",
  TRHAI_MACHINE_ACCESS: "off",
  SCHEDULER: "off"
};
for (const name of ["CORS_ORIGIN", "TRHAI_PAYWALL", "TRHAI_AUTHORITY", "TRHAI_MODEL"]) delete env[name];

/** One service, with what it wrote and whether it has gone. */
function start(entry, args) {
  const child = spawn(process.execPath, [entry, ...args], { cwd: path.dirname(entry), env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const service = { child, output: "", exited: null };
  child.stdout.on("data", (chunk) => { service.output += chunk; });
  child.stderr.on("data", (chunk) => { service.output += chunk; });
  child.on("exit", (code) => { service.exited = code ?? 0; });
  return service;
}

const api = start(apiEntry, []);
const page = start(webEntry, ["-H", "127.0.0.1", "-p", String(webPort)]);

const stop = () => {
  for (const service of [api, page]) {
    if (service.exited !== null) continue;
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(service.child.pid), "/T", "/F"], { stdio: "ignore" });
      else service.child.kill("SIGKILL");
    } catch { /* already gone */ }
  }
  try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder; the system clears it */ }
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, () => { stop(); process.exit(1); });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const check = (name, passed, detail = "") => {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
  if (!passed) failures.push(name);
};

/** Ask until it answers, the service goes, or a minute passes. */
async function answers(url, service) {
  for (let attempt = 0; attempt < 120 && service.exited === null; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return response;
    } catch { /* not up yet */ }
    await pause(500);
  }
  return null;
}
const whyNot = (service) => service.exited !== null ? `it exited with code ${service.exited}` : "no answer in a minute";

try {
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const healthy = await answers(`${apiBase}/health`, api);
  check("the bundled API starts and /health answers", Boolean(healthy), whyNot(api));

  if (healthy) {
    const fromWindow = await fetch(`${apiBase}/v1/capabilities`, { headers: { Origin: "http://127.0.0.1:3210", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "empty" } });
    check("a request from the installed window's own origin is answered", fromWindow.status === 200, `status ${fromWindow.status}`);

    const fromElsewhere = await fetch(`${apiBase}/v1/capabilities`, { headers: { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" } });
    check("a request from a page on another site is refused", fromElsewhere.status === 403, `status ${fromElsewhere.status}`);

    const asked = await fetch(`${apiBase}/v1/assist`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3210" },
      body: JSON.stringify({ message: "what is 12 times 12?; after that, list my files", sessionId: "bundle-smoke", mode: "general" }),
      signal: AbortSignal.timeout(30000)
    });
    const reply = asked.ok ? (await asked.json()).data : null;
    check("a request done as steps comes back with both steps done",
      reply?.strategy === "steps" && /^Done, all 2 steps\./.test(reply.assistantMessage ?? "") && /144/.test(reply.assistantMessage ?? ""),
      asked.ok ? JSON.stringify(reply).slice(0, 300) : `status ${asked.status}`);
  }

  const webBase = `http://127.0.0.1:${webPort}`;
  const served = await answers(`${webBase}/`, page);
  const html = served ? await served.text() : "";
  check("the standalone web server starts and serves the app's page", Boolean(served) && /AETHQORIN/.test(html), served ? "the page does not carry the app's name" : whyNot(page));

  if (served) {
    const script = /(?:src|href)="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1];
    const sheet = /href="(\/_next\/static\/[^"]+\.css)"/.exec(html)?.[1];
    const statuses = [];
    for (const asset of [script, sheet]) {
      if (!asset) { statuses.push("none named"); continue; }
      statuses.push(String((await fetch(`${webBase}${asset}`, { signal: AbortSignal.timeout(10000) })).status));
    }
    check("a script and a stylesheet the page names are served", statuses.every((status) => status === "200"), `script ${statuses[0]}, stylesheet ${statuses[1]}`);
  }
} catch (error) {
  check("the smoke ran to its end", false, error instanceof Error ? error.message : String(error));
} finally {
  stop();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check${failures.length === 1 ? "" : "s"} failed. What the API wrote:\n${api.output.slice(-2000)}\nWhat the web server wrote:\n${page.output.slice(-2000)}`);
  process.exit(1);
}
console.log("\nThe bundled API and the standalone web server passed.");
