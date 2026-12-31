// How much memory Windows can still hand out.
//
// Free RAM is not the limit that brings programs down: Windows also counts what has been promised
// to them (the commit charge), and when that runs out, whatever asks next fails - a browser, a
// recorder, a chat program - not only the one that used it all. A build of a copy of CATFIGHT
// took the spare from 7 GB to half a GB with 11 GB of RAM still showing free (2026-12-31). So the
// smaller of the two is what counts.

import { execFile, spawn } from "node:child_process";
import os from "node:os";

const query = "(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory";
const quiet = ["-NoProfile", "-NonInteractive", "-Command"];
const smaller = (kilobytes: string): number => {
  const commit = Number(kilobytes.trim()) * 1024;
  return Number.isFinite(commit) && commit > 0 ? Math.min(commit, os.freemem()) : os.freemem();
};

export function spareMemory(): Promise<number> {
  if (process.platform !== "win32") return Promise.resolve(os.freemem());
  return new Promise((resolve) => {
    execFile("powershell.exe", [...quiet, query], { windowsHide: true, timeout: 20_000 },
      (error, stdout) => resolve(error ? os.freemem() : smaller(stdout)));
  });
}

/**
 * Looks every second while something heavy runs, and calls `onShort` once if the spare falls
 * below `floorBytes`. One small program does the looking for the whole run, and ends by itself if
 * this one goes away. Returns the function that stops it.
 */
export function watchMemory(floorBytes: number, onShort: (spareBytes: number) => void, forMs: number): () => void {
  let told = false;
  const look = (spare: number) => {
    if (told || spare >= floorBytes) return;
    told = true;
    onShort(spare);
  };
  if (process.platform !== "win32") {
    const timer = setInterval(() => look(os.freemem()), 1000);
    return () => clearInterval(timer);
  }
  const rounds = Math.ceil(forMs / 1000) + 30;
  const script = `for ($i = 0; $i -lt ${rounds}; $i++) { if (-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)) { break }; `
    + `[Console]::Out.WriteLine(${query}); Start-Sleep -Seconds 1 }`;
  const child = spawn("powershell.exe", [...quiet, script], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  let pending = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    pending += chunk.toString("utf8");
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) look(smaller(line));
  });
  // Without it the run still has its time limit, and the check made before it started.
  child.on("error", () => {});
  return () => { child.kill(); };
}
