import test from "node:test";
import assert from "node:assert/strict";
import { bootProgress, checkService, checkTheRest, failedSteps, initialSteps, mergeFindings, type BootStep, type BootStepId } from "../src/lib/boot.js";

type Route = (init?: RequestInit) => { status: number; body: unknown } | "down";

function fakeApi(routes: Record<string, Route>) {
  const seen: Array<{ path: string; init?: RequestInit }> = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    const path = url.replace("http://api", "");
    seen.push({ path, init });
    const route = routes[path];
    const answer = route ? route(init) : { status: 404, body: {} };
    if (answer === "down") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "Content-Type": "application/json" } });
  };
  return { fetcher, seen };
}

const healthy: Record<string, Route> = {
  "/health": () => ({ status: 200, body: { status: "ok" } }),
  "/v1/assist/model": () => ({ status: 200, body: { data: { available: true, model: "qwen2.5-coder:7b" } } }),
  "/v1/capabilities": () => ({ status: 200, body: { data: { tools: new Array(35).fill({ name: "t" }) } } }),
  "/v1/build-info": () => ({ status: 200, body: { data: { webVersion: "0.1.3" } } }),
  "/v1/speech": () => ({ status: 200, body: { data: { available: true, voice: "en_US-amy-medium" } } }),
  "/v1/transcribe": () => ({ status: 200, body: { data: { available: true, model: "base.en" } } }),
  "/v1/system-telemetry": () => ({ status: 200, body: { data: { uptimeSeconds: 1 } } }),
  "/v1/schedules": () => ({ status: 200, body: { data: { schedules: [{}, {}], persistenceError: null } } })
};

function collect() {
  const steps = initialSteps();
  const order: string[] = [];
  const onStep = (patch: Omit<BootStep, "label">) => {
    const step = steps.find((entry) => entry.id === patch.id);
    if (step) Object.assign(step, patch);
    if (patch.state !== "running") order.push(`${patch.id}:${patch.state}`);
  };
  return { steps, order, onStep };
}

test("the service counts as up only when its health check says so", async () => {
  assert.equal(await checkService("http://api", fakeApi(healthy).fetcher), true);
  assert.equal(await checkService("http://api", fakeApi({ "/health": () => "down" }).fetcher), false);
  assert.equal(await checkService("http://api", fakeApi({ "/health": () => ({ status: 503, body: {} }) }).fetcher), false);
});

test("each step reports what it actually found", async () => {
  const { steps, onStep } = collect();
  const findings = await checkTheRest("http://api", fakeApi(healthy).fetcher, null, onStep);

  assert.equal(findings.model, "qwen2.5-coder:7b");
  assert.equal(findings.version, "0.1.3");
  assert.equal(findings.account, null);
  const byId = Object.fromEntries(steps.map((step) => [step.id, step]));
  assert.deepEqual([byId.model.state, byId.model.detail], ["ok", "qwen2.5-coder:7b"]);
  assert.deepEqual([byId.account.state, byId.account.detail], ["ok", "Not signed in"]);
  assert.deepEqual([byId.tools.state, byId.tools.detail], ["ok", "35 tools ready"]);
  assert.equal(findings.signInRequired, false, "nothing says an account is needed");
});

test("a copy used only with an account says so before anyone signs in", async () => {
  const { onStep } = collect();
  const findings = await checkTheRest("http://api", fakeApi({
    ...healthy,
    "/v1/build-info": () => ({ status: 200, body: { data: { webVersion: "0.1.3", signInRequired: true } } })
  }).fetcher, null, onStep);
  assert.equal(findings.signInRequired, true);
});

test("no model is a warning, not a failure: the rest of the app still works", async () => {
  const { steps, onStep } = collect();
  await checkTheRest("http://api", fakeApi({
    ...healthy,
    "/v1/assist/model": () => ({ status: 200, body: { data: { available: false, reason: "nothing pulled" } } })
  }).fetcher, null, onStep);

  const model = steps.find((step) => step.id === "model");
  assert.equal(model?.state, "warn");
  assert.match(model?.detail ?? "", /memory, files and tools still work/);
});

test("a stored session is confirmed with the API, and one it refuses is marked to forget", async () => {
  const account = { id: "u1", email: "ada@example.com", displayName: "Ada", createdAt: "2026-10-01T00:00:00.000Z" };
  const good = fakeApi({ ...healthy, "/v1/auth/me": (init) =>
    (init?.headers as Record<string, string>)?.Authorization === "Bearer tok-1"
      ? { status: 200, body: { data: { account, expiresAt: "2027-01-01T00:00:00.000Z" } } }
      : { status: 401, body: {} } });
  const signedIn = collect();
  const found = await checkTheRest("http://api", good.fetcher, "tok-1", signedIn.onStep);
  assert.deepEqual(found.account, account);
  assert.equal(found.sessionExpired, false);
  assert.equal(found.sessionExpiresAt, "2027-01-01T00:00:00.000Z", "the renewed end is passed on");
  assert.equal(signedIn.steps.find((step) => step.id === "account")?.detail, "Signed in as Ada");

  const expired = collect();
  const gone = await checkTheRest("http://api", good.fetcher, "tok-old", expired.onStep);
  assert.equal(gone.account, null);
  assert.equal(gone.sessionExpired, true);
  assert.match(expired.steps.find((step) => step.id === "account")?.detail ?? "", /sign in again/);
});

test("progress moves only when a check has an answer", () => {
  const steps = initialSteps();
  assert.equal(bootProgress(steps, false), 0);
  steps[0].state = "running";
  assert.equal(bootProgress(steps, false), 0, "a check in flight is not progress");
  steps[0].state = "ok";
  assert.equal(bootProgress(steps, true), 1 / steps.length);
  for (const step of steps) step.state = "ok";
  assert.equal(bootProgress(steps, true), 1);
});

test("voice, listening, hardware and the scheduler report what they found", async () => {
  const { steps, onStep } = collect();
  await checkTheRest("http://api", fakeApi(healthy).fetcher, null, onStep);
  const said = Object.fromEntries(steps.map((step) => [step.id, `${step.state}: ${step.detail}`]));
  assert.equal(said.voice, "ok: en_US-amy-medium");
  assert.equal(said.listening, "ok: base.en");
  assert.equal(said.hardware, "ok: Reading this PC");
  assert.equal(said.scheduler, "ok: 2 scheduled");
});

test("a part that is not set up is limited, and one that does not answer has failed", async () => {
  const { steps, onStep } = collect();
  await checkTheRest("http://api", fakeApi({
    ...healthy,
    "/v1/speech": () => ({ status: 200, body: { data: { available: false } } }),
    "/v1/transcribe": () => "down",
    "/v1/system-telemetry": () => ({ status: 500, body: {} }),
    "/v1/schedules": () => ({ status: 200, body: { data: { schedules: [], persistenceError: "disk full" } } })
  }).fetcher, null, onStep);
  const state = Object.fromEntries(steps.map((step) => [step.id, step.state]));
  assert.deepEqual([state.voice, state.listening, state.hardware, state.scheduler], ["warn", "fail", "fail", "warn"]);
  assert.deepEqual(failedSteps(steps), ["listening", "hardware"]);
  assert.match(steps.find((step) => step.id === "listening")?.detail ?? "", /talking to it is off/);
});

test("a slow optional part does not hold the app, and a shared copy says to sign in", async () => {
  const slow = collect();
  const api = fakeApi(healthy);
  await checkTheRest("http://api", (url, init) => url.endsWith("/v1/speech") ? new Promise<Response>(() => {}) : api.fetcher(url, init), null, slow.onStep, undefined, 20);
  assert.equal(slow.steps.find((step) => step.id === "voice")?.state, "warn");

  const shared = collect();
  await checkTheRest("http://api", fakeApi({ ...healthy, "/v1/schedules": () => ({ status: 401, body: {} }) }).fetcher, null, shared.onStep);
  assert.equal(shared.steps.find((step) => step.id === "scheduler")?.detail, "Available after you sign in");
});

test("trying again asks only about what failed, and keeps what was already known", async () => {
  const first = collect();
  const down = fakeApi({ ...healthy, "/v1/capabilities": () => "down" });
  const before = await checkTheRest("http://api", down.fetcher, null, first.onStep);
  assert.deepEqual(failedSteps(first.steps), ["tools"]);

  const again = fakeApi(healthy);
  const asked = new Set<BootStepId>(failedSteps(first.steps));
  const after = await checkTheRest("http://api", again.fetcher, null, first.onStep, asked);
  assert.deepEqual(again.seen.map((call) => call.path).sort(), ["/v1/build-info", "/v1/capabilities"]);
  assert.deepEqual(failedSteps(first.steps), []);
  const merged = mergeFindings(before, after, asked);
  assert.equal(merged.model, "qwen2.5-coder:7b");
  assert.equal(merged.version, "0.1.3");
});
