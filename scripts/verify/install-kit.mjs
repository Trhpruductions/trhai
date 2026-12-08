// What setup-smoke.mjs and update-smoke.mjs share: where the build and the installed program are,
// how a Setup file is run without its pages, and how the published release is fetched.
//
// Both install the app for the current user and so replace any copy installed there. They run on
// GitHub's build machines only; `onlyOnABuildMachine` is the refusal each starts with.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, "..", "..");
export const desktop = path.join(repo, "apps", "desktop");
export const builder = JSON.parse(readFileSync(path.join(desktop, "electron-builder.json"), "utf8"));
/** The version this checkout builds. */
export const version = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
/** The Setup file `npm run package:win` leaves, and the unpacked app beside it. */
export const builtSetup = path.join(desktop, "release", `TRH-AI-Setup-${version}.exe`);
export const builtAsar = path.join(desktop, "release", "win-unpacked", "resources", "app.asar");
/** Where the Setup file puts the program for the current user. */
export const installed = path.join(process.env.LOCALAPPDATA ?? "", "Programs", builder.extraMetadata.name);
export const installedExe = path.join(installed, `${builder.productName}.exe`);

/** Stops the script anywhere but Windows on a GitHub build machine. */
export function onlyOnABuildMachine() {
  if (process.platform !== "win32") {
    console.error("The Setup file is a Windows installer; this runs on Windows only.");
    process.exit(1);
  }
  if (process.env.GITHUB_ACTIONS !== "true") {
    console.error("NOT RUN: this installs the app for the current user and replaces any copy installed there. It runs on GitHub's build machines only.");
    process.exit(2);
  }
}

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The checks of one script: `check` prints a line and remembers a failure; `failures` is what failed. */
export function checks() {
  const failures = [];
  const check = (name, passed, detail = "") => {
    console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
    if (!passed) failures.push(name);
    return passed;
  };
  return { check, failures };
}

export const sha512 = (file, encoding) => createHash("sha512").update(readFileSync(file)).digest(encoding);

/** The version Windows shows for a program file; an empty string when it cannot be read (it is not there, or is being written). */
export function fileVersion(file) {
  try {
    return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "(Get-Item -LiteralPath $env:SMOKE_FILE).VersionInfo.ProductVersion"],
      { encoding: "utf8", env: { ...process.env, SMOKE_FILE: file }, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

/** Whether the installed program is this version (Windows may show it with a fourth number). */
export function installedIs(wanted) {
  const now = fileVersion(installedExe);
  return now === wanted || now.startsWith(`${wanted}.`);
}

/** A port nothing is listening on. */
export const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/** Run a Setup file with no pages and wait for it. What went wrong, or an empty string. */
export function install(setup) {
  const ran = spawnSync(setup, ["/S"], { stdio: "ignore", timeout: 300000 });
  if (ran.error) return ran.error.message;
  return ran.status === 0 ? "" : `the installer ended with code ${ran.status}`;
}

/** Whether a.b.c is a later version than x.y.z. */
export function newer(one, other) {
  const parts = (text) => text.split("-")[0].split(".").map((part) => Number(part) || 0);
  const [a, b] = [parts(one), parts(other)];
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0);
  }
  return false;
}

/**
 * The release people have now, fetched the way an installed copy finds it: latest.yml, then the
 * Setup it names, saved into `folder`. Throws with the reason when either cannot be had.
 */
export async function fetchPublished(folder) {
  const feed = builder.publish.find((entry) => entry.provider === "github");
  const base = `https://github.com/${feed.owner}/${feed.repo}/releases/latest/download`;
  const yml = await (await fetch(`${base}/latest.yml`, { signal: AbortSignal.timeout(30000) })).text();
  const field = (name) => new RegExp(`^${name}:\\s*(.+)$`, "m").exec(yml)?.[1].trim().replace(/^['"]|['"]$/g, "") ?? "";
  const published = { version: field("version"), file: field("path"), sha512: field("sha512"), setup: "" };
  if (!published.version || !published.file || !published.sha512) throw new Error("latest.yml does not name a version, a file and a SHA-512");
  const response = await fetch(`${base}/${encodeURIComponent(published.file)}`, { signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw new Error(`${published.file}: status ${response.status}`);
  published.setup = path.join(folder, published.file);
  writeFileSync(published.setup, Buffer.from(await response.arrayBuffer()));
  return published;
}

/** Whether anything accepts a connection on this port, at either loopback address. */
export async function listening(port) {
  const tries = await Promise.all(["127.0.0.1", "::1"].map((host) => new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(1000);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  })));
  return tries.some(Boolean);
}

/** Stops every process running from the installed program's folder, once; how many there were. */
function stopInstalledOnce() {
  try {
    const stopped = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      "$n = 0; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:SMOKE_DIR, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $n++ }; $n"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, SMOKE_DIR: installed + path.sep } });
    return Number(stopped.trim()) || 0;
  } catch {
    return 0;
  }
}

/**
 * Stops every process running from the installed program's folder, and waits for its two ports to
 * be free. True once nothing from the folder has run and nothing has held either port for three
 * seconds; false if that never happened within a minute.
 *
 * Stopped again and again, not once: a copy can start after the list is taken. Found 2026-12-08,
 * when the update check failed on a pull request that changed nothing in the app. After an update
 * the app comes back, and the restart helper may still be waiting on the installer. Stopped once,
 * the copy started next was left running. It held ports 4000 and 3210, so the updated program the
 * check started next could not start its own services.
 */
export async function stopInstalled() {
  const began = Date.now();
  let quietSince = null;
  while (Date.now() - began < 60000) {
    const stopped = stopInstalledOnce();
    const busy = (await listening(4000)) || (await listening(3210));
    if (stopped === 0 && !busy) {
      quietSince ??= Date.now();
      if (Date.now() - quietSince >= 3000) return true;
    } else {
      quietSince = null;
    }
    await pause(500);
  }
  return false;
}
