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
// runs on GitHub's build machines only and refuses anywhere else. The update as an installed copy
// performs it (its own download, its restart) is update-smoke.mjs.
//
//   npm run package:win && npm run verify:setup      (on a GitHub build machine)

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { builtAsar, builtSetup, checks, fetchPublished, fileVersion, here, install, installed, installedExe, installedIs, onlyOnABuildMachine, sha512, version } from "./install-kit.mjs";

onlyOnABuildMachine();
if (!existsSync(builtSetup) || !existsSync(builtAsar)) {
  console.error(`no Setup at ${builtSetup} (or no unpacked app beside it): run "npm run package:win" first`);
  process.exit(1);
}

const { check, failures } = checks();
const temp = mkdtempSync(path.join(tmpdir(), "aethqorin-setup-smoke-"));
try {
  // 1. The release people have now, fetched the way an installed copy finds it.
  let published = null;
  let fetchProblem = "";
  try {
    published = await fetchPublished(temp);
  } catch (error) {
    fetchProblem = error instanceof Error ? error.message : String(error);
  }
  const fetched = check("the published release's Setup is fetched and its SHA-512 is the one latest.yml names",
    !fetchProblem && sha512(published.setup, "base64") === published.sha512,
    fetchProblem || `latest.yml names another SHA-512 for ${published?.file}`);

  // 2. Installed as a person has it.
  if (fetched) {
    const problem = install(published.setup);
    check(`the published Setup installs (version ${published.version})`, !problem && installedIs(published.version), problem || `the installed program says version "${fileVersion(installedExe)}"`);
  }

  // 3 and 4. The new Setup over it.
  const problem = install(builtSetup);
  const over = fetched ? `over ${published.version}` : "on a PC without the app";
  const replaced = check(`the Setup just built installs ${over} (version ${version})`, !problem && installedIs(version), problem || `the installed program says version "${fileVersion(installedExe)}"`);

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
