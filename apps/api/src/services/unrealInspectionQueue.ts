import { randomUUID } from "node:crypto";

export const unrealInspectionScopes = [
  "editor_status",
  "selection",
  "world_summary",
  "selected_actor",
  "selected_asset",
  "blueprint_summary"
] as const;

export type UnrealInspectionScope = typeof unrealInspectionScopes[number];

export type UnrealInspectionRequest = {
  scope: UnrealInspectionScope;
  query?: string;
};

export type UnrealInspectionOutcome =
  | { ok: true; text: string }
  | { ok: false; reason: string };

type QueueEntry = {
  id: string;
  scope: UnrealInspectionScope;
  query?: string;
  expiresAt: number;
  resolve: (outcome: UnrealInspectionOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
  cancel?: AbortSignal;
  abortHandler?: () => void;
};

type ActiveClaim = {
  id: string;
  token: string;
  leaseExpiresAt: number;
};

const MAX_PENDING_AND_ACTIVE = 8;
const REQUEST_TTL_MS = 45_000;
const CLAIM_LEASE_MS = 15_000;
const MAX_QUERY_LENGTH = 500;
const MAX_RESULT_LENGTH = 48_000;

const entries = new Map<string, QueueEntry>();
const pending: string[] = [];
let activeClaim: ActiveClaim | null = null;
let lastPollAt = 0;

/** The plugin asks once a second; this long without a request means no editor is listening. */
const EDITOR_SILENT_AFTER_MS = 20_000;

function removePending(id: string): void {
  const index = pending.indexOf(id);
  if (index !== -1) pending.splice(index, 1);
}

function settle(entry: QueueEntry, outcome: UnrealInspectionOutcome): void {
  if (!entries.has(entry.id)) return;

  entries.delete(entry.id);
  removePending(entry.id);

  if (activeClaim?.id === entry.id) {
    activeClaim = null;
  }

  clearTimeout(entry.timer);

  if (entry.cancel && entry.abortHandler) {
    entry.cancel.removeEventListener("abort", entry.abortHandler);
  }

  entry.resolve(outcome);
}

function validRequest(value: unknown): value is UnrealInspectionRequest {
  if (!value || typeof value !== "object") return false;

  const candidate = value as { scope?: unknown; query?: unknown };

  if (
    typeof candidate.scope !== "string" ||
    !unrealInspectionScopes.includes(candidate.scope as UnrealInspectionScope)
  ) {
    return false;
  }

  if (candidate.query !== undefined) {
    if (
      typeof candidate.query !== "string" ||
      candidate.query.trim().length === 0 ||
      candidate.query.length > MAX_QUERY_LENGTH
    ) {
      return false;
    }
  }

  return true;
}

/** Enqueues a read-only editor inspection and waits for its result. */
export function submitUnrealInspection(
  request: unknown,
  cancel?: AbortSignal
): Promise<UnrealInspectionOutcome> {
  if (!validRequest(request)) {
    return Promise.resolve({ ok: false, reason: "Invalid Unreal inspection request." });
  }

  if (cancel?.aborted) {
    return Promise.resolve({ ok: false, reason: "Unreal inspection was cancelled." });
  }

  if (entries.size >= MAX_PENDING_AND_ACTIVE) {
    return Promise.resolve({ ok: false, reason: "The Unreal inspection queue is full." });
  }

  const id = randomUUID();
  const createdAt = Date.now();

  return new Promise<UnrealInspectionOutcome>((resolve) => {
    const entry: QueueEntry = {
      id,
      scope: request.scope,
      ...(request.query !== undefined ? { query: request.query.trim() } : {}),
      expiresAt: createdAt + REQUEST_TTL_MS,
      resolve,
      timer: setTimeout(() => {
        settle(entry, { ok: false, reason: "Unreal inspection timed out." });
      }, REQUEST_TTL_MS),
      ...(cancel ? { cancel } : {})
    };

    entries.set(id, entry);
    pending.push(id);

    if (cancel) {
      entry.abortHandler = () => {
        settle(entry, { ok: false, reason: "Unreal inspection was cancelled." });
      };
      cancel.addEventListener("abort", entry.abortHandler, { once: true });

      if (cancel.aborted) {
        entry.abortHandler();
      }
    }
  });
}

/** Claims the next unexpired request for the authenticated Unreal Editor plugin. */
export function claimNextUnrealInspection(): {
  id: string;
  claimToken: string;
  scope: UnrealInspectionScope;
  query?: string;
} | null {
  const now = Date.now();
  lastPollAt = now;

  if (activeClaim) {
    if (activeClaim.leaseExpiresAt > now) return null;

    const expiredClaim = entries.get(activeClaim.id);
    activeClaim = null;

    if (expiredClaim && expiredClaim.expiresAt > now) {
      pending.unshift(expiredClaim.id);
    }
  }

  while (pending.length > 0) {
    const id = pending.shift()!;
    const entry = entries.get(id);

    if (!entry) continue;

    if (entry.expiresAt <= now) {
      settle(entry, { ok: false, reason: "Unreal inspection timed out." });
      continue;
    }

    const claimToken = randomUUID();

    activeClaim = {
      id: entry.id,
      token: claimToken,
      leaseExpiresAt: now + CLAIM_LEASE_MS
    };

    return {
      id: entry.id,
      claimToken,
      scope: entry.scope,
      ...(entry.query !== undefined ? { query: entry.query } : {})
    };
  }

  return null;
}

/** Completes the currently claimed request; stale or duplicate claims are rejected. */
export function completeUnrealInspection(
  id: unknown,
  claimToken: unknown,
  text: unknown
): { ok: true } | { ok: false; reason: string } {
  if (
    typeof id !== "string" ||
    typeof claimToken !== "string" ||
    !activeClaim ||
    activeClaim.id !== id ||
    activeClaim.token !== claimToken
  ) {
    return { ok: false, reason: "Unknown or inactive Unreal inspection claim." };
  }

  if (activeClaim.leaseExpiresAt <= Date.now()) {
    const entry = entries.get(id);
    activeClaim = null;

    if (entry && entry.expiresAt > Date.now()) {
      pending.unshift(id);
    }

    return { ok: false, reason: "Unreal inspection claim expired." };
  }

  if (
    typeof text !== "string" ||
    text.trim().length === 0 ||
    text.length > MAX_RESULT_LENGTH
  ) {
    return { ok: false, reason: "Invalid Unreal inspection result." };
  }

  const entry = entries.get(id);

  if (!entry) {
    activeClaim = null;
    return { ok: false, reason: "Unreal inspection request is no longer active." };
  }

  settle(entry, { ok: true, text: text.trim() });
  return { ok: true };
}

/** Whether the Unreal plugin has asked for work lately. */
export function unrealEditorConnected(now = Date.now()): boolean {
  // While it works on a request it does not ask again.
  if (activeClaim !== null && activeClaim.leaseExpiresAt > now) return true;
  return lastPollAt > 0 && now - lastPollAt <= EDITOR_SILENT_AFTER_MS;
}

export const unrealNotConnected = "No Unreal Editor is connected. Open your project in Unreal Editor with the AETHQORIN Bridge plugin enabled, then ask again. Nothing was inspected.";

/** For the app itself: says at once that no editor is there, rather than waiting out the request. */
export async function inspectUnrealEditor(
  request: UnrealInspectionRequest,
  cancel?: AbortSignal,
  prepare: () => Promise<unknown> = async () => undefined
): Promise<UnrealInspectionOutcome> {
  if (!unrealEditorConnected()) {
    // First use: write the credential the plugin will read when the editor next starts.
    await prepare().catch(() => undefined);
    return { ok: false, reason: unrealNotConnected };
  }
  return submitUnrealInspection(request, cancel);
}

/** Exposes queue counts for focused tests and local diagnostics. */
export function unrealInspectionQueueStatus(): {
  pending: number;
  active: boolean;
  total: number;
} {
  return {
    pending: pending.filter((id) => entries.has(id)).length,
    active: activeClaim !== null && entries.has(activeClaim.id),
    total: entries.size
  };
}
