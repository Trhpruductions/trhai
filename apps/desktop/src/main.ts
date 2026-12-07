import { spawn } from "node:child_process";
import { tidyLogs } from "./logRetention.js";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { constants as fsConstants, existsSync, mkdirSync, openSync, statSync, statfsSync } from "node:fs";
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, screen, session, shell } from "electron";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access, mkdir, readdir, writeFile } from "node:fs/promises";
import { getDetachedSpawnConfig, getServiceSpawnOptions } from "./launcher.js";
import { containPath, isSafeExternalUrl, isTrustedAppUrl, type TrustedApp } from "./pathGuard.js";
import { getDesktopBuildInfo } from "./buildInfo.js";
import { loadingShellHtml } from "./loadingShell.js";
import { startUpdater } from "./updater.js";
import {
  checkEnvironment,
  isWorkspaceCheck,
  listWorkspaceChecks,
  workspaceChecks
} from "./workspaceChecks.js";
import {
  configureConnectedProjectStore,
  connectProject,
  disconnectProject,
  getConnectedProject,
  listProjectFiles,
  readProjectFile
} from "./connectedProject.js";
import { PUBLIC_BRAND } from "@ascend/shared";

// Per-user, not per-working-directory. The module's own default is relative
// to process.cwd(), which for a desktop app depends entirely on how it was
// launched — so a project connected via the launcher was invisible when the
// app was started any other way. Done at import time, before anything reads
// the store.
configureConnectedProjectStore(path.join(app.getPath("userData"), "connected-project.json"));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveWorkspaceRoot(): string {
  const candidateRoots = [
    process.env.ASCEND_WORKSPACE_ROOT,
    path.resolve(__dirname, "../../.."),
    path.resolve(path.dirname(process.execPath), "../../.."),
    path.resolve(path.dirname(process.execPath), "../../../..")
  ].filter((entry): entry is string => Boolean(entry));

  for (const candidateRoot of candidateRoots) {
    if (requireFsExists(candidateRoot)) {
      return candidateRoot;
    }
  }

  return path.resolve(__dirname, "../../..");
}

function requireFsExists(candidatePath: string): boolean {
  try {
    const normalized = path.resolve(candidatePath);
    return !!normalized && existsSync(path.join(normalized, "package.json"));
  } catch {
    return false;
  }
}

const workspaceRoot = resolveWorkspaceRoot();
/**
 * The port the desktop window loads.
 *
 * 3210 is TRHAI, the actual product surface. The default used to be 5173,
 * which is the older apps/web client — so launching this shell any way other
 * than through scripts/launch-trhai.ps1 (which sets the variable explicitly)
 * opened the superseded app, or nothing at all if it was not running. That is
 * a trap rather than a fallback: the default should be the thing you meant.
 */
const webPort = Number(process.env.ASCEND_WEB_PORT ?? 3210);
const fallbackHtmlPath = path.resolve(__dirname, "../renderer/index.html");
const desktopHost = process.env.ASCEND_DESKTOP_HOST ?? "127.0.0.1";
const autoStartDisabled = process.env.ASCEND_DISABLE_AUTOSTART === "1";
const forceFallbackRenderer = process.env.ASCEND_FORCE_FALLBACK_RENDERER === "1";
const startupRetryDelayMs = Number(process.env.ASCEND_STARTUP_RETRY_DELAY_MS ?? 1500);
// The desktop app's own icon, beside the desktop app.
//
// This pointed into apps/web/public - the superseded client - which worked
// when running from source and silently failed once packaged: electron-builder
// ships dist, renderer and package.json, so the file simply was not there and
// the window fell back to Electron's default icon. apps/desktop/assets already
// held the .ico that electron-builder uses for the installer; the window now
// uses the same one, and assets/ is shipped so it exists at runtime too.
//
// Resolved from __dirname rather than the workspace root, because a packaged
// app has no workspace: dist/main.js sits beside assets/ inside the asar.
const logoPath = path.resolve(__dirname, "../assets/ascend-logo.ico");

type CpuSnapshot = {
  idle: number;
  total: number;
};

let lastCpuSnapshot: CpuSnapshot | null = null;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function readCpuSnapshot(): CpuSnapshot {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;

  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }

  return { idle, total };
}

function getCpuUsagePercent(): number {
  const current = readCpuSnapshot();
  if (!lastCpuSnapshot) {
    lastCpuSnapshot = current;
    return 0;
  }

  const idleDelta = current.idle - lastCpuSnapshot.idle;
  const totalDelta = current.total - lastCpuSnapshot.total;
  lastCpuSnapshot = current;

  if (totalDelta <= 0) {
    return 0;
  }

  return clampPercent((1 - idleDelta / totalDelta) * 100);
}

function getStorageUsagePercent(): number {
  try {
    const stats = statfsSync(workspaceRoot);
    const totalBlocks = Number(stats.blocks ?? 0);
    const availableBlocks = Number(stats.bavail ?? 0);
    if (totalBlocks <= 0) {
      return 0;
    }

    const usedRatio = 1 - availableBlocks / totalBlocks;
    return clampPercent(usedRatio * 100);
  } catch {
    return 0;
  }
}

function getNetworkSignal(): { type: string; qualityPercent: number } {
  const interfaces = os.networkInterfaces();
  const externalNames = Object.entries(interfaces)
    .filter(([, records]) => (records ?? []).some((record) => !record.internal))
    .map(([name]) => name);

  if (!externalNames.length) {
    return { type: "OFFLINE", qualityPercent: 0 };
  }

  const candidate = externalNames[0].toLowerCase();
  if (candidate.includes("wi-fi") || candidate.includes("wifi") || candidate.includes("wlan")) {
    return { type: "WIFI", qualityPercent: 76 };
  }

  if (candidate.includes("eth") || candidate.includes("ethernet")) {
    return { type: "ETHERNET", qualityPercent: 92 };
  }

  return { type: "ONLINE", qualityPercent: 70 };
}

type HostProject = {
  name: string;
  path: string;
  group: "workspace" | "app" | "package" | "generated";
};

type StorageDevice = {
  name: string;
  mountPath: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
};

const ignoredProjectFolders = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "release",
  ".next",
  ".ascend-temp",
  ".turbo"
]);

async function fileExists(candidatePath: string): Promise<boolean> {
  try {
    await access(candidatePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function collectProjectsFrom(baseDir: string, group: HostProject["group"]): Promise<HostProject[]> {
  const projects: HostProject[] = [];
  if (!(await fileExists(baseDir))) {
    return projects;
  }

  const entries = await readdir(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (ignoredProjectFolders.has(entry.name)) continue;

    const projectRoot = path.join(baseDir, entry.name);
    const packageJsonPath = path.join(projectRoot, "package.json");
    if (await fileExists(packageJsonPath)) {
      projects.push({
        name: entry.name,
        path: path.resolve(projectRoot),
        group
      });
    }
  }

  return projects;
}

async function buildProjectInventory(): Promise<HostProject[]> {
  const rootPackageExists = await fileExists(path.join(workspaceRoot, "package.json"));
  const rootItem: HostProject[] = rootPackageExists
    ? [{ name: path.basename(workspaceRoot), path: path.resolve(workspaceRoot), group: "workspace" }]
    : [];

  const [apps, packages, generated] = await Promise.all([
    collectProjectsFrom(path.join(workspaceRoot, "apps"), "app"),
    collectProjectsFrom(path.join(workspaceRoot, "packages"), "package"),
    collectProjectsFrom(path.join(workspaceRoot, "generated-projects"), "generated")
  ]);

  const all = [...rootItem, ...apps, ...packages, ...generated];
  const seen = new Set<string>();
  return all.filter((project) => {
    if (seen.has(project.path)) return false;
    seen.add(project.path);
    return true;
  });
}

function enumerateStorageDevices(): StorageDevice[] {
  const devices: StorageDevice[] = [];
  for (let code = 67; code <= 90; code += 1) {
    const letter = String.fromCharCode(code);
    const mountPath = `${letter}:\\`;
    if (!existsSync(mountPath)) continue;

    try {
      const stats = statfsSync(mountPath);
      const blockSize = Number(stats.bsize || 4096);
      const totalBytes = Math.max(0, Number(stats.blocks ?? 0) * blockSize);
      const freeBytes = Math.max(0, Number(stats.bavail ?? stats.bfree ?? 0) * blockSize);
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const usedPercent = totalBytes > 0 ? clampPercent((usedBytes / totalBytes) * 100) : 0;

      devices.push({
        name: `${letter}:`,
        mountPath,
        totalBytes,
        freeBytes,
        usedBytes,
        usedPercent
      });
    } catch {
      // Skip inaccessible volumes.
    }
  }

  return devices;
}

/**
 * Register a handler that only answers the app's own window.
 *
 * Every channel below can read the machine, start a process, or write a
 * file, and `ipcMain.handle` will answer any frame in the renderer that
 * knows the channel name — including an iframe, or anything injected into a
 * page. `isTrustedAppUrl` already governs where the window may navigate;
 * this applies the same rule to who may call in, so the two cannot disagree.
 *
 * A wrapper rather than a check inside each handler: a check you have to
 * remember to write is one that eventually gets forgotten in a new handler,
 * and the failure is silent.
 */
function handleFromAppWindow<T>(
  channel: string,
  // Matches ipcMain.handle's own payload type rather than narrowing it here.
  // Every handler below already validates its own input — that is the check
  // that matters, since the value arrives over IPC and a compile-time type
  // proves nothing about it — and tightening it in this signature would turn
  // a security change into a rewrite of five unrelated validators.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  listener: (event: Electron.IpcMainInvokeEvent, payload: any) => Promise<T> | T
) {
  ipcMain.handle(channel, async (event, payload: unknown) => {
    const senderUrl = event.senderFrame?.url ?? "";

    if (!isTrustedAppUrl(senderUrl, trustedApp())) {
      // Logged because a refusal here means something is calling this bridge
      // that should not exist, and that is worth seeing rather than only
      // returning quietly to whatever asked.
      console.warn(`[desktop] refused ${channel} from untrusted sender: ${senderUrl || "unknown"}`);
      return { ok: false, error: "Refused: this request did not come from the app window." };
    }

    return listener(event, payload);
  });
}

handleFromAppWindow("ascend:get-build-info", async () => {
  try {
    return {
      ok: true,
      ...getDesktopBuildInfo({
        version: app.getVersion(),
        packaged: app.isPackaged,
        appPath: app.getAppPath(),
        workspaceRoot
      })
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to read build info." };
  }
});

// A picture of every screen, for a question about what is on them. The page
// asks for one only when the user asks about their screen or presses SCREEN;
// the pictures go back to it in memory, and from there to the local API and
// the local vision model. Nothing is written to disk.
//
// This window is left out of the picture. The question is about what the user
// is looking at, and with the app in front the picture would otherwise be
// mostly the app. setContentProtection is Windows' exclude-from-capture: the
// window stays on screen and is simply absent from the image (and, for these
// few hundred milliseconds, from any other capture - a stream's included).
handleFromAppWindow("ascend:capture-screens", async (event) => {
  const own = BrowserWindow.fromWebContents(event.sender);
  try {
    const displays = screen.getAllDisplays();
    const primaryId = String(screen.getPrimaryDisplay().id);
    // Physical pixels, up to the 2560 past which the vision model shrinks an
    // image anyway. Each picture is fitted inside this box, its shape kept.
    const largest = Math.max(...displays.map((display) =>
      Math.round(Math.max(display.size.width, display.size.height) * display.scaleFactor)));
    const side = Math.min(Number.isFinite(largest) && largest > 0 ? largest : 1920, 2560);
    own?.setContentProtection(true);
    // Long enough for the compositor to draw a frame without the window.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: side, height: side } });
    const ordered = [...sources]
      .filter((source) => !source.thumbnail.isEmpty())
      .sort((a, b) => Number(b.display_id === primaryId) - Number(a.display_id === primaryId))
      .slice(0, 4);
    const screens = ordered.map((source, index) => ({
      name: ordered.length === 1 ? "screen.jpg" : `screen ${index + 1}${source.display_id === primaryId ? " (main)" : ""}.jpg`,
      data: source.thumbnail.toJPEG(90).toString("base64")
    }));
    return screens.length > 0 ? { ok: true, screens } : { ok: false, error: "no screen gave a picture" };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "the capture failed" };
  } finally {
    if (own && !own.isDestroyed()) own.setContentProtection(false);
  }
});

handleFromAppWindow("ascend:get-system-telemetry", async () => {
  try {
    const cpuPercent = getCpuUsagePercent();
    const totalMemory = os.totalmem();
    const freeMemory = os.freemem();
    const usedMemoryPercent = totalMemory > 0 ? clampPercent(((totalMemory - freeMemory) / totalMemory) * 100) : 0;
    const storagePercent = getStorageUsagePercent();
    const network = getNetworkSignal();

    return {
      ok: true,
      source: "host",
      timestamp: Date.now(),
      cpuPercent,
      memoryPercent: usedMemoryPercent,
      storagePercent,
      networkPercent: network.qualityPercent,
      networkType: network.type
    };
  } catch (error) {
    return {
      ok: false,
      source: "host",
      timestamp: Date.now(),
      error: error instanceof Error ? error.message : "Failed to read host telemetry."
    };
  }
});

handleFromAppWindow("ascend:list-project-inventory", async () => {
  try {
    const projects = await buildProjectInventory();
    return { ok: true, projects };
  } catch (error) {
    return {
      ok: false,
      projects: [],
      error: error instanceof Error ? error.message : "Failed to collect project inventory."
    };
  }
});

handleFromAppWindow("ascend:list-storage-devices", async () => {
  try {
    const devices = enumerateStorageDevices();
    return { ok: true, devices };
  } catch (error) {
    return {
      ok: false,
      devices: [],
      error: error instanceof Error ? error.message : "Failed to collect storage devices."
    };
  }
});

handleFromAppWindow("ascend:connect-project", async (event) => {
  // The folder comes from the operating system's own picker, never from the
  // renderer. This is the security property the whole module rests on: a
  // page can cause this dialog to open, and cannot decide what it returns or
  // pre-fill it. There is deliberately no variant of this that takes a path.
  const parent = BrowserWindow.fromWebContents(event.sender);
  const result = parent
    ? await dialog.showOpenDialog(parent, {
      title: "Connect a project",
      properties: ["openDirectory"],
      buttonLabel: "Connect"
    })
    : await dialog.showOpenDialog({
      title: "Connect a project",
      properties: ["openDirectory"],
      buttonLabel: "Connect"
    });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true, error: "No folder was chosen." };
  }

  return connectProject(result.filePaths[0]);
});

handleFromAppWindow("ascend:disconnect-project", async () => {
  return { ok: true, disconnected: disconnectProject() };
});

handleFromAppWindow("ascend:get-connected-project", async () => {
  return { ok: true, project: getConnectedProject() };
});

handleFromAppWindow("ascend:list-project-files", async (_event, payload) => {
  const subdirectory = typeof payload?.subdirectory === "string" ? payload.subdirectory : ".";
  const entries = listProjectFiles(subdirectory);

  return entries
    ? { ok: true, entries }
    : { ok: false, error: "That folder is not readable inside the connected project." };
});

handleFromAppWindow("ascend:read-project-file", async (_event, payload) => {
  const target = typeof payload?.path === "string" ? payload.path : "";
  if (!target) return { ok: false, error: "No file was named." };

  return readProjectFile(target);
});

handleFromAppWindow("ascend:open-path", async (_event, targetPath) => {
  try {
    const candidate = typeof targetPath === "string" ? targetPath : "";
    if (!candidate) {
      return { ok: false, error: "Missing target path." };
    }

    // `shell.openPath` asks the operating system to *act on* this path, and
    // for an .exe or a .bat that means running it. This handler used to
    // path.resolve() whatever the renderer sent and hand it straight over,
    // with no containment at all — an arbitrary-execution path independent
    // of the command channel, and the one hole left open when that channel
    // was locked down to named checks.
    //
    // Contained the same way every other path in this file is.
    const contained = containPath(workspaceRoot, candidate);
    if (!contained.ok) {
      return { ok: false, error: "That path is outside the workspace." };
    }

    const normalized = contained.path;
    if (!existsSync(normalized)) {
      return { ok: false, error: "Target path does not exist." };
    }

    // Directories only. Every real caller opens a project folder, and
    // refusing files is what stops this from being a way to launch a binary
    // that happens to sit inside the workspace.
    if (!statSync(normalized).isDirectory()) {
      return { ok: false, error: "Only folders can be opened from here." };
    }

    const openError = await shell.openPath(normalized);
    if (openError) {
      return { ok: false, error: openError };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to open path."
    };
  }
});

handleFromAppWindow("ascend:create-scaffold", async (_event, payload) => {
  try {
    const request = payload?.request as string | undefined;
    const spec = payload?.spec as { path?: string; fileName?: string; content?: string } | undefined;

    if (!request || !spec?.path || !spec?.fileName || typeof spec.content !== "string") {
      return { ok: false, created: false, error: "Invalid scaffold payload." };
    }

    // Confined the same way run-command confines its working directory. Without
    // this a spec path of ".." or an absolute path wrote outside the workspace.
    const contained = containPath(workspaceRoot, spec.path, spec.fileName);
    if (!contained.ok) {
      return { ok: false, created: false, error: contained.reason };
    }

    const targetPath = contained.path;
    const targetDir = path.dirname(targetPath);

    await mkdir(targetDir, { recursive: true });
    await writeFile(targetPath, spec.content, "utf8");

    return {
      ok: true,
      created: true,
      path: path.relative(workspaceRoot, targetPath).split(path.sep).join("/"),
      message: `Created scaffold for ${request}`
    };
  } catch (error) {
    return {
      ok: false,
      created: false,
      error: error instanceof Error ? error.message : "Failed to create scaffold."
    };
  }
});

handleFromAppWindow("ascend:list-workspace-checks", async () => {
  return { ok: true, checks: listWorkspaceChecks() };
});

handleFromAppWindow("ascend:run-check", async (event, payload) => {
  const requestedCheck: unknown = payload?.check;
  const requestedCwd = typeof payload?.cwd === "string" ? payload.cwd.trim() : "";
  const runId = randomUUID();

  // The gate. An unrecognised name never reaches spawn, and the refusal names
  // what is actually runnable rather than only that this was not.
  if (!isWorkspaceCheck(requestedCheck)) {
    const known = listWorkspaceChecks().map((entry) => entry.name).join(", ");
    return {
      ok: false,
      runId,
      exitCode: -1,
      error: `Unknown check. Available checks: ${known}.`
    };
  }

  const selected = workspaceChecks[requestedCheck];

  const containedCwd = requestedCwd ? containPath(workspaceRoot, requestedCwd) : { ok: true as const, path: workspaceRoot };
  if (!containedCwd.ok) {
    return { ok: false, runId, exitCode: -1, error: "Check cwd must be inside workspace." };
  }
  const candidateCwd = containedCwd.path;

  if (!existsSync(candidateCwd)) {
    return { ok: false, runId, exitCode: -1, error: "Check cwd does not exist." };
  }

  const emitEvent = (kind: "start" | "stdout" | "stderr" | "exit", line: string, level: "info" | "ok" | "warn" | "error" = "info") => {
    event.sender.send("ascend:runtime-event", {
      runId,
      kind,
      line,
      level,
      timestamp: Date.now()
    });
  };

  return await new Promise<{ ok: boolean; runId: string; exitCode: number; error?: string }>((resolve) => {
    emitEvent("start", `[run:${runId}] ${selected.label}`, "info");

    // `shell: true` is required, not preferred: Node refuses to spawn the
    // npm .cmd shim without it (EINVAL, its CVE-2024-27980 fix), so three of
    // the four checks simply could not run otherwise. See workspaceChecks.ts.
    //
    // What makes that safe here is that `selected` came out of the frozen
    // registry via isWorkspaceCheck. Every element of the command line below
    // is a literal in that file. The caller chose which check runs; it
    // contributed no part of what runs.
    const child = spawn(selected.command, [...selected.args], {
      cwd: candidateCwd,
      windowsHide: true,
      shell: true,
      env: checkEnvironment()
    });

    let stdoutBuffer = "";
    let stderrBuffer = "";

    const flushLines = (buffer: string, kind: "stdout" | "stderr", level: "info" | "warn") => {
      const parts = buffer.split(/\r?\n/);
      const trailing = parts.pop() ?? "";
      for (const line of parts) {
        const trimmed = line.trimEnd();
        if (!trimmed) continue;
        emitEvent(kind, trimmed, level);
      }
      return trailing;
    };

    child.stdout.on("data", (chunk: Buffer | string) => {
      stdoutBuffer += chunk.toString();
      stdoutBuffer = flushLines(stdoutBuffer, "stdout", "info");
    });

    child.stderr.on("data", (chunk: Buffer | string) => {
      stderrBuffer += chunk.toString();
      stderrBuffer = flushLines(stderrBuffer, "stderr", "warn");
    });

    child.on("error", (spawnError) => {
      const message = spawnError instanceof Error ? spawnError.message : "Failed to start command.";
      emitEvent("stderr", message, "error");
      emitEvent("exit", `[run:${runId}] failed`, "error");
      resolve({ ok: false, runId, exitCode: -1, error: message });
    });

    child.on("close", (code) => {
      const safeCode = typeof code === "number" ? code : -1;

      const trailingStdout = stdoutBuffer.trim();
      if (trailingStdout) {
        emitEvent("stdout", trailingStdout, "info");
      }

      const trailingStderr = stderrBuffer.trim();
      if (trailingStderr) {
        emitEvent("stderr", trailingStderr, "warn");
      }

      const ok = safeCode === 0;
      emitEvent("exit", `[run:${runId}] exit ${safeCode}`, ok ? "ok" : "error");
      resolve({ ok, runId, exitCode: safeCode, ...(ok ? {} : { error: `${selected.label} exited with code ${safeCode}` }) });
    });
  });
});

const singleInstanceLock = app.requestSingleInstanceLock();

if (!singleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let webRetryTimer: NodeJS.Timeout | null = null;
let webRetryInFlight = false;
let navigationAttemptCount = 0;
let desktopStartUrl = process.env.DESKTOP_START_URL ?? "";

async function pathExists(candidatePath: string): Promise<boolean> {
  try {
    await access(candidatePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Services this shell started, so it can stop them again on the way out. */
const startedServices: Array<{ label: string; pid: number }> = [];

function spawnDetachedCommand(label: string, command: string, args: string[], env?: NodeJS.ProcessEnv) {
  const spawnConfig = getDetachedSpawnConfig(command, args);

  // See getServiceSpawnOptions: on Windows this must not detach, or each
  // service opens its own console window on the way up.
  const options = getServiceSpawnOptions();

  const child = spawn(spawnConfig.command, spawnConfig.args, {
    cwd: workspaceRoot,
    ...options,
    env: env ? { ...process.env, ...env } : process.env
  });

  if (options.detached) child.unref();
  if (child.pid !== undefined) startedServices.push({ label, pid: child.pid });

  return label;
}

/**
 * Stop what this shell started.
 *
 * Only its own children, by pid, and only the ones it actually spawned — a
 * service that was already running when the app opened was never added to the
 * list, so closing the app does not take down something the user started.
 *
 * Without this, a session left a trail of orphaned node processes: closing the
 * window stopped the window, and the API kept running with its port held.
 */
function stopStartedServices(): void {
  while (startedServices.length > 0) {
    const service = startedServices.pop();
    if (!service) continue;

    try {
      if (process.platform === "win32") {
        // The child is a cmd.exe shim; killing it leaves npm and node behind,
        // so the whole tree goes. Hidden, or this would flash a console of its
        // own on the way out.
        spawn("taskkill", ["/pid", String(service.pid), "/t", "/f"], {
          stdio: "ignore",
          windowsHide: true
        });
      } else {
        process.kill(-service.pid, "SIGTERM");
      }
    } catch {
      // Already gone, or not ours any more. Quitting must not be blocked by it.
    }
  }
}

function clearWebRetryTimer() {
  if (!webRetryTimer) return;
  clearInterval(webRetryTimer);
  webRetryTimer = null;
}

async function waitForPort(port: number, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  const hosts = ["127.0.0.1", "localhost"];

  while (Date.now() - start < timeoutMs) {
    const statuses = await Promise.all(
      hosts.map(
        (host) =>
          new Promise<boolean>((resolve) => {
            const socket = net.connect({ host, port }, () => {
              socket.destroy();
              resolve(true);
            });

            socket.setTimeout(400);
            socket.on("timeout", () => {
              socket.destroy();
              resolve(false);
            });
            socket.on("error", () => resolve(false));
          })
      )
    );

    if (statuses.some(Boolean)) {
      return true;
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 600));
  }

  return false;
}

function isNavigationAbort(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const maybeCode = "code" in error ? (error as { code?: unknown }).code : undefined;
  const maybeErrno = "errno" in error ? (error as { errno?: unknown }).errno : undefined;

  return maybeCode === "ERR_ABORTED" || maybeErrno === -3;
}

async function waitForApiHealth(timeoutMs: number): Promise<boolean> {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch("http://127.0.0.1:4000/health", {
        method: "GET",
        cache: "no-store"
      });

      if (response.ok) {
        return true;
      }
    } catch {
      // Keep probing until timeout.
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 700));
  }

  return false;
}

/**
 * The services from the install's own resources.
 *
 * An installed copy has no source tree, no npm and no Node of its own, so
 * the API is one bundled file and the web app is its standalone build, and
 * both are run by this Electron acting as Node (ELECTRON_RUN_AS_NODE).
 * Everything the app keeps - its data, its .env - lives under userData,
 * never beside the program files. The children inherit the environment, so
 * an app AETHQORIN builds and runs is started by the same Electron-as-Node.
 */
async function ensurePackagedServices() {
  const resources = process.resourcesPath;
  const userData = app.getPath("userData");
  const apiEntry = path.join(resources, "api", "server.mjs");
  const webEntry = path.join(resources, "web", "apps", "trhai-web", "scripts", "serve.mjs");
  const env: NodeJS.ProcessEnv = {
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: "4000",
    TRHAI_DATA_DIR: path.join(userData, "data"),
    TRHAI_ENV_FILE: path.join(userData, ".env"),
    TRHAI_ELECTRON_PATH: process.execPath,
    TRHAI_VERSION: app.getVersion()
  };
  await mkdir(env.TRHAI_DATA_DIR as string, { recursive: true });

  const apiPortReady = await waitForPort(4000, 1200);
  const apiReady = apiPortReady ? await waitForApiHealth(2500) : false;
  if (!apiReady) spawnNodeService("AETHQORIN API", apiEntry, [], env, path.dirname(apiEntry));

  if (!(await waitForPort(webPort, 1200))) {
    spawnNodeService("AETHQORIN web", webEntry, ["-H", desktopHost, "-p", String(webPort)], env, path.dirname(webEntry));
  }

  if (!(await waitForApiHealth(45000))) console.error("[desktop] API health endpoint did not become ready within timeout");
  if (!(await waitForPort(webPort, 45000))) console.error("[desktop] Web client port did not become ready within timeout");
}

/**
 * One service, run by this Electron as Node. No cmd.exe shim, so its pid is
 * the process itself. What it prints goes to `logs\<label>.log` under
 * userData, appended, so a service that fails to start on someone's PC leaves
 * a reason behind.
 */
function spawnNodeService(label: string, script: string, args: string[], env: NodeJS.ProcessEnv, cwd: string) {
  // Before the service opens its log: one that has grown too large is moved aside, and a month-old one is deleted.
  tidyLogs(path.join(app.getPath("userData"), "logs"));
  const child = spawn(process.execPath, [script, ...args], {
    cwd,
    stdio: ["ignore", serviceLog(label), serviceLog(label)],
    windowsHide: true,
    env: { ...process.env, ...env }
  });
  if (child.pid !== undefined) startedServices.push({ label, pid: child.pid });
}

/** A file descriptor for the service's log, or "ignore" when the log cannot be opened. */
function serviceLog(label: string): number | "ignore" {
  try {
    const dir = path.join(app.getPath("userData"), "logs");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.log`);
    return openSync(file, "a");
  } catch {
    return "ignore";
  }
}

async function ensureSelfHostedServices() {
  if (autoStartDisabled) return;
  if (app.isPackaged) {
    await ensurePackagedServices();
    return;
  }
  if (!(await pathExists(path.resolve(workspaceRoot, "package.json")))) return;

  const apiPortReady = await waitForPort(4000, 1200);
  const webPortReady = await waitForPort(webPort, 1200);
  const apiReady = apiPortReady ? await waitForApiHealth(2500) : false;

  // No model server is started here. The API starts the model engine itself
  // (llama.cpp - see apps/api/src/services/modelEngine.ts) and stops it when
  // it stops, so opening this app is still the only thing the user has to do,
  // and there is no second application for them to install or keep running.
  if (!apiReady) {
    spawnDetachedCommand("Ascend API", "npm.cmd", ["run", "dev:api"]);
  }

  if (!webPortReady) {
    // The built app when there is one, the dev server only when there is not.
    //
    // This always started `next dev`, which meant the shipped experience was a
    // development server: it compiles each page on first request, needs the
    // whole source tree present, and takes seconds to answer the first load.
    // Fine while building the thing, wrong as the way it runs for someone
    // using it.
    //
    // Decided from whether a production build exists rather than from
    // NODE_ENV, because that is the thing that actually determines whether
    // `next start` can work. Build-TRHAI.bat produces it; without it this
    // falls back to the dev server rather than refusing to start, so a source
    // checkout still runs.
    const builtWeb = path.resolve(workspaceRoot, "apps", "trhai-web", ".next");
    const useBuiltWeb = await pathExists(path.join(builtWeb, "BUILD_ID"));

    spawnDetachedCommand(
      "Ascend Web",
      "npm.cmd",
      useBuiltWeb
        ? ["run", "start", "--workspace", "trhai-web", "--", "-H", desktopHost, "-p", String(webPort)]
        : ["run", "dev:web"]
    );
  }

  // First launch can require extra time while tsx/vite warm up.
  const apiHealthy = apiReady ? true : await waitForApiHealth(45000);
  const webReady = await waitForPort(webPort, 45000);

  if (!apiHealthy) {
    console.error("[desktop] API health endpoint did not become ready within timeout");
  }

  if (!webReady) {
    console.error("[desktop] Web client port did not become ready within timeout");
    await access(fallbackHtmlPath, fsConstants.F_OK);
  }
}

/** Where the loading screen is written. An installed copy cannot write beside its program files; its userData can. */
function inlineShellPath(): string {
  return app.isPackaged
    ? path.join(app.getPath("userData"), "temp", "desktop-shell.html")
    : path.resolve(workspaceRoot, ".ascend-temp", "desktop-shell.html");
}

/**
 * The app, as the window and the bridge recognise it: the web app's own port
 * on this PC, and the loading screen this shell writes. Read when asked, since
 * DESKTOP_START_URL can move the port.
 */
function trustedApp(): TrustedApp {
  let port = String(webPort);
  try {
    const start = new URL(desktopStartUrl || `http://${desktopHost}:${webPort}`);
    port = start.port || "80";
  } catch { /* keep the web port */ }
  return { port, files: [inlineShellPath()] };
}

/** What the app's own pages may use: the microphone (voice), notifications (reminders), copying, full screen. */
const grantedPermissions = new Set(["media", "notifications", "clipboard-sanitized-write", "fullscreen"]);

/**
 * Electron grants a page every permission it asks for unless told otherwise:
 * camera, location, USB, HID, serial, MIDI. Only the app's own pages get
 * anything, only what they use, and "media" only for sound - voice input.
 */
function guardPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const asker = details.requestingUrl || contents.getURL();
    const mediaTypes = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
    const audioOnly = permission !== "media" || (mediaTypes.length > 0 && mediaTypes.every((type) => type === "audio"));
    const granted = grantedPermissions.has(permission) && audioOnly && isTrustedAppUrl(asker, trustedApp());
    if (!granted) console.warn(`[desktop] refused permission ${permission} for ${asker || "unknown"}`);
    callback(granted);
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
    grantedPermissions.has(permission) && isTrustedAppUrl(requestingOrigin, trustedApp()));
  // No page gets an embedded <webview>: it can carry its own preload and settings.
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => {
      event.preventDefault();
      console.warn("[desktop] refused to attach a webview");
    });
  });
}

async function renderInlineShell(reason: string, details?: string) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const fallbackPath = inlineShellPath();
  // The AETHQORIN loading screen - see loadingShell.ts. This was a grey box
  // headed "Vexora AI", the first thing anyone saw on opening the app.
  const html = loadingShellHtml(reason, details);

  try {
    await mkdir(path.dirname(fallbackPath), { recursive: true });
    await writeFile(fallbackPath, html, "utf8");
    await mainWindow.loadFile(fallbackPath);
  } catch (error) {
    console.error(`[desktop] Inline shell render issue (${reason})`, error);
  }
}

async function tryLoadDesktopStartUrl(): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed()) return false;

  // No check on apps/web/dist here any more.
  //
  // It used to load `http://host:webPort` if that file existed and otherwise
  // fall through to desktopStartUrl — which resolves to the same URL. Both
  // branches did the same thing, and the only effect of the check was to gate
  // the real product surface on a build artifact belonging to an app it
  // replaced.
  try {
    await mainWindow.loadURL(desktopStartUrl);
    return true;
  } catch (error) {
    if (isNavigationAbort(error)) {
      return false;
    }

    console.error("[desktop] Failed to load start URL", error);
    return false;
  }
}

function scheduleWebRetry() {
  if (webRetryTimer) return;

  webRetryTimer = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed() || webRetryInFlight) return;

    webRetryInFlight = true;
    try {
      const ready = await waitForPort(webPort, 1000);
      if (!ready || !mainWindow || mainWindow.isDestroyed()) {
        return;
      }

      navigationAttemptCount += 1;
      if (navigationAttemptCount > 15) {
        clearWebRetryTimer();
        await renderInlineShell("The interface has not started.", `Try opening ${desktopStartUrl} in a browser, or close AETHQORIN and open it again.`);
        return;
      }

      clearWebRetryTimer();
      const loaded = await tryLoadDesktopStartUrl();
      if (!loaded) {
        await renderInlineShell("The interface could not be opened automatically.", `You can open ${desktopStartUrl} directly.`);
      }
    } catch (error) {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (isNavigationAbort(error)) {
        return;
      }

      console.error("[desktop] Failed to load start URL; retrying", error);
    } finally {
      webRetryInFlight = false;
    }
  }, startupRetryDelayMs);
}

async function loadDesktopContent() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  navigationAttemptCount = 0;

  if (forceFallbackRenderer) {
    await renderInlineShell("The desktop shell is running in fallback mode.", "The local web app will be attempted automatically next.");
    return;
  }

  const resolvedStartUrl = process.env.DESKTOP_START_URL ?? `http://${desktopHost}:${webPort}`;
  desktopStartUrl = resolvedStartUrl;

  // One path, not two.
  //
  // This was an if/else on whether apps/web/dist/index.html existed, and the
  // two arms were identical apart from one word in a log line. Twenty lines
  // of branching that chose between doing the same thing and doing the same
  // thing, keyed on a superseded app's build output.
  try {
    const portReady = await waitForPort(webPort, 4000);
    if (portReady) {
      const loaded = await tryLoadDesktopStartUrl();
      console.log(`[desktop] Desktop shell targeting ${desktopStartUrl}; port ready=${portReady}; loaded=${loaded}`);
      // The app's page is showing: there is nothing to try again. The retry below used to be
      // started here as well, and its first tick loaded the page a second time about a second
      // and a half after the first - whatever the page was doing was thrown away. It only
      // happened on a quick start (the web server up within the four seconds above), so it
      // went unseen until scripts/verify/packaged-smoke.mjs had a request cut off by it.
      if (loaded) return;
      await renderInlineShell("The interface did not open on its own.", `Open ${desktopStartUrl} if it does not appear in a moment.`);
    } else {
      await renderInlineShell("Starting AETHQORIN", `Waiting for the interface at ${desktopStartUrl}. The first launch after an update can take up to a minute.`);
    }
  } catch (error) {
    if (isNavigationAbort(error)) {
      return;
    }

    console.error("[desktop] Initial inline shell render failed", error);
  }

  scheduleWebRetry();
}

function attachWindowLifecycle() {
  if (!mainWindow) return;

  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.webContents.getURL() === desktopStartUrl) {
      clearWebRetryTimer();
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    // The command centre is a fixed instrument layout, not a reflowing page,
    // and these are the measured floor rather than round numbers. Below
    // 1201px the three columns collapse into one stacked list, and below
    // ~770px the left rail runs out of room for the console plus the two
    // instrument panels plus the nav. The old 980x680 minimum let the window
    // reach both of those states, so "one screen" quietly became a scrolling
    // one. Verified at 1240x770: nothing overflows and nothing is clipped.
    minWidth: 1240,
    minHeight: 770,
    title: PUBLIC_BRAND.name,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: "#07111f",
    icon: logoPath,
    webPreferences: {
      // CommonJS, so it runs in a sandboxed renderer: an ES-module preload
      // needs sandbox off, which is why it was off.
      preload: path.resolve(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // openExternal hands the string to the OS, which will start far more than a
    // web page — file:, javascript:, or any protocol another installed app has
    // registered. Only web-ish schemes leave the window.
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      console.warn(`[desktop] Refused to open external URL: ${url}`);
    }
    return { action: "deny" };
  });

  // The window carries a preload bridge that can run shell commands, so it must
  // never end up somewhere untrusted. Nothing navigated it away before, but
  // nothing stopped a redirect or an injected location change either.
  mainWindow.webContents.on("will-navigate", (navigationEvent, url) => {
    if (isTrustedAppUrl(url, trustedApp())) return;
    navigationEvent.preventDefault();
    console.warn(`[desktop] Blocked navigation to ${url}`);
  });

  mainWindow.webContents.on("will-redirect", (navigationEvent, url) => {
    if (isTrustedAppUrl(url, trustedApp())) return;
    navigationEvent.preventDefault();
    console.warn(`[desktop] Blocked redirect to ${url}`);
  });

  mainWindow.webContents.on("did-fail-load", (_event, _errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || !mainWindow) return;
    if (!validatedURL.startsWith("http://127.0.0.1:") && !validatedURL.startsWith("http://localhost:")) return;

    console.error(`[desktop] Web client load failed: ${validatedURL} (${errorDescription})`);
    void renderInlineShell("The interface could not be loaded.", `This window keeps trying on its own; you can also open ${desktopStartUrl}.`);
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    clearWebRetryTimer();
  });

  attachWindowLifecycle();
  void loadDesktopContent();
}

app.whenReady().then(() => {
  guardPermissions();
  createWindow();
  void ensureSelfHostedServices();
  // The installed app's own updates, behind the same trusted-window check as
  // every other bridge call (see updater.ts).
  startUpdater((channel, listener) => handleFromAppWindow(channel, listener));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
});

app.on("window-all-closed", () => {
  clearWebRetryTimer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  clearWebRetryTimer();
  // Closing the app closes what the app started. Otherwise a session left
  // orphaned node processes holding port 4000, and the next launch found the
  // port busy with a server it could no longer talk to.
  stopStartedServices();
});
