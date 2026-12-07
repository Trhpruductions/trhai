import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { increment, observe } from "./metrics.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { recordPersistFailure, recordPersistSuccess } from "./persistenceHealth.js";

// How each model has done on this PC (KNOWN_ISSUES #8): how often it was asked, how often it answered,
// how long its first word took, how fast it wrote, how its tool calls went, how often it declined, and
// how often it had to be loaded onto the card and how long that took.
//
// Counts and times only - never a prompt or a reply. Kept for the whole machine, like tool usage,
// because the models are the machine's; what was asked belongs to whoever asked it.
//
// Written where a request reaches the engine (agentLoop's rounds, localModel.generate), so a model
// cannot be asked without being counted, and by the orchestrator for a reply that declined.

/** How one request to a model ended. */
export type ModelCallOutcome =
  /** It answered: words, or tool calls. */
  | "ok"
  /** It wrote until its window was full, and the reply was not used. */
  | "cut-off"
  /** No reply, or not all of one, in the time it had - or the card was too busy for it to start. */
  | "no-reply"
  /** The engine refused the request or could not load the model. */
  | "failed"
  /** Stopped by the person. Not held against the model. */
  | "stopped";

export type ModelUsage = {
  /** Requests that reached the engine, however they ended. */
  calls: number;
  ok: number;
  cutOff: number;
  noReply: number;
  failed: number;
  stopped: number;
  /** Replies that only declined the task (services/declines.ts). */
  declined: number;
  /** Tool calls it made, and how many of them came back with a result. */
  toolCalls: number;
  toolCallsOk: number;
  /** The newest measurements, for medians: ms to the first word of a streamed reply, and characters written a second. */
  firstWordMs: number[];
  charsPerSecond: number[];
  /**
   * Times it was loaded for a request (one already loaded is not counted), loads that failed or ran
   * out of time, and how long the newest loads took, in ms. With one model on the card at a time,
   * every change of model is a load, and a slow load is time taken from the reply that waited for it.
   */
  loads: number;
  loadsFailed: number;
  loadMs: number[];
  lastUsedAt: string | null;
  lastOutcome: ModelCallOutcome | null;
};

/** How many measurements each model keeps: enough for a steady median, few enough that it follows the PC as it is now. */
export const keptMeasurements = 50;

export type ModelCall = {
  outcome: ModelCallOutcome;
  /** From the request to its first word, when it was streamed and one came. */
  firstWordMs?: number | null;
  /** From the first word (or the request, unstreamed) to the end of the reply, and the characters in it. */
  writingMs?: number | null;
  characters?: number;
};

const usageFilePath = process.env.ASSIST_MODEL_USAGE_FILE ?? dataFile("model-usage.json");
const persistenceEnabled = process.env.ASSIST_MODEL_USAGE_PERSIST !== "off";
let loaded = false;
const usageByModel = new Map<string, ModelUsage>();

const empty = (): ModelUsage => ({
  calls: 0, ok: 0, cutOff: 0, noReply: 0, failed: 0, stopped: 0, declined: 0, toolCalls: 0, toolCallsOk: 0,
  firstWordMs: [], charsPerSecond: [], loads: 0, loadsFailed: 0, loadMs: [], lastUsedAt: null, lastOutcome: null
});

const outcomes: ModelCallOutcome[] = ["ok", "cut-off", "no-reply", "failed", "stopped"];
const isCount = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isMeasures = (value: unknown) => Array.isArray(value) && value.length <= keptMeasurements
  && value.every((entry) => typeof entry === "number" && Number.isFinite(entry) && entry >= 0);

function isUsage(value: unknown): value is ModelUsage {
  if (!value || typeof value !== "object") return false;
  const usage = value as Partial<ModelUsage>;
  return [usage.calls, usage.ok, usage.cutOff, usage.noReply, usage.failed, usage.stopped, usage.declined, usage.toolCalls, usage.toolCallsOk].every(isCount)
    && isMeasures(usage.firstWordMs) && isMeasures(usage.charsPerSecond)
    // Absent from a file written before loads were counted: read as none, never as a damaged record.
    && (usage.loads === undefined || isCount(usage.loads)) && (usage.loadsFailed === undefined || isCount(usage.loadsFailed))
    && (usage.loadMs === undefined || isMeasures(usage.loadMs))
    && (usage.lastUsedAt === null || typeof usage.lastUsedAt === "string")
    && (usage.lastOutcome === null || outcomes.includes(usage.lastOutcome as ModelCallOutcome));
}

function loadFromDisk(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled || !existsSync(usageFilePath)) return;
  try {
    const parsed = readProtectedJsonFile(usageFilePath) as { models?: Array<{ name?: unknown; usage?: unknown }> };
    for (const entry of parsed.models ?? []) {
      if (entry && typeof entry.name === "string" && isUsage(entry.usage)) usageByModel.set(entry.name, { ...empty(), ...structuredClone(entry.usage) });
    }
  } catch {
    // A corrupt file must not take the API down; the counts start again.
  }
}

function saveToDisk(): void {
  if (!persistenceEnabled) return;
  try {
    const payload = { version: 1, models: [...usageByModel.entries()].map(([name, usage]) => ({ name, usage })) };
    mkdirSync(path.dirname(usageFilePath), { recursive: true });
    const tempPath = `${usageFilePath}.tmp`;
    assertProtectedJsonWritable(usageFilePath);
    writeProtectedJsonFile(tempPath, payload);
    renameSync(tempPath, usageFilePath);
    recordPersistSuccess("model usage");
  } catch (error) {
    // Reported, and never allowed to fail the request it was counting.
    recordPersistFailure("model usage", error);
  }
}

function keep(values: number[], value: number): void {
  values.push(value);
  if (values.length > keptMeasurements) values.splice(0, values.length - keptMeasurements);
}

function usageOf(model: string): ModelUsage {
  loadFromDisk();
  const usage = usageByModel.get(model) ?? empty();
  usageByModel.set(model, usage);
  return usage;
}

/** One request to `model`, as it ended. */
export function recordModelCall(model: string, call: ModelCall, now: Date = new Date()): void {
  if (!model) return;
  const usage = usageOf(model);
  usage.calls += 1;
  if (call.outcome === "ok") usage.ok += 1;
  else if (call.outcome === "cut-off") usage.cutOff += 1;
  else if (call.outcome === "no-reply") usage.noReply += 1;
  else if (call.outcome === "failed") usage.failed += 1;
  else usage.stopped += 1;
  if (call.outcome === "ok") {
    if (typeof call.firstWordMs === "number" && Number.isFinite(call.firstWordMs) && call.firstWordMs >= 0) {
      keep(usage.firstWordMs, Math.round(call.firstWordMs));
      observe("trhai_model_first_word_ms", call.firstWordMs, { model });
    }
    // Under a second of writing, or a handful of characters, says nothing about speed.
    if (typeof call.writingMs === "number" && call.writingMs >= 1000 && (call.characters ?? 0) >= 50) {
      keep(usage.charsPerSecond, Math.round(((call.characters ?? 0) / call.writingMs) * 1000 * 10) / 10);
    }
  }
  usage.lastUsedAt = now.toISOString();
  usage.lastOutcome = call.outcome;
  increment("trhai_model_calls_total", { model, outcome: call.outcome });
  saveToDisk();
}

/**
 * `model` was loaded for a request, or could not be. `ms` is from the engine taking the request to
 * the model being ready. Does not move lastUsedAt: a load is not an answer, and a warm-up loads too.
 */
export function recordModelLoad(model: string, load: { ok: boolean; ms?: number }): void {
  if (!model) return;
  const usage = usageOf(model);
  if (load.ok) {
    usage.loads += 1;
    if (typeof load.ms === "number" && Number.isFinite(load.ms) && load.ms >= 0) {
      keep(usage.loadMs, Math.round(load.ms));
      observe("trhai_model_load_ms", load.ms, { model });
    }
  } else {
    usage.loadsFailed += 1;
  }
  increment("trhai_model_loads_total", { model, outcome: load.ok ? "ok" : "failed" });
  saveToDisk();
}

/** A tool call `model` made, and whether it came back with a result. */
export function recordModelToolCall(model: string, ok: boolean): void {
  if (!model) return;
  const usage = usageOf(model);
  usage.toolCalls += 1;
  if (ok) usage.toolCallsOk += 1;
  saveToDisk();
}

/** A reply from `model` that only declined the task. */
export function recordModelDecline(model: string): void {
  if (!model) return;
  usageOf(model).declined += 1;
  increment("trhai_model_declines_total", { model });
  saveToDisk();
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round(((sorted[middle - 1] + sorted[middle]) / 2) * 10) / 10;
}

export type ModelUsageSummary = {
  name: string;
  calls: number;
  /** Of the requests not stopped by the person, the share that were answered, 0 to 1; null before any. */
  answeredShare: number | null;
  cutOff: number;
  noReply: number;
  failed: number;
  stopped: number;
  declined: number;
  toolCalls: number;
  /** The share of its tool calls that came back with a result; null before any. */
  toolCallsOkShare: number | null;
  medianFirstWordMs: number | null;
  medianCharsPerSecond: number | null;
  loads: number;
  loadsFailed: number;
  medianLoadMs: number | null;
  lastUsedAt: string | null;
  lastOutcome: ModelCallOutcome | null;
};

export function summarise(name: string, usage: ModelUsage): ModelUsageSummary {
  const counted = usage.calls - usage.stopped;
  return {
    name,
    calls: usage.calls,
    answeredShare: counted > 0 ? usage.ok / counted : null,
    cutOff: usage.cutOff,
    noReply: usage.noReply,
    failed: usage.failed,
    stopped: usage.stopped,
    declined: usage.declined,
    toolCalls: usage.toolCalls,
    toolCallsOkShare: usage.toolCalls > 0 ? usage.toolCallsOk / usage.toolCalls : null,
    medianFirstWordMs: median(usage.firstWordMs),
    medianCharsPerSecond: median(usage.charsPerSecond),
    loads: usage.loads,
    loadsFailed: usage.loadsFailed,
    medianLoadMs: median(usage.loadMs),
    lastUsedAt: usage.lastUsedAt,
    lastOutcome: usage.lastOutcome
  };
}

/** Every model asked on this PC, the most recently used first. */
export function modelUsageSummaries(): ModelUsageSummary[] {
  loadFromDisk();
  return [...usageByModel.entries()]
    .map(([name, usage]) => summarise(name, usage))
    .sort((left, right) => (right.lastUsedAt ?? "").localeCompare(left.lastUsedAt ?? "") || left.name.localeCompare(right.name));
}

export function modelUsage(model: string): ModelUsage {
  loadFromDisk();
  return structuredClone(usageByModel.get(model) ?? empty());
}

/** Test seam. */
export function resetModelUsage(): void {
  loaded = true;
  usageByModel.clear();
  saveToDisk();
}

/** Test seam: drop in-process state and read the file again, as a restart would. */
export function reloadModelUsageFromDisk(): void {
  usageByModel.clear();
  loaded = false;
  loadFromDisk();
}
