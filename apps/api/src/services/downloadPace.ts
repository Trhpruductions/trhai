// Downloads share the internet connection.
//
// A model is gigabytes. Fetched flat out, it takes the whole connection for as long as it lasts, and
// every other device in the house - a game, a call, a stream, a phone - slows down with it. The owner:
// "make sure not to lagg my pc out or any other devices out".
//
// So a download first measures what the connection gives it (a few seconds at full speed), then
// holds itself to a share of that - 70% - and leaves the rest for everyone else. Every minute it
// measures again for a few seconds, so a connection that gets busier or quieter is followed. Nothing
// is asked of the person and there is no number to know: the share is of whatever this connection
// is. TRHAI_DOWNLOAD_PACE=full turns it off (a download as fast as it can go).

export type PaceClock = { now: () => number; sleep: (ms: number) => Promise<void> };

const realClock: PaceClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

export type PaceOptions = {
  /** The share of the measured speed a download keeps to. */
  share?: number;
  /** How long each measurement runs at full speed. */
  measureMs?: number;
  /** How long a download keeps to its share before measuring again. */
  holdMs?: number;
  clock?: PaceClock;
  env?: NodeJS.ProcessEnv;
};

export const defaultShare = 0.7;
const defaultMeasureMs = 4_000;
const defaultHoldMs = 60_000;
/** A measurement shorter or smaller than this says nothing about the connection. */
const minimumMeasuredBytes = 256 * 1024;

export function pacingOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TRHAI_DOWNLOAD_PACE?.trim().toLowerCase() !== "full";
}

/**
 * Paces one download. Call `after(bytes)` with each chunk as it arrives; it returns once the
 * download is back within its share. While measuring it returns at once.
 */
export class DownloadPace {
  private readonly share: number;
  private readonly measureMs: number;
  private readonly holdMs: number;
  private readonly clock: PaceClock;
  private readonly on: boolean;

  private phase: "measuring" | "holding" = "measuring";
  private phaseStart: number;
  private phaseBytes = 0;
  /** Bytes a second this download keeps to while holding; null until something was measured. */
  private limit: number | null = null;

  constructor(options: PaceOptions = {}) {
    this.share = options.share ?? defaultShare;
    this.measureMs = options.measureMs ?? defaultMeasureMs;
    this.holdMs = options.holdMs ?? defaultHoldMs;
    this.clock = options.clock ?? realClock;
    this.on = pacingOn(options.env);
    this.phaseStart = this.clock.now();
  }

  /** The speed it keeps to, in bytes a second; null while there is no measurement yet, or when off. */
  get bytesPerSecond(): number | null {
    return this.on ? this.limit : null;
  }

  async after(bytes: number): Promise<void> {
    if (!this.on || bytes <= 0) return;
    this.phaseBytes += bytes;
    const elapsed = this.clock.now() - this.phaseStart;

    if (this.phase === "measuring") {
      if (elapsed < this.measureMs) return;
      if (this.phaseBytes >= minimumMeasuredBytes && elapsed > 0) {
        this.limit = Math.max(1, (this.phaseBytes / (elapsed / 1000)) * this.share);
      }
      this.startPhase(this.limit === null ? "measuring" : "holding");
      return;
    }

    // Holding: as far along as the share allows, and no further.
    const limit = this.limit as number;
    const due = (this.phaseBytes / limit) * 1000;
    if (due > elapsed) await this.clock.sleep(due - elapsed);
    if (this.clock.now() - this.phaseStart >= this.holdMs) this.startPhase("measuring");
  }

  private startPhase(phase: "measuring" | "holding"): void {
    this.phase = phase;
    this.phaseStart = this.clock.now();
    this.phaseBytes = 0;
  }
}
