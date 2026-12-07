// Rendering video frames with a real GPU, using the desktop shell's own
// Electron build rather than adding a second one.
//
// Proven on this machine (see docs/21-handoff.md): a hidden, offscreen
// BrowserWindow reports webgl2-ok and capturePage().toPNG() returns real
// frames. Two things measured the hard way and encoded here rather than left
// for the next run to rediscover:
//
//   - BrowserWindow must be created with `useContentSize: true`. Without it,
//     capturePage() returns 1920x1032 for a "1920x1080" window, because the
//     window size otherwise includes its (invisible, offscreen) chrome.
//   - There is no SVG decoder in this ffmpeg build, so frames are always PNG,
//     never SVG piped through anything.
//
// This module owns the Electron child process. It never runs generated frame
// HTML on the API server's own process — this app writes plain HTML strings
// (see videoScript.ts's sceneHtml) and hands them to a window that exists for
// exactly this and nothing else.

import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bigWorkDir } from "./workFolders.js";
import { politeOnCard } from "./gpuPriority.js";
import { lowerPriority } from "./politeProcess.js";

const here = path.dirname(fileURLToPath(import.meta.url));

/** One frame to render: the HTML to show and where the PNG should land. */
export type FrameJob = {
  index: number;
  html: string;
  outputPath: string;
};

export type RenderFramesOptions = {
  width: number;
  height: number;
  /** Milliseconds allowed for the whole batch, not per frame. */
  timeoutMs?: number;
};

export type RenderFramesResult =
  | { ok: true; rendered: number }
  | { ok: false; reason: string; rendered: number };

/**
 * Generous for a real batch: dozens of navigations plus a GPU that is also
 * sharing the machine with a loaded language model. TRHAI_RENDER_TIMEOUT_MS
 * overrides for a longer script.
 */
const defaultTimeoutMs = Number(process.env.TRHAI_RENDER_TIMEOUT_MS ?? 300_000);

/**
 * Where the desktop workspace's own Electron lives.
 *
 * Reads the same `path.txt` the `electron` npm package's own loader reads,
 * rather than trusting the `.bin/electron` shim to exist and to resolve the
 * same way on every platform. `TRHAI_DESKTOP_DIR` overrides the desktop
 * workspace's location, and `TRHAI_ELECTRON_PATH` overrides the binary
 * directly — both exist so a test can point this at a stub instead of a real
 * multi-hundred-megabyte Electron binary.
 */
export function resolveElectronBinary(): { ok: true; path: string } | { ok: false; reason: string } {
  const override = process.env.TRHAI_ELECTRON_PATH;
  if (override) {
    return existsSync(override)
      ? { ok: true, path: override }
      : { ok: false, reason: `TRHAI_ELECTRON_PATH is set to "${override}", which does not exist.` };
  }

  const desktopDir = process.env.TRHAI_DESKTOP_DIR ?? path.join(here, "..", "..", "..", "desktop");
  const electronDir = findElectronPackage(desktopDir);
  if (!electronDir) {
    return {
      ok: false,
      reason: "Electron is not installed for the desktop workspace (no node_modules/electron in apps/desktop or above it). "
        + "Run npm install, then node install.js inside that electron folder."
    };
  }
  const pathFile = path.join(electronDir, "path.txt");

  const executableName = readFileSync(pathFile, "utf8").trim();
  const executablePath = path.join(electronDir, "dist", executableName);
  if (!existsSync(executablePath)) {
    return { ok: false, reason: `Electron's own binary is missing at ${executablePath}.` };
  }

  return { ok: true, path: executablePath };
}

/**
 * The `electron` package the desktop workspace would load: its own
 * node_modules first, then each folder above it, as Node resolves a package.
 * npm hoists it to the repository root or leaves it in the workspace
 * depending on what else is installed (Electron 37 sat in the workspace,
 * 44 at the root), so a fixed path found it only some of the time.
 */
export function findElectronPackage(fromDir: string): string | null {
  let dir = path.resolve(fromDir);
  for (;;) {
    const candidate = path.join(dir, "node_modules", "electron");
    if (existsSync(path.join(candidate, "path.txt"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * The Electron main-process script this module spawns. Kept alongside it;
 * TRHAI_RENDERER_SCRIPT swaps in another, so a test can stand in for Electron
 * (with TRHAI_ELECTRON_PATH pointing at node) and still run the real spawning,
 * timeout and verification around it.
 */
const rendererScript = (): string => process.env.TRHAI_RENDERER_SCRIPT || path.join(here, "frameRendererElectron.mjs");

/**
 * The environment the renderer is started with: this process's own, except
 * that it must not be started as Node.
 *
 * The installed app runs this service as its own Electron acting as Node
 * (ELECTRON_RUN_AS_NODE=1, apps/desktop/src/main.ts), and a child that inherits
 * the flag runs the script as Node too, where there is no window to print or
 * draw in: "The requested module 'electron' does not provide an export named
 * 'BrowserWindow'". Found by trying the installed build, where until now no
 * PDF was printed and no video frame was drawn.
 *
 * Two variables tell the installed app's Electron that it was started to
 * render, and not to be the app (apps/desktop/src/renderMode.ts): the manifest,
 * and a profile folder of its own inside this job's scratch folder, so that it
 * neither shares the running app's profile nor leaves one behind. Anywhere
 * else (the checkout's Electron, a test's stand-in) they are ignored.
 */
export function rendererEnvironment(manifestPath: string, inherited: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _startedAsNode, ...rest } = inherited;
  return {
    ...rest,
    ELECTRON_DISABLE_SANDBOX: "1",
    TRHAI_RENDER_MANIFEST: manifestPath,
    TRHAI_RENDER_USER_DATA: path.join(path.dirname(manifestPath), "profile")
  };
}

/** Runs the script on a manifest and waits for it: null when it exited cleanly, otherwise what went wrong. */
function runElectron(electronPath: string, manifestPath: string, timeoutMs: number): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const child = spawn(electronPath, [rendererScript(), manifestPath], {
      shell: false,
      windowsHide: true,
      // Offscreen rendering does not need a display, but it does need the
      // GPU process; nothing here disables hardware acceleration.
      env: rendererEnvironment(manifestPath)
    });
    // Thousands of frames: the PC stays usable while they are drawn (politeProcess.ts).
    lowerPriority(child.pid);
    politeOnCard(child.pid); // Electron draws in a process of its own, on the card

    const timer = setTimeout(() => {
      child.kill();
      resolve(`Rendering took longer than ${Math.round(timeoutMs / 1000)}s and was stopped.`);
    }, timeoutMs);

    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.stdout?.on("data", () => { /* Electron/Chromium logging; not needed on success */ });

    child.on("error", (error) => {
      clearTimeout(timer);
      resolve(`Electron could not be started: ${error.message}`);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? null : `Electron exited with code ${code}. ${stderr.slice(-400)}`.trim());
    });
  });
}

/**
 * Render every job to a PNG at its `outputPath`.
 *
 * Verification is by file, not by trusting the child's self-report: after the
 * child exits — cleanly or by timeout — every expected output path is checked
 * for existing and being non-empty. A window that silently produced a black
 * frame would still write a file; that is a quality question this cannot
 * answer, but "a file exists" versus "nothing was written at all" is the
 * distinction that matters for not claiming a render that did not happen.
 */
export async function renderFrames(
  jobs: FrameJob[],
  options: RenderFramesOptions
): Promise<RenderFramesResult> {
  if (jobs.length === 0) return { ok: false, reason: "There were no frames to render.", rendered: 0 };

  const electron = resolveElectronBinary();
  if (!electron.ok) return { ok: false, reason: electron.reason, rendered: 0 };

  const workDir = mkdtempSync(path.join(tmpdir(), "trhai-render-"));
  const manifestPath = path.join(workDir, "manifest.json");
  const resultsPath = path.join(workDir, "results.json");

  writeFileSync(manifestPath, JSON.stringify({
    width: options.width,
    height: options.height,
    resultsPath,
    frames: jobs.map((job) => ({ index: job.index, html: job.html, outputPath: job.outputPath }))
  }));

  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;

  try {
    const failure = await runElectron(electron.path, manifestPath, timeoutMs);

    const rendered = jobs.filter((job) => {
      try {
        return existsSync(job.outputPath) && statSync(job.outputPath).size > 0;
      } catch {
        return false;
      }
    }).length;

    if (rendered < jobs.length) {
      const reason = failure
        ?? `only ${rendered} of ${jobs.length} frames were written`;
      return { ok: false, reason, rendered };
    }

    return { ok: true, rendered };
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* a temp manifest is not worth failing over */ }
  }
}

/** One page of HTML to print as a PDF. */
export type PdfJob = {
  index: number;
  /** A whole page; its @page rule chooses the paper and the margins. */
  html: string;
  outputPath: string;
};

/** A PDF starts with this; Chromium writes a fresh file for every print, so a file without it is not one. */
const pdfHeader = Buffer.from("%PDF-");

/**
 * Print every job to a PDF at its `outputPath`, with the same Electron that
 * draws the video frames.
 *
 * Each page is printed in a window with JavaScript off that refuses every
 * request that is not for a local file (see frameRendererElectron.mjs), and
 * lands in a scratch folder first: it is copied to `outputPath` only once it
 * is checked to be a PDF, so a failed print never leaves half a file where the
 * caller will look for the result.
 */
export async function renderPdfs(jobs: PdfJob[], options: { timeoutMs?: number } = {}): Promise<RenderFramesResult> {
  if (jobs.length === 0) return { ok: false, reason: "There were no pages to print.", rendered: 0 };

  const electron = resolveElectronBinary();
  if (!electron.ok) return { ok: false, reason: electron.reason, rendered: 0 };

  const workDir = mkdtempSync(path.join(tmpdir(), "trhai-pdf-"));
  const manifestPath = path.join(workDir, "manifest.json");
  const resultsPath = path.join(workDir, "results.json");
  const printed = jobs.map((job) => ({ job, htmlPath: path.join(workDir, `page${job.index}.html`), pdfPath: path.join(workDir, `page${job.index}.pdf`) }));

  try {
    for (const { job, htmlPath } of printed) writeFileSync(htmlPath, job.html);
    writeFileSync(manifestPath, JSON.stringify({
      resultsPath,
      pdfs: printed.map(({ job, htmlPath, pdfPath }) => ({ index: job.index, htmlPath, outputPath: pdfPath }))
    }));

    const failure = await runElectron(electron.path, manifestPath, options.timeoutMs ?? defaultTimeoutMs);

    let rendered = 0;
    for (const { job, pdfPath } of printed) {
      try {
        const bytes = readFileSync(pdfPath);
        if (bytes.length > pdfHeader.length && bytes.subarray(0, pdfHeader.length).equals(pdfHeader)) {
          copyFileSync(pdfPath, job.outputPath);
          rendered += 1;
        }
      } catch { /* not written: counted below */ }
    }

    if (rendered < jobs.length) {
      return { ok: false, reason: failure ?? `only ${rendered} of ${jobs.length} pages were printed`, rendered };
    }
    return { ok: true, rendered };
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* a temp manifest is not worth failing over */ }
  }
}

/** A unique frame filename, zero-padded so ffmpeg's %06d pattern matches it. */
export function frameFileName(index: number): string {
  return `frame${String(index).padStart(6, "0")}.png`;
}

/**
 * A workspace-independent scratch directory for one render's frames and audio. Every frame is a
 * picture on disk until it is encoded, gigabytes for a long video, so it goes on the drive with the
 * most room (workFolders.ts).
 */
export function createRenderWorkDir(): string {
  return bigWorkDir(`video-${randomUUID().slice(0, 8)}`);
}
