import test from "node:test";
import assert from "node:assert/strict";
import {
  afterWakeCheckMs, encodedCommand, helperLaunches, helperPowerShell, maxRequiredPostpones, mayPostponeRequired, needsFreshReading, plainUpdateError,
  relaunchScript, requiredPostponeMs, takesRequiredByItself, updateRecheckMs, updateSupport
} from "../src/updateState.js";

// Which copies update themselves, and how a failure is said.

test("only the installed Windows app updates itself", () => {
  const installed = { isPackaged: true, platform: "win32", env: {} };
  assert.deepEqual(updateSupport(installed), { supported: true });
  assert.equal(updateSupport({ ...installed, isPackaged: false }).supported, false, "a copy run from source");
  const portable = updateSupport({ ...installed, env: { PORTABLE_EXECUTABLE_DIR: "C:\\Downloads" } });
  assert.equal(portable.supported, false);
  assert.match((portable as { reason: string }).reason, /portable/);
  assert.equal(updateSupport({ ...installed, platform: "linux" }).supported, false);
  assert.equal(updateSupport({ ...installed, env: { TRHAI_UPDATE_CHECK: "off" } }).supported, false);
});

test("failures are sentences, never stack traces", () => {
  assert.match(plainUpdateError(new Error("net::ERR_INTERNET_DISCONNECTED")), /could not be reached/);
  assert.match(plainUpdateError(new Error("getaddrinfo ENOTFOUND github.com")), /could not be reached/);
  assert.match(plainUpdateError(new Error("sha512 checksum mismatch, expected abc, got def")), /checksum/);
  assert.match(plainUpdateError(new Error("Cannot find latest.yml in the latest release artifacts (https://...): HttpError: 404")), /no installer/);
  assert.match(plainUpdateError(new Error("ENOSPC: no space left on device")), /disk space/);
  const other = plainUpdateError(new Error("something odd\n    at Object.<anonymous> (updater.js:1:1)"));
  assert.equal(other, "The update did not work: something odd");
  assert.equal(plainUpdateError(undefined), "The update did not work.");
});

// What electron-updater 6.8 threw on 2026-10-17, when the repo's only release
// was the pre-release v0.1.5-rc.1: the lookup of the latest release failed,
// and the error quoted the whole feed, whose notes said "with checksums".
function feedError(feedNotes: string) {
  const inner = "Error: Unable to find latest version on GitHub (https://github.com/Trhpruductions/trhai/releases/latest), please ensure a production release exists: HttpError: 406 \n    at createHttpError (httpExecutor.js:1:1)";
  return Object.assign(new Error(`Cannot parse releases feed: ${inner},\nXML:\n<feed><entry><content>${feedNotes}</content></entry></feed>`), { code: "ERR_UPDATER_INVALID_RELEASE_FEED" });
}

test("no release yet is said as such, whatever the feed's notes say", () => {
  for (const notes of ["Release candidates publish as pre-releases, with checksums", "a 404 page", "no space left", "ECONNRESET"]) {
    assert.match(plainUpdateError(feedError(notes)), /No release has been published yet/, notes);
  }
  const notFound = Object.assign(new Error("Unable to find latest version on GitHub (https://github.com/o/r/releases/latest), please ensure a production release exists: HttpError: 404"), { code: "ERR_UPDATER_LATEST_VERSION_NOT_FOUND" });
  assert.match(plainUpdateError(notFound), /No release has been published yet/);
  assert.match(plainUpdateError(Object.assign(new Error("No published versions on GitHub"), { code: "ERR_UPDATER_NO_PUBLISHED_VERSIONS" })), /No release has been published yet/);
});

test("the error's code and first line decide; what follows them does not", () => {
  const mismatch = Object.assign(new Error("sha512 checksum mismatch, expected abc, got def"), { code: "ERR_CHECKSUM_MISMATCH" });
  assert.match(plainUpdateError(mismatch), /checksum/);
  // An offline lookup is wrapped in the not-found error, and is still offline.
  const offline = Object.assign(new Error("Unable to find latest version on GitHub (https://github.com/o/r/releases/latest), please ensure a production release exists: Error: net::ERR_INTERNET_DISCONNECTED"), { code: "ERR_UPDATER_LATEST_VERSION_NOT_FOUND" });
  assert.match(plainUpdateError(offline), /could not be reached/);
  assert.equal(plainUpdateError(new Error("something odd\nsha512 checksum mismatch in a quoted note")), "The update did not work: something odd");
});

test("after an update the helper waits for the app and the installer, then starts the app once", () => {
  const script = relaunchScript("C:\\Users\\O'Neil\\AppData\\Local\\Programs\\trh-ai\\TRH AI.exe", 4242);
  assert.ok(script.includes("$exe = 'C:\\Users\\O''Neil\\AppData\\Local\\Programs\\trh-ai\\TRH AI.exe'"), "a quote in the path is doubled");
  assert.match(script, /Wait-Process -Id 4242 /);
  assert.match(script, /ProcessName -like 'TRH-AI-Setup\*'/);
  assert.match(script, /Where-Object \{ \$_\.Path -eq \$exe \}\) \{ Note 'the app is already running'; exit \}/, "not started twice");
  assert.match(script, /if \(-not \(Test-Path -LiteralPath \$exe\)\) \{ Note 'the app is no longer installed'; exit \}/, "not started once uninstalled");
  assert.ok(script.indexOf("Wait-Process") < script.indexOf("TRH-AI-Setup") && script.indexOf("TRH-AI-Setup") < script.indexOf("Start-Process"), "app gone, installer done, then start");
  assert.match(relaunchScript("x", 12.9), /Wait-Process -Id 12 /);
  assert.match(script, /^function Note\(\$text\) \{\}/, "without a log path, notes go nowhere");
  const logged = relaunchScript("x", 1, { logPath: "C:\\Users\\O'Neil\\logs\\update-restart.log" });
  assert.ok(logged.includes("Add-Content -LiteralPath 'C:\\Users\\O''Neil\\logs\\update-restart.log'"));
});

test("the helper's script goes to PowerShell whole, encoded, line breaks and all", () => {
  const script = "Note 'one'\nNote 'two'";
  assert.equal(Buffer.from(encodedCommand(script), "base64").toString("utf16le"), script);
});

test("the helper is started through cmd's start first, the headless console host second, and each carries the same PowerShell", () => {
  const powershell = helperPowerShell("QQBCAEMA");
  const [first, second, ...rest] = helperLaunches(powershell);
  assert.equal(rest.length, 0);
  // `start` with an empty title (it would take the first quoted argument for one), minimised, then PowerShell as it is.
  assert.equal(first.file, "cmd.exe");
  assert.deepEqual(first.args.slice(0, 5), ["/d", "/c", "start", "\"\"", "/min"]);
  assert.deepEqual(first.args.slice(5), powershell);
  assert.equal(second.file, "conhost.exe");
  assert.deepEqual(second.args, ["--headless", ...powershell]);
  // The encoded script is plain base64, which cmd's command line passes through untouched.
  assert.match(powershell[powershell.length - 1], /^[A-Za-z0-9+/=]+$/);
});

test("the helper's PowerShell asks nothing, loads nothing, shows nothing", () => {
  const args = helperPowerShell("QQBCAEMA");
  assert.equal(args[0], "powershell.exe");
  for (const flag of ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden"]) assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(-2), ["-EncodedCommand", "QQBCAEMA"]);
});

test("a required release the updater has found is taken by the main process itself, once per version", () => {
  const required = { version: "0.1.12", required: true };
  assert.equal(takesRequiredByItself(required, "0.1.12", null), true);
  assert.equal(takesRequiredByItself(required, "0.1.12", "0.1.11"), true, "an earlier version's note does not count");
  assert.equal(takesRequiredByItself(required, "0.1.12", "0.1.12"), false, "already restarted into it once");
  assert.equal(takesRequiredByItself({ version: "0.1.12", required: false }, "0.1.12", null), false, "an ordinary release is the window's to offer");
  assert.equal(takesRequiredByItself({ version: "0.1.12" }, "0.1.12", null), false);
  assert.equal(takesRequiredByItself(required, "0.1.13", null), false, "the page and the updater name different versions: wait");
  assert.equal(takesRequiredByItself(required, null, null), false);
  assert.equal(takesRequiredByItself(null, "0.1.12", null), false, "the API could not say");
});

test("a required update's restart can be put off while one is waiting, four times at most, half an hour each", () => {
  assert.equal(requiredPostponeMs, 30 * 60 * 1000);
  assert.equal(maxRequiredPostpones, 4);
  assert.equal(mayPostponeRequired(true, 0), true);
  assert.equal(mayPostponeRequired(true, 3), true);
  assert.equal(mayPostponeRequired(true, 4), false, "two hours in all");
  assert.equal(mayPostponeRequired(false, 0), false, "nothing waiting, nothing to put off");
});

test("a running copy looks for a release every quarter of an hour, and soon after waking", () => {
  // It was every six hours: a copy left open could miss a required release for most of a day.
  assert.ok(updateRecheckMs <= 15 * 60 * 1000, "a release reaches a running copy within the hour");
  // Not so often that it reads the release page more than a few times an hour.
  assert.ok(updateRecheckMs >= 5 * 60 * 1000);
  assert.ok(afterWakeCheckMs >= 5_000 && afterWakeCheckMs <= 60_000, "after waking, once the network is back");
});

test("the API's reading of the release page is taken again when it is older than what the updater found", () => {
  // The API keeps its reading six hours; the updater finds 0.1.16 while the reading still says 0.1.15.
  assert.equal(needsFreshReading({ version: "0.1.15" }, "0.1.16"), true);
  assert.equal(needsFreshReading(null, "0.1.16"), true, "no reading at all is read again too");
  // The same version: nothing to read again.
  assert.equal(needsFreshReading({ version: "0.1.16" }, "0.1.16"), false);
  // Nothing found: nothing to decide.
  assert.equal(needsFreshReading({ version: "0.1.15" }, null), false);
  // With the fresh reading the required release is taken; with the stale one it was not.
  const stale = { version: "0.1.15", required: true };
  const fresh = { version: "0.1.16", required: true };
  assert.equal(takesRequiredByItself(stale, "0.1.16", null), false);
  assert.equal(takesRequiredByItself(fresh, "0.1.16", null), true);
});
