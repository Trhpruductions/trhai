// The graphics card is shared politely too.
//
// The owner: "im not stoping discord music or webbrouser this should no evr lag me out in any shape
// or form". Below-normal processor priority (politeProcess.ts) does nothing for the graphics card,
// and a model, a picture or a video drawn on the card competes there with the browser, Discord and
// the desktop itself.
//
// Windows has a second priority, for the card: every process has a GPU scheduling priority class,
// and the graphics scheduler serves a normal one before a below-normal one. The app puts each
// program that draws on the card below normal - the model engine and every model process it starts,
// picture making, and the video frame renderer (Electron, whose drawing runs in a process of its
// own) - so the browser, Discord, a game and the desktop get the card first and the app's work
// takes what is left.
//
// Unlike processor priority this one is NOT passed on to a process's children (checked), and the
// engine starts a process of its own for each model it loads. So one small helper watches the
// program it was started for: every second it checks that program, and anything started under it,
// and puts any that is not below normal on the card there; it ends by itself when the program has
// ended. It runs below normal
// itself and does nothing else.
//
// Windows only: nothing happens elsewhere. TRHAI_GPU_PRIORITY=normal turns it off. It never fails a
// job: a program left at normal priority still works, it is only less polite.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { lowerPriority } from "./politeProcess.js";

/** Windows' GPU scheduling priority classes (D3DKMT_SCHEDULINGPRIORITYCLASS). */
export const gpuPriorityClass = { idle: 0, belowNormal: 1, normal: 2, aboveNormal: 3, high: 4, realtime: 5 } as const;

const nativeCode = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
public static class TrhaiGpu {
  [DllImport("gdi32.dll")] static extern int D3DKMTSetProcessSchedulingPriorityClass(IntPtr process, int priority);
  [DllImport("gdi32.dll")] static extern int D3DKMTGetProcessSchedulingPriorityClass(IntPtr process, out int priority);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Entry {
    public uint size; public uint usage; public uint pid; public IntPtr heap; public uint module;
    public uint threads; public uint parent; public int basePriority; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe;
  }
  const uint SetAndQuery = 0x0200 | 0x0400; // PROCESS_SET_INFORMATION | PROCESS_QUERY_INFORMATION
  static Dictionary<int, int> Parents() {
    var parents = new Dictionary<int, int>();
    IntPtr snapshot = CreateToolhelp32Snapshot(2, 0); // TH32CS_SNAPPROCESS
    if (snapshot == new IntPtr(-1)) return parents;
    try {
      var entry = new Entry(); entry.size = (uint)Marshal.SizeOf(typeof(Entry));
      for (bool more = Process32FirstW(snapshot, ref entry); more; more = Process32NextW(snapshot, ref entry)) parents[(int)entry.pid] = (int)entry.parent;
    } finally { CloseHandle(snapshot); }
    return parents;
  }
  public static int Read(int pid) {
    IntPtr process = OpenProcess(SetAndQuery, false, pid);
    if (process == IntPtr.Zero) return -1;
    try { int priority; return D3DKMTGetProcessSchedulingPriorityClass(process, out priority) == 0 ? priority : -1; }
    finally { CloseHandle(process); }
  }
  static bool Lower(int pid) {
    IntPtr process = OpenProcess(SetAndQuery, false, pid);
    if (process == IntPtr.Zero) return false;
    try { return D3DKMTSetProcessSchedulingPriorityClass(process, 1) == 0; } // BELOW_NORMAL
    finally { CloseHandle(process); }
  }
  public static int Watch(int root, int intervalMs) {
    while (true) {
      var parents = Parents();
      if (!parents.ContainsKey(root)) return 0;
      var family = new HashSet<int>(); family.Add(root);
      for (bool grew = true; grew; ) {
        grew = false;
        foreach (var pair in parents) {
          if (pair.Key != pair.Value && !family.Contains(pair.Key) && family.Contains(pair.Value)) { family.Add(pair.Key); grew = true; }
        }
      }
      // Checked every time, not once: a process caught at the very start of its life can be given
      // normal again as it finishes starting (seen under load).
      foreach (int pid in family) if (Read(pid) != 1) Lower(pid);
      Thread.Sleep(intervalMs);
    }
  }
}
`;

function script(body: string): string {
  return ["$ErrorActionPreference = 'Stop'", "Add-Type -TypeDefinition @'", nativeCode.trim(), "'@", body].join("\n");
}

/** The PowerShell that watches `pid`, as -EncodedCommand takes it (UTF-16LE, base64). */
export function watcherCommand(pid: number, intervalMs = 1000): string {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`not a process id: ${pid}`);
  const interval = Math.max(100, Math.floor(intervalMs));
  return Buffer.from(script(`exit [TrhaiGpu]::Watch(${pid}, ${interval})`), "utf16le").toString("base64");
}

export function gpuPriorityOn(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): boolean {
  return platform === "win32" && env.TRHAI_GPU_PRIORITY?.trim().toLowerCase() !== "normal";
}

const powershellArgs = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand"];

/**
 * Puts the program `pid`, and everything started under it while it runs, below normal on the
 * graphics card. Returns the helper doing it (it ends by itself after the program), or null when
 * there is nothing to do here.
 */
export function politeOnCard(
  pid: number | undefined,
  options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; intervalMs?: number } = {}
): ChildProcess | null {
  if (!pid || !gpuPriorityOn(options.env, options.platform)) return null;
  try {
    const helper = spawn("powershell.exe", [...powershellArgs, watcherCommand(pid, options.intervalMs)], {
      windowsHide: true,
      stdio: "ignore"
    });
    helper.on("error", () => undefined); // no PowerShell: the program still runs, at normal priority on the card
    lowerPriority(helper.pid);
    helper.unref();
    return helper;
  } catch {
    return null;
  }
}

/** A process's GPU scheduling priority class (see gpuPriorityClass), or null when it cannot be read. */
export function readGpuPriority(pid: number): number | null {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid <= 0) return null;
  try {
    const command = Buffer.from(script(`[TrhaiGpu]::Read(${pid})`), "utf16le").toString("base64");
    const answer = Number(execFileSync("powershell.exe", [...powershellArgs, command], { windowsHide: true, encoding: "utf8", timeout: 30_000 }).trim());
    return Number.isInteger(answer) && answer >= 0 ? answer : null;
  } catch {
    return null;
  }
}
