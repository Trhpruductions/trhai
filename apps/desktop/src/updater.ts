// The installed app updating itself: electron-updater against this repo's
// GitHub releases (the "publish" entry in electron-builder.json). No key and no
// account - the same public release page the API's update check reads.
//
// Nothing downloads or installs without being asked: the window shows the
// update (its notes come from the API, services/updates.ts), the person
// chooses to download it, and then to restart into it. A downloaded update
// that is not installed then is installed the next time the app quits.
//
// Status goes to the window as it changes ("ascend:update-status"); the
// window asks through four handlers registered with the same trusted-window
// check every other bridge call has.

import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { app, BrowserWindow, powerMonitor } from "electron";
import updaterPackage from "electron-updater";
import {
  afterWakeCheckMs, encodedCommand, helperLaunches, helperPowerShell, mayPostponeRequired, needsFreshReading, plainUpdateError, relaunchScript,
  requiredPostponeMs, takesRequiredByItself, updateRecheckMs, updateSupport, type DesktopUpdateStatus
} from "./updateState.js";

const { autoUpdater } = updaterPackage;

const statusChannel = "ascend:update-status";
/** The API's own reading of the release page, which says whether the release is required. The packaged API is always on 4000. */
const apiUpdatesUrl = "http://127.0.0.1:4000/v1/updates";
/** How long after a required update is ready the app restarts into it by itself: the window's own countdown, when it can show one. */
const requiredRestartMs = 120_000;

let status: DesktopUpdateStatus = { state: "idle" };
/** The version last seen as available, for progress lines that need it. */
let offered: string | null = null;
/** A required version this process started downloading by itself; see takeRequiredByItself. */
let requiredPending: string | null = null;
let installing = false;
/** The restart this process will make into a required update by itself, and how often the window has put it off. */
let requiredRestart: NodeJS.Timeout | null = null;
let requiredPostponed = 0;

/** Restarts into `version` after `ms`, replacing any restart already waiting; noted first, so one that does not take is not repeated. */
function restartIntoRequired(version: string, ms: number): void {
  if (requiredRestart) clearTimeout(requiredRestart);
  requiredRestart = setTimeout(() => {
    requiredRestart = null;
    noteRequiredTried(version);
    installNow();
  }, ms);
  requiredRestart.unref();
}

function publish(next: DesktopUpdateStatus): void {
  status = next;
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(statusChannel, status);
  }
}

async function check(): Promise<void> {
  if (status.state === "unsupported" || status.state === "downloading" || status.state === "downloaded" || status.state === "checking") return;
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    publish({ state: "error", message: plainUpdateError(error) });
  }
}

async function download(): Promise<void> {
  if (status.state === "unsupported" || status.state === "downloading" || status.state === "downloaded") return;
  if (status.state !== "available") await check();
  if ((status as DesktopUpdateStatus).state !== "available") return;
  publish({ state: "downloading", version: offered ?? "", percent: 0, bytesPerSecond: 0 });
  // Not awaited: the window follows the progress through the status events.
  autoUpdater.downloadUpdate().catch((error: unknown) => publish({ state: "error", message: plainUpdateError(error) }));
}

/**
 * Started detached, so it outlives this process: an ordinary child is put in
 * a job that Windows ends when this process does. PowerShell started detached
 * has no console and exits before running a line, so it is started through
 * something that gives it one (helperLaunches says which, and why in that
 * order). Tried from outside any job, the helper outlived its launcher, waited
 * for the installer and started the app. Failing to start it only means the
 * person opens the app again themselves.
 */
function startRelaunchHelper(): void {
  const powershell = helperPowerShell(encodedCommand(relaunchScript(process.execPath, process.pid, {
    logPath: path.join(app.getPath("userData"), "logs", "update-restart.log")
  })));
  const attempts = helperLaunches(powershell);
  const attempt = (index: number): void => {
    const way = attempts[index];
    if (!way) {
      console.warn("[updater] could not arrange the restart after the update");
      return;
    }
    try {
      const helper = spawn(way.file, way.args, { detached: true, stdio: "ignore", windowsHide: true });
      // Not started at all: the next way.
      helper.on("error", () => attempt(index + 1));
      helper.unref();
    } catch (error) {
      console.warn(`[updater] could not start the restart helper with ${way.file}: ${error instanceof Error ? error.message : String(error)}`);
      attempt(index + 1);
    }
  };
  attempt(0);
}

/** Quits and runs the installer, once, with the helper that brings the new version up; see the install handler. */
function installNow(): void {
  if (installing || status.state !== "downloaded") return;
  installing = true;
  setImmediate(() => {
    startRelaunchHelper();
    autoUpdater.quitAndInstall(true, true);
  });
}

// ---- a required update, taken by this process when the window cannot (takesRequiredByItself says why)

function requiredTriedFile(): string {
  return path.join(app.getPath("userData"), "update-required-tried.json");
}

function requiredTried(): string | null {
  try {
    return (JSON.parse(readFileSync(requiredTriedFile(), "utf8")) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

function noteRequiredTried(version: string): void {
  try {
    mkdirSync(path.dirname(requiredTriedFile()), { recursive: true });
    writeFileSync(requiredTriedFile(), `${JSON.stringify({ version, at: new Date().toISOString() })}\n`, "utf8");
  } catch { /* the restart goes ahead without the note */ }
}

/** The latest release as the API read it from the release page, or null when the API could not say. */
async function latestOnThePage(fresh = false): Promise<{ version: string; required?: boolean } | null> {
  try {
    const response = await fetch(fresh ? `${apiUpdatesUrl}?refresh=1` : apiUpdatesUrl, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const body = await response.json() as { data?: { latest?: { version: string; required?: boolean } | null } };
    return body.data?.latest ?? null;
  } catch {
    return null;
  }
}

async function takeRequiredByItself(version: string): Promise<void> {
  let latest = await latestOnThePage();
  // The API's reading may be older than what the updater just found: read the page again (needsFreshReading).
  if (needsFreshReading(latest, version)) latest = await latestOnThePage(true);
  if (!takesRequiredByItself(latest, version, requiredTried())) return;
  requiredPending = version;
  console.log(`[updater] ${version} is a required update: downloading it without being asked`);
  await download();
}

type Register = (channel: string, listener: () => unknown) => void;

export function startUpdater(register: Register): void {
  const support = updateSupport({ isPackaged: app.isPackaged, platform: process.platform, env: process.env });
  if (!support.supported) status = { state: "unsupported", reason: support.reason };

  register("ascend:update-get", () => status);
  register("ascend:update-check", async () => { await check(); return status; });
  register("ascend:update-download", async () => { await download(); return status; });
  // The window's "Postpone" on a required update: the restart this process would make is moved as well,
  // so the two agree. Answers whether it was moved; with none waiting there is nothing to move.
  register("ascend:update-postpone", () => {
    if (!requiredPending || !mayPostponeRequired(requiredRestart !== null, requiredPostponed)) return { postponed: false };
    requiredPostponed += 1;
    restartIntoRequired(requiredPending, requiredPostponeMs);
    return { postponed: true };
  });
  register("ascend:update-install", () => {
    // Quits - which stops the API and the web app, as any quit does - and
    // runs the installer without its pages. The helper started first brings
    // the new version up once the installer has finished (see relaunchScript).
    installNow();
    return status;
  });

  if (!support.supported) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  // For trying an update without publishing a release: a folder holding
  // latest.yml and the installer, served over http.
  const feed = process.env.TRHAI_DESKTOP_UPDATE_URL?.trim();
  if (feed) autoUpdater.setFeedURL({ provider: "generic", url: feed });

  autoUpdater.on("checking-for-update", () => publish({ state: "checking" }));
  autoUpdater.on("update-available", (info) => {
    offered = info.version;
    publish({ state: "available", version: info.version });
    void takeRequiredByItself(info.version);
  });
  autoUpdater.on("update-not-available", (info) => publish({ state: "not-available", version: info?.version ?? null }));
  autoUpdater.on("download-progress", (progress) => publish({
    state: "downloading", version: offered ?? "", percent: Math.floor(progress.percent), bytesPerSecond: Math.round(progress.bytesPerSecond)
  }));
  autoUpdater.on("update-downloaded", (info) => {
    publish({ state: "downloaded", version: info.version });
    // A required one this process fetched by itself restarts by itself, after the same two minutes the
    // window counts down when it can; noted first, so a restart that does not take is not repeated.
    if (requiredPending === info.version && requiredTried() !== info.version) restartIntoRequired(info.version, requiredRestartMs);
  });
  autoUpdater.on("error", (error) => publish({ state: "error", message: plainUpdateError(error) }));

  // A little after start, when the window and the services are up, then every
  // quarter of an hour for a window left open, so a release reaches a running
  // copy within the hour it is published (updateRecheckMs). And again soon after
  // the PC wakes: a copy asleep through a release should not wait for the next
  // quarter to find it.
  setTimeout(() => void check(), 20_000);
  setInterval(() => void check(), updateRecheckMs);
  powerMonitor.on("resume", () => { setTimeout(() => void check(), afterWakeCheckMs); });
}
