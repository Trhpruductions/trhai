// The packaged program itself, started once before anyone is given it.
//
// bundle-smoke.mjs starts the two services by hand. This starts what an installer carries -
// apps/desktop/release/win-unpacked/TRH AI.exe, the folder `npm run package:win` leaves beside the
// Setup file - and lets it do everything itself: start its API and its web server from its own
// resources, with the Electron it ships acting as Node, and open its window. A file missing from
// the package, a wrong path under resources, a shell that crashes at start: none of that shows in
// any test that runs from the sources, and each has shipped once.
//
// Checks, in order:
//
//   1. The app starts its own API (port 4000, /health).
//   2. It keeps its data in the profile it was given (this check's own footing: nothing may land
//      in the real profile).
//   3. The app starts its own web server (port 3210) and it serves the app's page.
//   4. A script and a stylesheet that page names are served (the files the packager has to place).
//   5. The window opens on that page: the page itself says so, not only the list of open windows,
//      which names a window by the address it is still loading.
//   6. The window has its desktop bridge (the preload script loaded).
//   7. A request made from inside the window reaches the API and is answered. This is the real
//      browser with its own headers; it was refused from 0.1.10 to 0.1.11.
//   8. The start-up screen finishes its checks and leaves.
//   9. The window keeps the page it loaded. Up to 0.1.12, when the web server came up within four
//      seconds, the shell loaded the app's page a second time about a second and a half after the
//      first, and whatever the page was doing was lost.
//  10. Closing the window stops the API and the web server the app started.
//
// A picture of the window is saved to scripts/verify/out/packaged-window.png.
//
// Given a folder, it starts the app in that folder (setup-smoke.mjs gives it the installed program);
// a second argument names the picture.
//
// It uses the app's real ports, so it is never run beside a running copy: it refuses when either
// port is taken. It opens a real window on the desktop, so it refuses while OBS or a game is open.
// Its profile, data, workspace and runtime are a folder in the temp folder, removed afterwards.
// No model engine is started, nothing is downloaded, and the update check is off - a copy built
// from a pull request must not go and install the published release over itself.
//
//   npm run package:win && npm run verify:packaged
//   node scripts/verify/packaged-smoke.mjs [folder holding "TRH AI.exe"] [picture file name]

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closePage, evaluate, pages, screenshot } from "./cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const appFolder = path.resolve(process.argv[2] ?? path.join(repo, "apps", "desktop", "release", "win-unpacked"));
const exe = path.join(appFolder, "TRH AI.exe");
/** The picture's file name under scripts/verify/out: setup-smoke.mjs runs this on the installed program and keeps both. */
const pictureName = path.basename(process.argv[3] ?? "packaged-window.png");
const apiPort = 4000;
const webPort = 3210;

if (process.platform !== "win32") {
  console.error("The packaged app is a Windows program; this runs on Windows only.");
  process.exit(1);
}
if (!existsSync(exe)) {
  console.error(`no packaged app at ${exe}: run "npm run package:win" first`);
  process.exit(1);
}

/** Whether anything accepts a connection on this port, at either loopback address. */
const listening = async (port) => {
  const tries = await Promise.all(["127.0.0.1", "::1"].map((host) => new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(1000);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  })));
  return tries.some(Boolean);
};

for (const port of [apiPort, webPort]) {
  if (await listening(port)) {
    console.error(`NOT RUN: something is already on port ${port}. This starts the packaged app on its real ports and is never run beside a running copy of it.`);
    process.exit(2);
  }
}
const tasks = execFileSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8" }).replace(/"/g, "");
if (/^(cod|cod25-cod|obs64|FiveM|GTA5)\.exe/im.test(tasks)) {
  console.error("NOT RUN: OBS or a game is open, and this opens a window on the desktop.");
  process.exit(2);
}

/** A port nothing is listening on. */
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const root = mkdtempSync(path.join(tmpdir(), "aethqorin-packaged-smoke-"));
for (const folder of ["profile", "workspace", "runtime"]) mkdirSync(path.join(root, folder));
const debugPort = await freePort();

// The shell gives its services their data folder and .env under its profile; the rest is what keeps
// this copy to itself. The services inherit all of it from the shell.
const env = {
  ...process.env,
  ELECTRON_ENABLE_LOGGING: "1",
  TRHAI_DATA_KEY_FILE: path.join(root, "data.key"),
  TRHAI_RUNTIME_DIR: path.join(root, "runtime"),
  TRHAI_ARM_FILE: path.join(root, "arm.json"),
  TRHAI_TRIAL_MARKER: path.join(root, "marker"),
  ASCEND_WORKSPACE: path.join(root, "workspace"),
  TRHAI_ENGINE: "off",
  TRHAI_UPDATE_CHECK: "off",
  TRHAI_REQUIRED_SETUP: "off",
  TRHAI_MACHINE_ACCESS: "off",
  SCHEDULER: "off"
};
for (const name of ["ELECTRON_RUN_AS_NODE", "CORS_ORIGIN", "TRHAI_PAYWALL", "TRHAI_AUTHORITY", "TRHAI_MODEL", "TRHAI_DESKTOP_UPDATE_URL", "DESKTOP_START_URL", "ASCEND_WEB_PORT", "ASCEND_DISABLE_AUTOSTART", "ASCEND_FORCE_FALLBACK_RENDERER"]) delete env[name];

const app = { output: "", exited: null };
const child = spawn(exe, [`--remote-debugging-port=${debugPort}`, `--user-data-dir=${path.join(root, "profile")}`], { cwd: appFolder, env, stdio: ["ignore", "pipe", "pipe"] });
child.stdout.on("data", (chunk) => { app.output += chunk; });
child.stderr.on("data", (chunk) => { app.output += chunk; });
child.on("error", (error) => { app.output += `could not start: ${error.message}\n`; app.exited = -1; });
child.on("exit", (code) => { app.exited = code ?? 0; });

/** Every process still running from the packaged folder: the shell, its windows, the two services. */
const stopAll = () => {
  try {
    execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:SMOKE_EXE } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"],
    { stdio: "ignore", env: { ...process.env, SMOKE_EXE: exe } });
  } catch { /* nothing left */ }
};
const leftRunning = () => {
  try {
    return Number(execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      "@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:SMOKE_EXE }).Count"],
    { encoding: "utf8", env: { ...process.env, SMOKE_EXE: exe } }).trim());
  } catch {
    return -1;
  }
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, () => { stopAll(); process.exit(1); });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const check = (name, passed, detail = "") => {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
  if (!passed) failures.push(name);
};

/** Ask until it answers, the app goes, or the time is up. */
async function answers(url, seconds) {
  for (let attempt = 0; attempt < seconds * 2 && app.exited === null; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return response;
    } catch { /* not up yet */ }
    await pause(500);
  }
  return null;
}
/** Try until it gives something, the app goes, or the time is up. */
async function until(seconds, attemptOnce) {
  for (let attempt = 0; attempt < seconds * 2 && app.exited === null; attempt += 1) {
    try {
      const value = await attemptOnce();
      if (value) return value;
    } catch { /* not yet */ }
    await pause(500);
  }
  return null;
}
const whyNot = (seconds) => app.exited !== null ? `the app exited with code ${app.exited}` : `nothing in ${seconds} seconds`;

try {
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const webBase = `http://127.0.0.1:${webPort}`;

  const healthy = await answers(`${apiBase}/health`, 120);
  check("the packaged app starts its own API", Boolean(healthy), whyNot(120));

  // The smoke's own footing: everything the app keeps must be in the folder it was given, not in the real profile.
  if (healthy) check("the app keeps its data in the profile it was given", existsSync(path.join(root, "profile", "data")), `no data folder under ${path.join(root, "profile")}: --user-data-dir was not honoured`);

  const served = await answers(`${webBase}/`, 120);
  // Asked for again with time to arrive: the two seconds answers() allows covered the body too, and a slow runner ran past them.
  const html = served ? await (await fetch(`${webBase}/`, { signal: AbortSignal.timeout(30000) })).text() : "";
  check("the packaged app starts its own web server and it serves the app's page", Boolean(served) && /AETHQORIN/.test(html), served ? "the page does not carry the app's name" : whyNot(120));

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

  // The shell shows its own loading page until the web server answers, then loads the app.
  const onApp = () => pages(debugPort).then((open) => open.find((page) => page.url.startsWith(webBase)) ?? null);
  const page = await until(120, onApp);
  // DevTools lists a window under the address it is still loading: until the web server's answer
  // arrives, what is inside is the empty page the window started with. So the app's page is open
  // when the page itself says where it is. The moment it began is kept: a page that is loaded
  // again begins at another moment. (This check first set a mark on whatever was in the window
  // when it was listed. On a start where the answer took a moment longer, the mark went on the
  // empty page, left with it, and the check reported a second load that had not happened.)
  const appOrigin = new URL(webBase).origin;
  const firstBegan = page ? await until(30, () => evaluate(page, `location.origin === ${JSON.stringify(appOrigin)} ? performance.timeOrigin : null`)) : null;
  const firstSeenAt = Date.now();
  const arrived = typeof firstBegan === "number";
  const seen = page ? "the window was pointed at the app's page, and the page did not arrive" : `open pages: ${(await pages(debugPort)).map((open) => open.url.slice(0, 80)).join(", ") || "none"}`;
  check("the window opens on the app's page", arrived, app.exited !== null ? whyNot(120) : seen);

  if (page) {

    const bridge = await until(30, () => evaluate(page, "typeof window.ascendDesktop === 'object' && window.ascendDesktop !== null"));
    check("the window has its desktop bridge", bridge === true, "window.ascendDesktop is not there: the preload script did not load");

    let reached = "";
    try {
      reached = String(await evaluate(page, `fetch(${JSON.stringify(`${apiBase}/v1/capabilities`)}).then((response) => response.status, (error) => "failed: " + error.message)`));
    } catch (error) {
      reached = error instanceof Error ? error.message : String(error);
    }
    check("a request from inside the window reaches the API and is answered", reached === "200", `it gave ${reached}`);

    const booted = await until(90, () => evaluate(page, "document.readyState === 'complete' && document.body.innerText.trim().length > 0 && !document.querySelector('.gate-booting')"));
    let showing = "";
    if (booted !== true) {
      try { showing = String(await evaluate(page, "document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300)")); } catch { /* the window is gone */ }
    }
    check("the start-up screen finishes its checks and leaves", booted === true, app.exited !== null ? whyNot(90) : `still showing: ${showing}`);

    // The second load came within about four seconds of the first; eight is past it.
    await pause(Math.max(0, 8000 - (Date.now() - firstSeenAt)));
    let kept = "";
    try {
      const began = await evaluate(page, "performance.timeOrigin");
      kept = began === firstBegan ? "kept" : `the page was loaded a second time, ${((Number(began) - Number(firstBegan)) / 1000).toFixed(1)} seconds after the first`;
    } catch (error) {
      kept = error instanceof Error ? error.message : String(error);
    }
    check("the window keeps the page it loaded and does not load it again", arrived && kept === "kept", arrived ? kept : "the app's page did not arrive, so there was nothing to keep");

    try {
      await pause(1500);
      const picture = path.join(here, "out", pictureName);
      mkdirSync(path.dirname(picture), { recursive: true });
      writeFileSync(picture, await screenshot(page));
      console.log(`     picture of the window: ${picture}`);
    } catch (error) {
      console.log(`     no picture of the window: ${error instanceof Error ? error.message : String(error)}`);
    }

    // The window's own close, so the app quits the way it does for a person: that is what stops the services.
    await closePage(page);
    let stillOn = [apiPort, webPort];
    for (let attempt = 0; attempt < 60 && stillOn.length > 0; attempt += 1) {
      const on = await Promise.all([apiPort, webPort].map(listening));
      stillOn = [apiPort, webPort].filter((_port, index) => on[index]);
      if (stillOn.length > 0) await pause(500);
    }
    check("closing the window stops the API and the web server the app started", stillOn.length === 0, `still listening on ${stillOn.join(" and ")}; processes left from the packaged folder: ${leftRunning()}`);
  }
} catch (error) {
  check("the smoke ran to its end", false, error instanceof Error ? error.message : String(error));
}

/** The end of each log the services wrote under the profile, for a failed run. */
const serviceLogs = () => {
  const folder = path.join(root, "profile", "logs");
  if (!existsSync(folder)) return "(no logs folder under the profile)";
  return readdirSync(folder).filter((name) => name.endsWith(".log")).map((name) => `--- ${name}\n${readFileSync(path.join(folder, name), "utf8").slice(-1500)}`).join("\n") || "(no logs)";
};
const logs = failures.length > 0 ? serviceLogs() : "";

stopAll();
await pause(500);
try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* a temp folder; the system clears it */ }

if (failures.length > 0) {
  console.error(`\n${failures.length} check${failures.length === 1 ? "" : "s"} failed. What the app wrote:\n${app.output.slice(-3000)}\nWhat its services wrote:\n${logs}`);
  process.exit(1);
}
console.log("\nThe packaged app started, opened its window, reached its API and closed cleanly.");
