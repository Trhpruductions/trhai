// What the loading screen checks, and what it found.
//
// Every step is a real request to the local service, and the screen moves on
// when the answers arrive - not on a timer. A loading bar that fills at a
// fixed pace says nothing about whether anything is ready, and this app's
// rule is that the interface never shows a state it did not observe.

import type { SignedInAccount } from "./auth";

export type BootStepId = "service" | "model" | "account" | "tools" | "voice" | "listening" | "hardware" | "scheduler";
/** "warn" is degraded (not set up, or slow): go on. "fail" is a check that should have answered and did not. */
export type BootState = "pending" | "running" | "ok" | "warn" | "fail";

export type BootStep = {
  id: BootStepId;
  label: string;
  state: BootState;
  /** What was found, in a few words. Empty until the step has an answer. */
  detail: string;
};

export type BootFindings = {
  version: string | null;
  model: string | null;
  /** The signed-in account, when a stored session is still good. */
  account: SignedInAccount | null;
  /** True when a stored session was refused and should be forgotten. */
  sessionExpired: boolean;
  /** When the stored session now ends: the service renews one that is in use. */
  sessionExpiresAt?: string | null;
  /** True on a copy that answers only a signed-in account: there is no going on without one. */
  signInRequired?: boolean;
};

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** How long an optional part is waited for before the app goes on without its answer. */
const optionalPatienceMs = 6000;

export const bootSteps: Array<Pick<BootStep, "id" | "label">> = [
  { id: "service", label: "Local service" },
  { id: "model", label: "AI model" },
  { id: "account", label: "Your account" },
  { id: "tools", label: "Tools and workspace" },
  { id: "voice", label: "Voice output" },
  { id: "listening", label: "Speech recognition" },
  { id: "hardware", label: "Hardware readings" },
  { id: "scheduler", label: "Scheduler" }
];

export function initialSteps(): BootStep[] {
  return bootSteps.map((step) => ({ ...step, state: "pending", detail: "" }));
}

async function readJson(fetcher: Fetcher, url: string, init?: RequestInit): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetcher(url, init);
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return null;
  }
}

function dataOf<T>(body: unknown): T | null {
  const value = body as { data?: T } | null;
  return value && typeof value === "object" && "data" in value ? (value.data ?? null) : null;
}

/** Whether the local service answers its health check at all. */
export async function checkService(baseUrl: string, fetcher: Fetcher): Promise<boolean> {
  const result = await readJson(fetcher, `${baseUrl}/health`);
  return result?.status === 200 && (result.body as { status?: unknown } | null)?.status === "ok";
}

/**
 * Everything after the service is up, checked side by side.
 *
 * `onStep` is called as each answer arrives, so the screen shows them in the
 * order they really landed.
 */
export async function checkTheRest(
  baseUrl: string,
  fetcher: Fetcher,
  token: string | null,
  onStep: (step: Omit<BootStep, "label">) => void,
  /** A retry: only these are asked again. */
  only?: ReadonlySet<BootStepId>,
  patienceMs = optionalPatienceMs
): Promise<BootFindings> {
  const findings: BootFindings = { version: null, model: null, account: null, sessionExpired: false };

  const wanted = (id: BootStepId) => !only || only.has(id);

  const model = async () => {
    onStep({ id: "model", state: "running", detail: "" });
    const result = await readJson(fetcher, `${baseUrl}/v1/assist/model`);
    const data = dataOf<{ available?: boolean; model?: string; reason?: string }>(result?.body);
    if (data?.available && typeof data.model === "string") {
      findings.model = data.model;
      onStep({ id: "model", state: "ok", detail: data.model });
    } else if (result?.status === 200) {
      // Not a failure of the app: memory, files and tools work without one.
      onStep({ id: "model", state: "warn", detail: "No model loaded - memory, files and tools still work" });
    } else {
      onStep({ id: "model", state: "fail", detail: "Could not be checked - chat may not answer" });
    }
  };

  const account = async () => {
    if (!token) {
      onStep({ id: "account", state: "ok", detail: "Not signed in" });
      return;
    }
    onStep({ id: "account", state: "running", detail: "" });
    const result = await readJson(fetcher, `${baseUrl}/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    const data = dataOf<{ account?: SignedInAccount; expiresAt?: string | null }>(result?.body);
    if (result?.status === 200 && data?.account) {
      findings.account = data.account;
      if (typeof data.expiresAt === "string") findings.sessionExpiresAt = data.expiresAt;
      onStep({ id: "account", state: "ok", detail: `Signed in as ${data.account.displayName}` });
    } else if (result?.status === 401) {
      findings.sessionExpired = true;
      onStep({ id: "account", state: "warn", detail: "Your session ended - sign in again" });
    } else {
      onStep({ id: "account", state: "warn", detail: "Could not confirm your session" });
    }
  };

  const tools = async () => {
    onStep({ id: "tools", state: "running", detail: "" });
    const [capabilities, build] = await Promise.all([
      readJson(fetcher, `${baseUrl}/v1/capabilities`),
      readJson(fetcher, `${baseUrl}/v1/build-info`)
    ]);
    const version = dataOf<{ webVersion?: string; apiVersion?: string; signInRequired?: boolean }>(build?.body);
    findings.version = version?.webVersion ?? version?.apiVersion ?? null;
    findings.signInRequired = version?.signInRequired === true;
    const list = dataOf<{ tools?: unknown[] }>(capabilities?.body)?.tools;
    if (Array.isArray(list)) {
      onStep({ id: "tools", state: "ok", detail: `${list.length} tools ready` });
    } else {
      onStep({ id: "tools", state: "fail", detail: "The tool list did not load" });
    }
  };

  // The optional parts. Each says what goes missing without it, and none may hold the app back for being slow.
  const optional = async (id: BootStepId, path: string, without: string, read: (data: Record<string, unknown>) => Pick<BootStep, "state" | "detail">) => {
    onStep({ id, state: "running", detail: "" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<"slow">((resolve) => { timer = setTimeout(() => resolve("slow"), patienceMs); });
    const init = token ? { headers: { Authorization: `Bearer ${token}` } } : undefined;
    const result = await Promise.race([readJson(fetcher, `${baseUrl}${path}`, init), slow]);
    clearTimeout(timer);
    if (result === "slow") return onStep({ id, state: "warn", detail: `Still starting - ${without} for now` });
    if (result?.status === 401 || result?.status === 403) return onStep({ id, state: "warn", detail: "Available after you sign in" });
    const data = result?.status === 200 ? dataOf<Record<string, unknown>>(result.body) : null;
    if (!data) return onStep({ id, state: "fail", detail: `No answer - ${without}` });
    onStep({ id, ...read(data) });
  };

  const checks: Array<[BootStepId, () => Promise<void>]> = [
    ["model", model],
    ["account", account],
    ["tools", tools],
    ["voice", () => optional("voice", "/v1/speech", "replies are not read aloud", (data) => data.available === true
      ? { state: "ok", detail: typeof data.voice === "string" ? data.voice : "Ready" }
      : { state: "warn", detail: "Not set up - replies stay on screen" })],
    ["listening", () => optional("listening", "/v1/transcribe", "talking to it is off", (data) => data.available === true
      ? { state: "ok", detail: typeof data.model === "string" ? data.model : "Ready" }
      : { state: "warn", detail: "Not set up - type instead of talking" })],
    ["hardware", () => optional("hardware", "/v1/system-telemetry", "the vitals panel is empty", () => ({ state: "ok", detail: "Reading this PC" }))],
    ["scheduler", () => optional("scheduler", "/v1/schedules", "nothing runs on a schedule", (data) => {
      if (data.persistenceError) return { state: "warn", detail: "Changes are not being saved" };
      const count = Array.isArray(data.schedules) ? data.schedules.length : 0;
      return { state: "ok", detail: count === 0 ? "Nothing scheduled" : `${count} scheduled` };
    })]
  ];

  await Promise.all(checks.filter(([id]) => wanted(id)).map(([, run]) => run()));
  return findings;
}

/** How far along the checks are, 0..1, counting only steps with an answer. */
export function bootProgress(steps: BootStep[], serviceUp: boolean): number {
  const done = steps.filter((step) => step.state === "ok" || step.state === "warn" || step.state === "fail").length;
  // The service counts a little on its own: nothing else can start
  // until it answers.
  return Math.min(1, done / steps.length + (serviceUp && done === 0 ? 0.05 : 0));
}

/** The checks worth asking again: the ones that should have answered and did not. */
export function failedSteps(steps: BootStep[]): BootStepId[] {
  return steps.filter((step) => step.state === "fail" && step.id !== "service").map((step) => step.id);
}

/** A retry learns only what it asked about; what was already known stays. */
export function mergeFindings(prior: BootFindings, next: BootFindings, asked: ReadonlySet<BootStepId>): BootFindings {
  return {
    ...prior,
    ...(asked.has("model") ? { model: next.model } : {}),
    ...(asked.has("account") ? { account: next.account, sessionExpired: next.sessionExpired, sessionExpiresAt: next.sessionExpiresAt } : {}),
    ...(asked.has("tools") ? { version: next.version, signInRequired: next.signInRequired } : {})
  };
}
