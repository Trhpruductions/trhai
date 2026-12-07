// An update, taken the way an installed copy takes it.
//
// setup-smoke.mjs runs the Setup file by hand. An installed copy does not: its own updater finds
// the new version on its feed, downloads the Setup, checks it against the checksum the feed names,
// quits, runs it, and the app comes back. If that path is broken in a version, every copy that
// installs the version is stuck on it for good (0.1.10 and 0.1.11 are: they cannot see a release).
// So before a version is published, on GitHub's build machine:
//
//   A. The published release takes this build as its update - when this build is a newer version
//      (on the release branch). The app people have now is installed and started, its feed pointed
//      at the files just built, and it is driven through its own window: check, download, install.
//   B. This build takes an update. A second Setup is made from the same build under the next
//      version number, and the app just built is driven through the same steps to it. This is
//      what shows a version can still be updated after it ships.
//
// For each: the app sees the newer version; it downloads it and accepts its checksum; the installer
// it runs puts the new version in place; the app comes back by itself; and the updated program
// passes packaged-smoke.mjs.
//
// The feed is a folder served over http on this machine (TRHAI_DESKTOP_UPDATE_URL), the way an
// update is tried by hand without publishing. Nothing is published and no release is changed. It
// installs the app for the current user, so it runs on GitHub's build machines only.
//
//   npm run package:win && npm run verify:update      (on a GitHub build machine)

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { evaluate, pages } from "./cdp.mjs";
import { builtSetup, checks, desktop, fetchPublished, fileVersion, freePort, here, install, installed, installedExe, installedIs, newer, onlyOnABuildMachine, pause, sha512, stopInstalled, version } from "./install-kit.mjs";

onlyOnABuildMachine();
if (!existsSync(builtSetup) || !existsSync(path.join(desktop, "release", "latest.yml"))) {
  console.error(`no Setup at ${builtSetup} (or no latest.yml beside it): run "npm run package:win" first`);
  process.exit(1);
}

const { check, failures } = checks();
const temp = mkdtempSync(path.join(tmpdir(), "aethqorin-update-smoke-"));
const webBase = "http://127.0.0.1:3210";

/** A folder served over http: what TRHAI_DESKTOP_UPDATE_URL is pointed at. `asked` is every path the app requested. */
function serve(folder) {
  const asked = [];
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, "http://feed").pathname.slice(1));
    asked.push(`${request.method} ${name}`);
    const file = path.join(folder, path.basename(name));
    if (!name || name !== path.basename(name) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Length": statSync(file).size, "Content-Type": "application/octet-stream" });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, asked, close: () => server.close() })));
}

/** Try until it gives something or the time is up. */
async function until(seconds, attemptOnce) {
  for (let attempt = 0; attempt < seconds * 2; attempt += 1) {
    try {
      const value = await attemptOnce();
      if (value) return value;
    } catch { /* not yet */ }
    await pause(500);
  }
  return null;
}

/** What the restart helper wrote, from whichever profile it was given. */
function restartLog(profile) {
  const file = path.join(profile, "logs", "update-restart.log");
  return existsSync(file) ? readFileSync(file, "utf8").trim().split(/\r?\n/).slice(-6).join(" | ") : "(no restart log)";
}

/**
 * The installed program (version `from`) takes the update in `feedFolder` (version `to`) by itself,
 * driven through its window's own bridge. True when the new version is in place and running.
 */
async function takeUpdate(from, to, feedFolder, picture) {
  const label = `${from} -> ${to}`;
  const feed = await serve(feedFolder);
  const profile = path.join(temp, `profile-${from}-${to}`);
  const debugPort = await freePort();
  const env = {
    ...process.env,
    ELECTRON_ENABLE_LOGGING: "1",
    TRHAI_DESKTOP_UPDATE_URL: feed.url,
    TRHAI_ENGINE: "off",
    TRHAI_REQUIRED_SETUP: "off",
    TRHAI_MACHINE_ACCESS: "off",
    SCHEDULER: "off"
  };
  for (const name of ["TRHAI_UPDATE_CHECK", "ELECTRON_RUN_AS_NODE", "PORTABLE_EXECUTABLE_DIR"]) delete env[name];

  let output = "";
  const child = spawn(installedExe, [`--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`], { cwd: installed, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  child.on("error", (error) => { output += `could not start: ${error.message}\n`; });

  let done = false;
  try {
    const page = await until(150, () => pages(debugPort).then((open) => open.find((candidate) => candidate.url.startsWith(webBase)) ?? null));
    const bridge = page ? await until(30, () => evaluate(page, "typeof window.ascendDesktop?.updates?.check === 'function'")) : null;
    if (!check(`${label}: the installed app (${from}) starts and its window has the update bridge`, bridge === true, page ? "window.ascendDesktop.updates is not there" : "its window did not open on the app's page")) return false;

    const status = () => evaluate(page, "window.ascendDesktop.updates.status()");
    // The app checks by itself 20 seconds after it starts; asking is what the window's own button does.
    await evaluate(page, "window.ascendDesktop.updates.check().then(() => true, () => true)", 60000);
    const seen = await until(60, async () => {
      const now = await status();
      return ["available", "downloading", "downloaded", "not-available", "error", "unsupported"].includes(now.state) ? now : null;
    });
    const offered = seen && ["available", "downloading", "downloaded"].includes(seen.state) && seen.version === to;
    if (!check(`${label}: it sees version ${to} on its update feed`, Boolean(offered), `its updater says ${JSON.stringify(seen)}; it asked the feed for: ${feed.asked.join(", ") || "nothing"}`)) return false;

    await evaluate(page, "window.ascendDesktop.updates.download().then(() => true, () => true)", 60000);
    const fetched = await until(300, async () => {
      const now = await status();
      return now.state === "downloaded" || now.state === "error" ? now : null;
    });
    if (!check(`${label}: it downloads the update and accepts its checksum`, fetched?.state === "downloaded" && fetched.version === to, `its updater says ${JSON.stringify(fetched)}; it asked the feed for: ${feed.asked.join(", ")}`)) return false;

    // From here the app quits into the installer, so the answer to this call may never come.
    try { await evaluate(page, "void window.ascendDesktop.updates.install(); true", 5000); } catch { /* it went before it answered */ }

    const replaced = await until(300, () => installedIs(to));
    if (!check(`${label}: the installer it ran put version ${to} in place`, Boolean(replaced), `the installed program still says version "${fileVersion(installedExe)}"; restart helper: ${restartLog(profile)}`)) return false;

    const back = await until(180, async () => (await fetch("http://127.0.0.1:4000/health", { signal: AbortSignal.timeout(2000) })).ok);
    check(`${label}: the app comes back by itself after the update`, Boolean(back), `nothing answered on port 4000 in 3 minutes; restart helper: ${restartLog(profile)}`);
    done = true;
  } catch (error) {
    check(`${label}: the update ran to its end`, false, error instanceof Error ? error.message : String(error));
  } finally {
    feed.close();
    await stopInstalled();
    if (!done) console.error(`What the app (${from}) wrote:\n${output.slice(-2500)}`);
  }

  console.log(`\nStarting the updated program (${to}):`);
  const smoke = spawnSync(process.execPath, [path.join(here, "packaged-smoke.mjs"), installed, picture], { stdio: "inherit", timeout: 600000 });
  console.log("");
  return check(`${label}: the updated program starts, opens its window, reaches its API and closes cleanly`, smoke.status === 0, smoke.error ? smoke.error.message : `packaged-smoke.mjs ended with code ${smoke.status}`);
}

try {
  // A. The release people have now takes this build - only when this build is a newer version.
  let published = null;
  try {
    published = await fetchPublished(temp);
  } catch (error) {
    check("the published release is fetched", false, error instanceof Error ? error.message : String(error));
  }
  if (published && newer(version, published.version)) {
    const problem = sha512(published.setup, "base64") === published.sha512 ? install(published.setup) : "its SHA-512 is not the one latest.yml names";
    if (check(`the published Setup installs (version ${published.version})`, !problem && installedIs(published.version), problem || `the installed program says version "${fileVersion(installedExe)}"`)) {
      await takeUpdate(published.version, version, path.join(desktop, "release"), "updated-from-published-window.png");
    }
  } else if (published) {
    console.log(`skip the published release taking this build as its update: this build (${version}) is not a newer version than the published one (${published.version}). It runs on the release branch.`);
  }

  // B. This build takes an update: the same build again, under the next version number.
  const [major, minor, patch] = version.split("-")[0].split(".").map(Number);
  const next = `${major}.${minor}.${patch + 1}`;
  const nextFolder = path.join(desktop, "release-next");
  rmSync(nextFolder, { recursive: true, force: true });
  mkdirSync(nextFolder, { recursive: true });
  console.log(`\nBuilding the same app as version ${next}, to be the update:`);
  const built = spawnSync(`npx electron-builder --win nsis --config electron-builder.json --publish never -c.extraMetadata.version=${next} -c.directories.output=release-next`, { cwd: desktop, shell: true, stdio: "inherit", timeout: 900000 });
  const nextSetup = path.join(nextFolder, `TRH-AI-Setup-${next}.exe`);
  const haveNext = built.status === 0 && existsSync(nextSetup) && existsSync(path.join(nextFolder, "latest.yml"));
  if (check(`a Setup for the next version (${next}) is built from the same app`, haveNext, built.status === 0 ? `release-next holds: ${readdirSync(nextFolder).join(", ")}` : `electron-builder ended with code ${built.status}`)) {
    await stopInstalled();
    const problem = install(builtSetup);
    if (check(`the Setup just built installs (version ${version})`, !problem && installedIs(version), problem || `the installed program says version "${fileVersion(installedExe)}"`)) {
      await takeUpdate(version, next, nextFolder, "updated-window.png");
    }
  }
} catch (error) {
  check("the check ran to its end", false, error instanceof Error ? error.message : String(error));
} finally {
  await stopInstalled();
  try { rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* a temp folder; the system clears it */ }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check${failures.length === 1 ? "" : "s"} failed.`);
  process.exit(1);
}
console.log("\nAn installed copy took the update by itself, and the updated program started and closed cleanly.");
