// The Setup file itself: installed over the release people have now, and the installed app started.
//
// packaged-smoke.mjs starts the unpacked app the build leaves. What people actually run is the
// Setup file, and every copy that takes an update runs the new Setup over the version it has. This
// does that once, on GitHub's build machine:
//
//   1. The published release's own update file (latest.yml) and Setup are fetched, and the Setup's
//      SHA-512 is the one latest.yml names. This is what an installed copy checks before it installs.
//   2. The published Setup installs, silently, for the current user.
//   3. The Setup that was just built installs over it, silently.
//   4. The installed program is the one just built: its version, and its app.asar byte for byte.
//   5. The installed program has its API, its web server and the web server's own modules.
//   6. The installed program passes packaged-smoke.mjs: it starts its own API and web server, opens
//      its window, reaches the API from the window, leaves the start-up screen, and stops its
//      services when the window is closed.
//
// It installs the app for the current user and so replaces any copy installed there. It therefore
// runs on GitHub's build machines only and refuses anywhere else. What it does not cover: the
// update as an installed copy performs it (its own download, its restart), which is the released
// program's code, not this build's.
//
//   npm run package:win && npm run verify:setup      (on a GitHub build machine)

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");

if (process.platform !== "win32") {
  console.error("The Setup file is a Windows installer; this runs on Windows only.");
  process.exit(1);
}
if (process.env.GITHUB_ACTIONS !== "true") {
  console.error("NOT RUN: this installs the app for the current user and replaces any copy installed there. It runs on GitHub's build machines only.");
  process.exit(2);
}

const desktop = path.join(repo, "apps", "desktop");
const version = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
const builder = JSON.parse(readFileSync(path.join(desktop, "electron-builder.json"), "utf8"));
const feed = builder.publish.find((entry) => entry.provider === "github");
const newSetup = path.join(desktop, "release", `TRH-AI-Setup-${version}.exe`);
const builtAsar = path.join(desktop, "release", "win-unpacked", "resources", "app.asar");
if (!existsSync(newSetup) || !existsSync(builtAsar)) {
  console.error(`no Setup at ${newSetup} (or no unpacked app beside it): run "npm run package:win" first`);
  process.exit(1);
}
const installed = path.join(process.env.LOCALAPPDATA, "Programs", builder.extraMetadata.name);
const installedExe = path.join(installed, `${builder.productName}.exe`);

const failures = [];
const check = (name, passed, detail = "") => {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
  if (!passed) failures.push(name);
  return passed;
};
const sha512 = (file, encoding) => createHash("sha512").update(readFileSync(file)).digest(encoding);
/** The version Windows shows for a program file; an empty string when it cannot be read. */
const fileVersion = (file) => {
  try {
    return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "(Get-Item -LiteralPath $env:SMOKE_FILE).VersionInfo.ProductVersion"],
      { encoding: "utf8", env: { ...process.env, SMOKE_FILE: file } }).trim();
  } catch {
    return "";
  }
};
/** Run a Setup file with no pages and wait for it. What went wrong, or an empty string. */
const install = (setup) => {
  const ran = spawnSync(setup, ["/S"], { stdio: "ignore", timeout: 300000 });
  if (ran.error) return ran.error.message;
  return ran.status === 0 ? "" : `the installer ended with code ${ran.status}`;
};

const temp = mkdtempSync(path.join(tmpdir(), "aethqorin-setup-smoke-"));
try {
  // 1. The release people have now, fetched the way an installed copy finds it.
  const base = `https://github.com/${feed.owner}/${feed.repo}/releases/latest/download`;
  let published = null;
  let fetchProblem = "";
  try {
    const yml = await (await fetch(`${base}/latest.yml`, { signal: AbortSignal.timeout(30000) })).text();
    const field = (name) => new RegExp(`^${name}:\\s*(.+)$`, "m").exec(yml)?.[1].trim().replace(/^['"]|['"]$/g, "") ?? "";
    published = { version: field("version"), file: field("path"), sha512: field("sha512") };
    if (!published.version || !published.file || !published.sha512) throw new Error("latest.yml does not name a version, a file and a SHA-512");
    const response = await fetch(`${base}/${encodeURIComponent(published.file)}`, { signal: AbortSignal.timeout(240000) });
    if (!response.ok) throw new Error(`${published.file}: status ${response.status}`);
    published.setup = path.join(temp, published.file);
    writeFileSync(published.setup, Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    fetchProblem = error instanceof Error ? error.message : String(error);
  }
  const fetched = check("the published release's Setup is fetched and its SHA-512 is the one latest.yml names",
    !fetchProblem && sha512(published.setup, "base64") === published.sha512,
    fetchProblem || `latest.yml names another SHA-512 for ${published?.file}`);

  // 2. Installed as a person has it.
  if (fetched) {
    const problem = install(published.setup);
    const now = problem ? "" : fileVersion(installedExe);
    check(`the published Setup installs (version ${published.version})`, !problem && now.startsWith(published.version), problem || `the installed program says version "${now}"`);
  }

  // 3 and 4. The new Setup over it.
  const problem = install(newSetup);
  const now = problem ? "" : fileVersion(installedExe);
  const over = fetched ? `over ${published.version}` : "on a PC without the app";
  const replaced = check(`the Setup just built installs ${over} (version ${version})`, !problem && now.startsWith(version), problem || `the installed program says version "${now}"`);

  if (replaced) {
    const asar = path.join(installed, "resources", "app.asar");
    check("the installed program is the one just built (app.asar, byte for byte)", existsSync(asar) && sha512(asar, "hex") === sha512(builtAsar, "hex"), existsSync(asar) ? "the installed app.asar differs from the built one" : "no app.asar in the installed program");

    const needed = [["resources", "api", "server.mjs"], ["resources", "web", "apps", "trhai-web", "scripts", "serve.mjs"], ["resources", "web", "apps", "trhai-web", "server.js"], ["resources", "web", "node_modules", "next", "package.json"]];
    const missing = needed.map((parts) => path.join(...parts)).filter((relative) => !existsSync(path.join(installed, relative)));
    check("the installed program has its API, its web server and the web server's modules", missing.length === 0, `missing: ${missing.join(", ")}`);

    // 6. The installed program, started.
    console.log("\nStarting the installed program:");
    const smoke = spawnSync(process.execPath, [path.join(here, "packaged-smoke.mjs"), installed, "installed-window.png"], { stdio: "inherit", timeout: 600000 });
    console.log("");
    check("the installed program starts, opens its window, reaches its API and closes cleanly", smoke.status === 0, smoke.error ? smoke.error.message : `packaged-smoke.mjs ended with code ${smoke.status}`);
  }
} catch (error) {
  check("the check ran to its end", false, error instanceof Error ? error.message : String(error));
} finally {
  try { rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* a temp folder; the system clears it */ }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check${failures.length === 1 ? "" : "s"} failed.`);
  process.exit(1);
}
console.log("\nThe Setup file installed over the published release, and the installed program started and closed cleanly.");
