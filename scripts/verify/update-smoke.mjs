// An update, taken the way an installed copy takes it.
//
// setup-smoke.mjs runs the Setup file by hand. An installed copy does not: its own updater finds
// the new version on its feed, downloads the Setup, checks it against the checksum the feed names,
// quits, runs it, and the app comes back. If that path is broken in a version, every copy that
// installs the version is stuck on it for good (0.1.10 and 0.1.11 are: they cannot see a release).
// So before a version is published, on GitHub's build machine:
//
//   A. The published release takes this build as its update - when this build is a newer version
//      (on the release branch). The app people have now is installed and started with its feed
//      pointed at the files just built and its release page being this version's own. When that
//      page says the update is required, nobody asks: the app has to take it by itself, which is
//      how every copy gets a required release.
//   B. This build takes an update when asked. A second Setup is made from the same build under
//      the next version number, and the app just built is driven through its own window: check,
//      download, install. This is what shows a version can still be updated after it ships.
//   C. This build takes a required update without being asked. A third Setup, one number on, with
//      a release page that says it is required. Nothing is clicked: the app has to find it,
//      download it, restart into the installer two minutes later and come back.
//
// For each: the app sees the newer version; it downloads it and accepts its checksum; the installer
// it runs puts the new version in place; the app comes back by itself; and the updated program
// passes packaged-smoke.mjs.
//
// Both feeds are served from this machine: the update files (TRHAI_DESKTOP_UPDATE_URL, the way an
// update is tried by hand without publishing) and the release page as the app's API reads it
// (TRHAI_UPDATE_FEED_URL, in GitHub's shape). Nothing is published and no release is changed. It
// installs the app for the current user, so it runs on GitHub's build machines only.
//
//   npm run package:win && npm run verify:update      (on a GitHub build machine)

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { isRequiredReleaseText, releasePageText, requiredUpdateLine } from "@ascend/shared";
import { evaluate, pages } from "./cdp.mjs";
import { builder, builtSetup, checks, desktop, fetchPublished, fileVersion, freePort, here, install, installed, installedExe, installedIs, newer, onlyOnABuildMachine, pause, sha512, stopInstalled, version } from "./install-kit.mjs";

onlyOnABuildMachine();
if (!existsSync(builtSetup) || !existsSync(path.join(desktop, "release", "latest.yml"))) {
  console.error(`no Setup at ${builtSetup} (or no latest.yml beside it): run "npm run package:win" first`);
  process.exit(1);
}

const { check, failures } = checks();
const temp = mkdtempSync(path.join(tmpdir(), "aethqorin-update-smoke-"));
const webBase = "http://127.0.0.1:3210";
const github = builder.publish.find((entry) => entry.provider === "github");

/**
 * The two things an installed copy reads, served from this machine: the update files in `folder`,
 * and `release.json`, the latest release in GitHub's shape with `pageText` as its page. `asked` is
 * every path the app requested.
 */
function serve(folder, toVersion, pageText) {
  const asked = [];
  const release = JSON.stringify({
    tag_name: `v${toVersion}`,
    name: `${builder.productName} v${toVersion}`,
    html_url: `https://github.com/${github.owner}/${github.repo}/releases`,
    published_at: new Date().toISOString(),
    body: pageText,
    draft: false,
    prerelease: false,
    assets: []
  });
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, "http://feed").pathname.slice(1));
    asked.push(`${request.method} ${name}`);
    if (name === "release.json") {
      response.writeHead(200, { "Content-Type": "application/json" }).end(release);
      return;
    }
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
 * The installed program (version `from`) takes the update in `feedFolder` (version `to`) by itself.
 * Its release page is `pageText`. When that page says the update is required, nothing is asked of
 * the app: it has to download and restart on its own. Otherwise it is driven through its window's
 * bridge, as a person clicking would. True when the new version is in place and passes its checks.
 */
async function takeUpdate(from, to, feedFolder, picture, pageText) {
  const required = isRequiredReleaseText(pageText);
  const label = `${from} -> ${to}${required ? " (required)" : ""}`;
  const feed = await serve(feedFolder, to, pageText);
  const profile = path.join(temp, `profile-${from}-${to}`);
  const debugPort = await freePort();
  const env = {
    ...process.env,
    ELECTRON_ENABLE_LOGGING: "1",
    TRHAI_DESKTOP_UPDATE_URL: feed.url,
    TRHAI_UPDATE_FEED_URL: `${feed.url}/release.json`,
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

    // Up to 0.1.12 the shell could load the app's page a second time a few seconds after the first
    // (fixed since), and a call into the page is lost when that happens. The published release is
    // one of those versions, so nothing is asked of the window until that moment is past.
    await pause(8000);

    // Reading where the updater stands asks nothing of it.
    const status = () => evaluate(page, "window.ascendDesktop.updates.status()");
    const asked = () => `it asked the feed for: ${feed.asked.join(", ") || "nothing"}`;

    if (required) {
      // The app's own API has to read the page as a required release of this version: that is what the app goes by.
      const read = await until(60, async () => {
        const body = await (await fetch("http://127.0.0.1:4000/v1/updates", { signal: AbortSignal.timeout(5000) })).json();
        return body.data?.latest ? body.data.latest : null;
      });
      if (!check(`${label}: its API reads the release page as version ${to}, required`, read?.version === to && read.required === true, `its API says ${JSON.stringify(read ? { version: read.version, required: read.required } : null)}; ${asked()}`)) return false;

      // The app checks by itself 20 seconds after it starts. Nothing is asked of it here.
      const began = await until(120, async () => {
        const now = await status();
        return ["downloading", "downloaded", "error", "unsupported"].includes(now.state) ? now : null;
      });
      if (!check(`${label}: it starts downloading the update without being asked`, Boolean(began) && ["downloading", "downloaded"].includes(began.state) && began.version === to, `its updater says ${JSON.stringify(began ?? await status().catch(() => null))}; ${asked()}`)) return false;
    } else {
      // Asking is what the window's own button does.
      await evaluate(page, "window.ascendDesktop.updates.check().then(() => true, () => true)", 60000);
      const seen = await until(60, async () => {
        const now = await status();
        return ["available", "downloading", "downloaded", "not-available", "error", "unsupported"].includes(now.state) ? now : null;
      });
      const offered = seen && ["available", "downloading", "downloaded"].includes(seen.state) && seen.version === to;
      if (!check(`${label}: it sees version ${to} on its update feed`, Boolean(offered), `its updater says ${JSON.stringify(seen)}; ${asked()}`)) return false;
      await evaluate(page, "window.ascendDesktop.updates.download().then(() => true, () => true)", 60000);
    }

    const fetched = await until(300, async () => {
      const now = await status();
      return now.state === "downloaded" || now.state === "error" ? now : null;
    });
    if (!check(`${label}: it downloads the update and accepts its checksum`, fetched?.state === "downloaded" && fetched.version === to, `its updater says ${JSON.stringify(fetched)}; ${asked()}`)) return false;

    if (!required) {
      // From here the app quits into the installer, so the answer to this call may never come.
      try { await evaluate(page, "void window.ascendDesktop.updates.install(); true", 5000); } catch { /* it went before it answered */ }
    }

    // A required update restarts by itself two minutes after it is ready.
    const replaced = await until(required ? 480 : 300, () => installedIs(to));
    const how = required ? "it restarts into the installer by itself, and the installer puts" : "the installer it ran put";
    if (!check(`${label}: ${how} version ${to} in place`, Boolean(replaced), `the installed program still says version "${fileVersion(installedExe)}"; restart helper: ${restartLog(profile)}`)) return false;

    const back = await until(180, async () => (await fetch("http://127.0.0.1:4000/health", { signal: AbortSignal.timeout(2000) })).ok);
    check(`${label}: the app comes back by itself after the update`, Boolean(back), `nothing answered on port 4000 in 3 minutes; restart helper: ${restartLog(profile)}`);
    // The installer can bring the app back before the restart helper has finished. The helper then
    // starts the app itself unless a copy is running. Stopped before it decides, the copy it starts
    // would be running beside the program checked next. So the helper's last word is waited for.
    const helperDone = restartLog(profile) === "(no restart log)" || await until(120, () => /already running|starting the app|no longer installed/.test(restartLog(profile)));
    console.log(`     restart helper${helperDone ? "" : " (still waiting after 2 minutes)"}: ${restartLog(profile)}`);
    done = true;
  } catch (error) {
    check(`${label}: the update ran to its end`, false, error instanceof Error ? error.message : String(error));
  } finally {
    feed.close();
    const quiet = await stopInstalled();
    if (!done) console.error(`What the app (${from}) wrote:\n${output.slice(-2500)}`);
    if (!quiet) console.error(`The program from ${installed} was still running, or ports 4000 and 3210 still busy, a minute after it was stopped.`);
  }

  console.log(`\nStarting the updated program (${to}):`);
  const smoke = spawnSync(process.execPath, [path.join(here, "packaged-smoke.mjs"), installed, picture], { stdio: "inherit", timeout: 600000 });
  console.log("");
  return check(`${label}: the updated program starts, opens its window, reaches its API and closes cleanly`, smoke.status === 0, smoke.error ? smoke.error.message : `packaged-smoke.mjs ended with code ${smoke.status}`);
}

/** The same app built again as another version, into its own folder under apps/desktop. True when its Setup and latest.yml are there. */
function buildAs(asVersion, folderName) {
  const folder = path.join(desktop, folderName);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  console.log(`\nBuilding the same app as version ${asVersion}, to be an update:`);
  const built = spawnSync(`npx electron-builder --win nsis --config electron-builder.json --publish never -c.extraMetadata.version=${asVersion} -c.directories.output=${folderName}`, { cwd: desktop, shell: true, stdio: "inherit", timeout: 900000 });
  const have = built.status === 0 && existsSync(path.join(folder, `TRH-AI-Setup-${asVersion}.exe`)) && existsSync(path.join(folder, "latest.yml"));
  check(`a Setup for version ${asVersion} is built from the same app`, have, built.status === 0 ? `${folderName} holds: ${readdirSync(folder).join(", ")}` : `electron-builder ended with code ${built.status}`);
  return have ? folder : null;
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
    // This version's own release page, as the Release workflow will publish it: required or not is read from it.
    const page = releasePageText(version) ?? `Version ${version}.`;
    const problem = sha512(published.setup, "base64") === published.sha512 ? install(published.setup) : "its SHA-512 is not the one latest.yml names";
    if (check(`the published Setup installs (version ${published.version})`, !problem && installedIs(published.version), problem || `the installed program says version "${fileVersion(installedExe)}"`)) {
      await takeUpdate(published.version, version, path.join(desktop, "release"), "updated-from-published-window.png", page);
    }
  } else if (published) {
    console.log(`skip the published release taking this build as its update: this build (${version}) is not a newer version than the published one (${published.version}). It runs on the release branch.`);
  }

  // B and C. This build takes an update: the same build again, under the next two version numbers.
  const [major, minor, patch] = version.split("-")[0].split(".").map(Number);
  const next = `${major}.${minor}.${patch + 1}`;
  const afterNext = `${major}.${minor}.${patch + 2}`;
  const nextFolder = buildAs(next, "release-next");
  if (nextFolder) {
    await stopInstalled();
    const problem = install(builtSetup);
    let onNext = false;
    if (check(`the Setup just built installs (version ${version})`, !problem && installedIs(version), problem || `the installed program says version "${fileVersion(installedExe)}"`)) {
      // B. Asked, through the window.
      onNext = await takeUpdate(version, next, nextFolder, "updated-window.png", `Version ${next}, made to test an update.`);
    }
    // C. Required, with nobody asking. From the version B left installed, so nothing is installed backwards.
    const afterFolder = onNext ? buildAs(afterNext, "release-after-next") : null;
    if (afterFolder) {
      await takeUpdate(next, afterNext, afterFolder, "updated-required-window.png", [`Version ${afterNext}, made to test a required update.`, "", requiredUpdateLine].join("\n"));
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
console.log("\nAn installed copy took its updates by itself, and each updated program started and closed cleanly.");
