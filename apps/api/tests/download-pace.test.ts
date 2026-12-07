import assert from "node:assert/strict";
import test from "node:test";
import { DownloadPace, pacingOn, type PaceClock } from "../src/services/downloadPace.js";

// A clock that only moves when told to: sleeping moves it by exactly what was asked.
function fakeClock(): PaceClock & { slept: number[]; advance: (ms: number) => void; time: () => number } {
  let now = 0;
  const slept: number[] = [];
  return {
    slept,
    now: () => now,
    time: () => now,
    advance: (ms) => { now += ms; },
    sleep: async (ms) => { slept.push(ms); now += ms; }
  };
}

const MB = 1024 * 1024;

/** A connection that delivers `rate` bytes a second, in chunks of `chunk` bytes, for `seconds`. */
async function feed(pace: DownloadPace, clock: ReturnType<typeof fakeClock>, rate: number, seconds: number, chunk = 64 * 1024): Promise<number> {
  const start = clock.time();
  let sent = 0;
  while (clock.time() - start < seconds * 1000) {
    clock.advance((chunk / rate) * 1000); // the time the chunk takes to arrive at the connection's speed
    sent += chunk;
    await pace.after(chunk);
  }
  return sent;
}

test("it measures the connection at full speed first, without waiting", async () => {
  const clock = fakeClock();
  const pace = new DownloadPace({ clock, env: {} });
  await feed(pace, clock, 10 * MB, 3.9);
  assert.deepEqual(clock.slept, []);
  assert.equal(pace.bytesPerSecond, null);
});

test("then it keeps to 70% of what it measured, leaving the rest for other devices", async () => {
  const clock = fakeClock();
  const pace = new DownloadPace({ clock, env: {} });
  await feed(pace, clock, 10 * MB, 4.1); // the measurement
  const limit = pace.bytesPerSecond;
  assert.ok(limit !== null);
  assert.ok(Math.abs(limit - 7 * MB) < 0.05 * MB, `kept to ${limit}`);

  // Thirty seconds of holding: what got through is 70% of the connection, not all of it.
  const before = clock.time();
  const sent = await feed(pace, clock, 10 * MB, 30);
  const rate = sent / ((clock.time() - before) / 1000);
  assert.ok(rate < 7.2 * MB && rate > 6.8 * MB, `went at ${(rate / MB).toFixed(2)} MB/s`);
});

test("every minute it measures again, so a busier or quieter connection is followed", async () => {
  const clock = fakeClock();
  const pace = new DownloadPace({ clock, env: {} });
  await feed(pace, clock, 10 * MB, 4.1);
  assert.ok(Math.abs((pace.bytesPerSecond ?? 0) - 7 * MB) < 0.05 * MB);
  // The house starts streaming: the connection gives this download 4 MB/s now.
  await feed(pace, clock, 4 * MB, 61); // holds past the minute, then measures again
  await feed(pace, clock, 4 * MB, 4.5);
  assert.ok(Math.abs((pace.bytesPerSecond ?? 0) - 2.8 * MB) < 0.1 * MB, `now kept to ${pace.bytesPerSecond}`);
});

test("a download too small to measure is never held back", async () => {
  const clock = fakeClock();
  const pace = new DownloadPace({ clock, env: {} });
  await feed(pace, clock, 30 * 1024, 10, 1024); // 30 KB/s: under what a measurement needs
  assert.deepEqual(clock.slept, []);
  assert.equal(pace.bytesPerSecond, null);
});

test("TRHAI_DOWNLOAD_PACE=full turns it off", async () => {
  assert.equal(pacingOn({}), true);
  assert.equal(pacingOn({ TRHAI_DOWNLOAD_PACE: "full" }), false);
  assert.equal(pacingOn({ TRHAI_DOWNLOAD_PACE: " Full " }), false);
  const clock = fakeClock();
  const pace = new DownloadPace({ clock, env: { TRHAI_DOWNLOAD_PACE: "full" } });
  await feed(pace, clock, 10 * MB, 20);
  assert.deepEqual(clock.slept, []);
  assert.equal(pace.bytesPerSecond, null);
});
