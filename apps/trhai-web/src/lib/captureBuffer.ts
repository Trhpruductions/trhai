/**
 * What the microphone has heard, held so a sentence can be cut out of it.
 *
 * Positions are absolute: sample 0 is the first sample ever pushed, and stays that even after the oldest audio has been
 * let go. That is what lets hands-free listening keep one microphone open for a whole conversation without the buffer
 * growing for ever, and without a remembered "this sentence began here" going stale when old audio is dropped.
 *
 * Two ways to hold audio:
 *
 *  - everything (tap to start, tap to stop): kept up to a cap, then no more is added;
 *  - rolling (hands-free): while nobody is speaking only the last moments are kept, a pre-roll, so the first syllable
 *    of a sentence - heard a moment before the detector was sure it was speech - is still there to be sent.
 *
 * Before this, hands-free kept every sample until a sentence was sent and stopped capturing at 60 seconds. A minute of
 * quiet, or one long spoken reply, and the microphone looked open but nothing more was recorded.
 */
export class CaptureBuffer {
  private chunks: Float32Array[] = [];
  private held = 0;
  /** Absolute index of the first sample still held. */
  private first = 0;

  constructor(
    /** The most that is ever held, in samples. Past it, pushes are ignored. */
    private readonly cap: number,
    /** In rolling mode, how much to keep while nothing is being cut out, in samples. */
    private readonly preRoll: number
  ) {}

  /** Absolute index one past the last sample: where the next one will land. */
  get end(): number { return this.first + this.held; }
  get length(): number { return this.held; }

  /** Add a chunk. `rolling` lets go of audio older than the pre-roll, unless a sentence is being cut out (`keepFrom`). */
  push(chunk: Float32Array, rolling: boolean, keepFrom: number | null = null): void {
    if (!rolling && this.held >= this.cap) return;
    this.chunks.push(chunk);
    this.held += chunk.length;
    if (!rolling) return;
    // Never past a sentence in progress; otherwise only the pre-roll.
    const floor = keepFrom === null ? this.end - this.preRoll : Math.min(keepFrom, this.end - this.preRoll);
    while (this.chunks.length > 1 && this.first + this.chunks[0].length <= floor) {
      const gone = this.chunks.shift() as Float32Array;
      this.first += gone.length;
      this.held -= gone.length;
    }
    // A sentence that outgrows the cap is not extended further.
    while (this.held > this.cap && this.chunks.length > 1) {
      const gone = this.chunks.shift() as Float32Array;
      this.first += gone.length;
      this.held -= gone.length;
    }
  }

  /** Everything from an absolute position to the end (the whole of what is held if it was let go). */
  from(position: number): Float32Array {
    const start = Math.max(0, position - this.first);
    const joined = new Float32Array(this.held);
    let offset = 0;
    for (const chunk of this.chunks) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    return joined.subarray(Math.min(start, joined.length));
  }

  /** Everything held. */
  all(): Float32Array { return this.from(this.first); }

  /** Let go of everything before an absolute position (what has been sent). */
  dropBefore(position: number): void {
    while (this.chunks.length > 0 && this.first + this.chunks[0].length <= position) {
      const gone = this.chunks.shift() as Float32Array;
      this.first += gone.length;
      this.held -= gone.length;
    }
    // Part of the first remaining chunk may also be before the position.
    if (this.chunks.length > 0 && this.first < position) {
      const cut = position - this.first;
      this.chunks[0] = this.chunks[0].subarray(cut);
      this.first += cut;
      this.held -= cut;
    }
  }

  /** Forget it all and start counting again from zero. */
  reset(): void {
    this.chunks = [];
    this.held = 0;
    this.first = 0;
  }
}
