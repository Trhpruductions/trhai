import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { gpuPriorityClass, gpuPriorityOn, politeOnCard, readGpuPriority, watcherCommand } from "../src/services/gpuPriority.js";

// The owner: "im not stoping discord music or webbrouser this should no evr lag me out in any shape
// or form". What draws on the graphics card runs below normal there (gpuPriority.ts).

test("it is on for Windows, off elsewhere, and TRHAI_GPU_PRIORITY=normal turns it off", () => {
  assert.equal(gpuPriorityOn({}, "win32"), true);
  assert.equal(gpuPriorityOn({}, "linux"), false);
  assert.equal(gpuPriorityOn({ TRHAI_GPU_PRIORITY: " Normal " }, "win32"), false);
  assert.equal(politeOnCard(1234, { env: {}, platform: "linux" }), null);
  assert.equal(politeOnCard(1234, { env: { TRHAI_GPU_PRIORITY: "normal" }, platform: "win32" }), null);
  assert.equal(politeOnCard(undefined, { env: {}, platform: "win32" }), null);
});

test("the helper is told which program to watch, and nothing but a process id gets into its command", () => {
  const text = Buffer.from(watcherCommand(4321, 250), "base64").toString("utf16le");
  assert.match(text, /\[TrhaiGpu\]::Watch\(4321, 250\)/);
  assert.match(text, /D3DKMTSetProcessSchedulingPriorityClass\(process, 1\)/);
  assert.match(Buffer.from(watcherCommand(5, 1), "base64").toString("utf16le"), /Watch\(5, 100\)/); // never busier than every 100 ms
  for (const bad of [0, -3, 1.5, Number.NaN]) assert.throws(() => watcherCommand(bad));
});

async function until<T>(read: () => T | Promise<T>, ok: (value: T) => boolean, ms: number): Promise<T> {
  const end = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await read();
  }
  return value;
}

test(
  "a real program, and one it starts later, are put below normal on the card; the helper then ends by itself",
  { skip: process.platform !== "win32" && "Windows GPU scheduling", timeout: 180_000 },
  async (t) => {
    if (readGpuPriority(process.pid) === null) {
      t.skip("this Windows does not report GPU scheduling priority");
      return;
    }
    // A program that starts another a moment after it starts, as the engine starts a model.
    const parent = spawn(
      process.execPath,
      ["-e", "setTimeout(() => { const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true }); console.log(c.pid); }, 1500); setTimeout(() => {}, 60000);"],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }
    );
    let childPid = 0;
    parent.stdout.on("data", (data: Buffer) => { const clean = String(data).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ""); childPid = Number(clean.trim()) || childPid; });
    try {
      assert.equal(readGpuPriority(parent.pid as number), gpuPriorityClass.normal);
      const helper = politeOnCard(parent.pid, { env: {}, intervalMs: 200 });
      assert.ok(helper);
      const helperExit = once(helper, "exit");

      assert.equal(await until(() => readGpuPriority(parent.pid as number), (p) => p === gpuPriorityClass.belowNormal, 30_000), gpuPriorityClass.belowNormal);
      await until(() => childPid, (pid) => pid > 0, 30_000);
      assert.ok(childPid > 0, "the program started another");
      assert.equal(await until(() => readGpuPriority(childPid), (p) => p === gpuPriorityClass.belowNormal, 30_000), gpuPriorityClass.belowNormal);

      process.kill(childPid);
      parent.kill();
      await Promise.race([helperExit, new Promise((_, reject) => setTimeout(() => reject(new Error("the helper outlived its program")), 30_000))]);
    } finally {
      try { if (childPid) process.kill(childPid); } catch { /* gone */ }
      parent.kill();
    }
  }
);
