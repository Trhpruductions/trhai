// The API as the installed app runs it: one bundled file, started the way the desktop shell starts it.
//
// Every test in the repository runs the API from its TypeScript sources. The installed app runs
// apps/api/dist/server.mjs, a single file esbuild makes (`npm run bundle --workspace @ascend/api`), and
// nothing ran that file until the installer was built for a release. This starts it once, on a free
// port, with its own empty data folder and no model engine, and asks it four things:
//
//   1. /health answers.
//   2. A request from the installed window's own origin (127.0.0.1:3210, marked cross-site by the
//      browser, as it is in the installed app) is answered. From 0.1.10 to 0.1.11 it was refused and
//      every installed copy sat on "Checking local service".
//   3. A request from a page on another site is refused.
//   4. A request done as steps, which needs no model, comes back with both steps done.
//
// Then it stops the service and removes the folder. Nothing touches the real app's data, port 4000 or
// the graphics card.
//
//   npm run bundle --workspace @ascend/api && npm run verify:bundle

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const entry = path.join(repo, "apps", "api", "dist", "server.mjs");
if (!existsSync(entry)) {
  console.error(`no bundle at ${entry}: run "npm run bundle --workspace @ascend/api" first`);
  process.exit(1);
}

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
const port = await freePort();
const deadPort = await freePort();

// What the desktop shell passes (apps/desktop/src/main.ts, ensurePackagedServices), and then only what
// keeps this copy to itself: its own folders, no engine, no update check, no scheduler, no machine access.
const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(port),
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

let output = "";
const service = spawn(process.execPath, [entry], { cwd: path.dirname(entry), env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
service.stdout.on("data", (chunk) => { output += chunk; });
service.stderr.on("data", (chunk) => { output += chunk; });
let exited = null;
service.on("exit", (code) => { exited = code; });

const stop = () => {
  if (exited === null) {
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(service.pid), "/T", "/F"], { stdio: "ignore" });
      else service.kill("SIGKILL");
    } catch { /* already gone */ }
  }
  try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder; the system clears it */ }
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, () => { stop(); process.exit(1); });

const base = `http://127.0.0.1:${port}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const check = (name, passed, detail = "") => {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
  if (!passed) failures.push(name);
};

try {
  let healthy = false;
  for (let attempt = 0; attempt < 120 && exited === null && !healthy; attempt += 1) {
    try { healthy = (await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) })).ok; } catch { await pause(500); }
  }
  check("the bundled API starts and /health answers", healthy, exited !== null ? `it exited with code ${exited}` : "no answer in a minute");

  if (healthy) {
    const fromWindow = await fetch(`${base}/v1/capabilities`, { headers: { Origin: "http://127.0.0.1:3210", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "empty" } });
    check("a request from the installed window's own origin is answered", fromWindow.status === 200, `status ${fromWindow.status}`);

    const fromElsewhere = await fetch(`${base}/v1/capabilities`, { headers: { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" } });
    check("a request from a page on another site is refused", fromElsewhere.status === 403, `status ${fromElsewhere.status}`);

    const asked = await fetch(`${base}/v1/assist`, {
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
} catch (error) {
  check("the smoke ran to its end", false, error instanceof Error ? error.message : String(error));
} finally {
  stop();
}

if (failures.length > 0) {
  console.error(`\nThe bundled API failed ${failures.length} check${failures.length === 1 ? "" : "s"}. What it wrote:\n${output.slice(-3000)}`);
  process.exit(1);
}
console.log("\nThe bundled API passed.");
