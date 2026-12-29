"use client";

import { useMemo } from "react";
import { useSystem } from "./system";
import { useVoice } from "./assistant";
import { moduleRows } from "../../lib/modules";

// The checks every health readout uses - the same six the old dashboard
// showed, each from a real answer. A row still being checked counts neither
// way; "stability" is the share of decided checks that passed, a number that
// drops when something breaks rather than a dial pinned near 100%.

/** One check of one part of AETHQORIN: its name, what it found, and whether that is good. */
export type HealthRow = { label: string; state: string; ok: boolean | null; retry: () => void };


export function useHealth() {
  const { online, model, stt, schedules, schedulePersistError, capabilities, memories, refresh, recheckTranscription } = useSystem();
  const { speech, mic } = useVoice();

  const askVoice = speech.recheck;

  return useMemo(() => {
    // Each row is asked again by whatever reads it.
    const read = () => void refresh();
    const rows: HealthRow[] = [
      { label: "Local API", state: online === null ? "checking" : online ? "connected" : "unreachable", ok: online, retry: read },
      { label: "Model", state: model === null ? "checking" : model.available ? "loaded" : "none", ok: model === null ? null : model.available, retry: read },
      {
        label: "Voice", state: speech.neural === null ? "checking" : speech.neural.available ? "ready" : "absent",
        ok: speech.neural === null ? null : speech.neural.available, retry: askVoice
      },
      { label: "Transcription", state: stt === null ? "checking" : stt.available ? "ready" : "absent", ok: stt === null ? null : stt.available, retry: () => void recheckTranscription() },
      {
        label: "Scheduler", state: schedules === null ? "checking" : schedulePersistError === null ? "running" : "not saving",
        ok: schedules === null ? null : schedulePersistError === null, retry: read
      },
      {
        label: "Video render", state: capabilities === null ? "checking" : capabilities.videoRendering ? "ready" : "absent",
        ok: capabilities === null ? null : capabilities.videoRendering === true, retry: read
      }
    ];
    // With the service gone, what it last said about the rest is history, not a reading.
    if (online === false) for (const row of rows.slice(1)) { row.state = "unknown"; row.ok = null; }
    const decided = rows.filter((row) => row.ok !== null);
    const health = decided.length === 0 ? null : { passed: decided.filter((row) => row.ok === true).length, total: decided.length };
    const failing = decided.filter((row) => row.ok === false).length;

    const modules = moduleRows({
      online, model, transcription: stt, memories, capabilities, micSupported: mic.supported,
      voice: { engine: speech.engine, neuralAsked: speech.neural !== null }
    });
    return { rows, health, failing, modules };
  }, [online, model, stt, schedules, schedulePersistError, capabilities, memories, speech.neural, speech.engine, mic.supported, refresh, recheckTranscription, askVoice]);
}
