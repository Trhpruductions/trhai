// Which engine builds the graphics card in this PC can run.
//
// CUDA 13 carries no code for cards older than Turing (compute capability 7.5): Maxwell, Pascal
// and Volta - the GTX 900 and 10 series among them. Their newest drivers are 580 and later, which
// is what CUDA 13 was chosen by, so such a PC was given an engine on which every model failed to
// load.

import { spawnSync } from "node:child_process";

export const cuda13Capability = 7.5;

type Run = typeof spawnSync;

let cached: { value: number | null } | null = null;

/**
 * The compute capability of the oldest NVIDIA card here, or null where there is none or
 * nvidia-smi will not say. The oldest, because the engine spreads a model over every card.
 * TRHAI_COMPUTE_CAP names one instead of asking.
 */
export function computeCapability(env: NodeJS.ProcessEnv = process.env, run: Run = spawnSync): number | null {
  const named = Number(env.TRHAI_COMPUTE_CAP);
  if (Number.isFinite(named) && named > 0) return named;
  if (cached && run === spawnSync) return cached.value;
  let value: number | null = null;
  try {
    const answer = run("nvidia-smi", ["--query-gpu=compute_cap", "--format=csv,noheader"], { encoding: "utf8", timeout: 5000, windowsHide: true });
    const cards = String(answer.stdout ?? "").split(/\r?\n/).map((line) => Number(line.trim())).filter((card) => Number.isFinite(card) && card > 0);
    if (answer.status === 0 && cards.length > 0) value = Math.min(...cards);
  } catch {
    value = null;
  }
  if (run === spawnSync) cached = { value };
  return value;
}

/** Whether a card of this capability can run a CUDA 13 build. Unknown is taken to be able to. */
export const runsCuda13 = (capability: number | null | undefined): boolean =>
  capability === null || capability === undefined || capability >= cuda13Capability;
