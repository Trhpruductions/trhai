"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CoreGL } from "./CoreGL";
import { CoreHalo } from "../os/home/CoreHalo";
import { ParticleField } from "./ParticleField";
import type { CoreState } from "./Core";
import { useElementWidth } from "../hooks/useElementWidth";
import { apiBaseUrl } from "../lib/api";
import { browserStores, readStoredAuth, type SignedInAccount } from "../lib/auth";
import { checkService, checkTheRest, failedSteps, initialSteps, mergeFindings, type BootFindings, type BootState, type BootStep, type BootStepId } from "../lib/boot";
import { PUBLIC_BRAND } from "@ascend/shared";

// The first thing the app shows: the core, coming up, and what it is checking.
//
// Each line is a real request to the local service, and the screen leaves when
// the answers are in. The only time spent for its own sake is the intro - a
// fast machine would otherwise flash this for a frame and look broken.

const introMs = 1500;
const serviceRetryMs = 1000;
/** After this long without the service, say what is going on. */
const slowServiceMs = 10000;
const exitMs = 480;

export type BootResult = { account: SignedInAccount | null; sessionExpired: boolean; sessionExpiresAt?: string | null; signInRequired?: boolean };

function StepIcon({ state }: { state: BootState }) {
  if (state === "running") return <span className="gate-icon" aria-hidden="true"><span className="gate-spinner" /></span>;
  if (state === "ok") {
    return <span className="gate-icon ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>;
  }
  if (state === "warn") {
    return <span className="gate-icon warn" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17.5v.5" /></svg></span>;
  }
  if (state === "fail") {
    return <span className="gate-icon fail" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></span>;
  }
  return <span className="gate-icon pending" aria-hidden="true" />;
}

const stateWords: Record<BootState, string> = { pending: "Waiting", running: "Checking", ok: "Ready", warn: "Limited", fail: "Failed" };

export function BootScreen({ onReady }: { onReady: (result: BootResult) => void }) {
  const [steps, setSteps] = useState<BootStep[]>(initialSteps);
  const [serviceUp, setServiceUp] = useState(false);
  const [slow, setSlow] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** Something that should have answered did not: the screen waits for Retry or Continue. */
  const [held, setHeld] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const finished = useRef(false);
  const latest = useRef<BootStep[]>(initialSteps());
  const found = useRef<BootFindings | null>(null);
  const alive = useRef(true);
  const coreBox = useRef<HTMLDivElement>(null);
  const coreWidth = useElementWidth(coreBox);
  // Read through a ref so a parent re-render cannot restart the checks.
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);

  const update = useCallback((patch: Omit<BootStep, "label">) => {
    if (!alive.current) return;
    latest.current = latest.current.map((step) => (step.id === patch.id ? { ...step, ...patch } : step));
    setSteps(latest.current);
  }, []);

  const leave = useCallback(async () => {
    const findings = found.current;
    if (!findings || finished.current) return;
    finished.current = true;
    setHeld(false);
    setLeaving(true);
    await new Promise((resolve) => setTimeout(resolve, exitMs));
    if (alive.current) ready.current({
      account: findings.account, sessionExpired: findings.sessionExpired, sessionExpiresAt: findings.sessionExpiresAt,
      signInRequired: findings.signInRequired
    });
  }, []);

  const retry = useCallback(async () => {
    const asked = new Set<BootStepId>(failedSteps(latest.current));
    if (!found.current || asked.size === 0) return;
    setRetrying(true);
    const { local, session } = browserStores();
    const next = await checkTheRest(apiBaseUrl, fetch, readStoredAuth(local, session)?.token ?? null, update, asked);
    if (!alive.current) return;
    found.current = mergeFindings(found.current, next, asked);
    setVersion(found.current.version);
    setRetrying(false);
    if (failedSteps(latest.current).length === 0) void leave();
  }, [leave, update]);

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    const started = Date.now();
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    void (async () => {
      update({ id: "service", state: "running", detail: "Connecting" });
      const slowTimer = setTimeout(() => { if (!cancelled) setSlow(true); }, slowServiceMs);

      // The desktop app starts the service alongside this window, so it may
      // well not be up yet. Asked again every second, for as long as it takes.
      while (!cancelled && !(await checkService(apiBaseUrl, fetch))) {
        await pause(serviceRetryMs);
      }
      clearTimeout(slowTimer);
      if (cancelled) return;
      setSlow(false);
      setServiceUp(true);
      update({ id: "service", state: "ok", detail: "Connected" });

      const { local, session } = browserStores();
      const stored = readStoredAuth(local, session);
      const findings = await checkTheRest(apiBaseUrl, fetch, stored?.token ?? null, update);
      if (cancelled) return;
      setVersion(findings.version);
      found.current = findings;
      if (failedSteps(latest.current).length > 0) {
        setHeld(true);
        return;
      }

      // Let the last answer register on screen before leaving.
      await pause(Math.max(380, introMs - (Date.now() - started)));
      if (!cancelled) await leave();
    })();

    return () => { cancelled = true; alive.current = false; };
  }, [leave, update]);

  const answered = steps.filter((step) => step.state === "ok" || step.state === "warn" || step.state === "fail").length;
  const done = answered === steps.length;
  const failed = failedSteps(steps).length;
  const core: CoreState = !serviceUp ? (slow ? "offline" : "thinking") : failed > 0 && done ? "error" : done ? "success" : "thinking";
  const current = steps.find((step) => step.state === "running");

  return (
    <div className={`gate gate-booting${leaving ? " leaving" : ""}`} role="status" aria-live="polite" aria-label={`${PUBLIC_BRAND.name} is starting`}>
      <ParticleField state={core} className="gate-particles" />
      {/* Standing exactly on the key art's own globe (gate.css), at its size,
          so the start-up screen shows one globe rather than two. */}
      <div className="gate-core" ref={coreBox}>
        <CoreGL state={core} size={coreWidth ?? 420} />
        {/* The core's own state in colour: amber while the service is late, red on a failed check, green when all answer. */}
        <CoreHalo tone={core === "error" ? "danger" : core === "offline" ? "warn" : core === "success" ? "ok" : "think"} />
        <div className="gate-core-mark" aria-hidden="true">
          <span>{PUBLIC_BRAND.name.slice(0, 4)}</span>
          <em>{PUBLIC_BRAND.name.slice(4)}</em>
        </div>
      </div>
      <div className="gate-boot">
        <h1 className="gate-wordmark">{PUBLIC_BRAND.name}</h1>
        <p className="gate-tagline">{PUBLIC_BRAND.descriptor}</p>

        <div className={`gate-progress${done ? " done" : ""}`}>
          <div
            className="gate-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={answered}
            aria-valuetext={`${answered} of ${steps.length} checked`}
            aria-label="Start-up checks"
          >
            {/* One segment for each check, lit in the colour of what it found. */}
            {steps.map((step) => <span key={step.id} className={`gate-seg ${step.state}`} />)}
          </div>
          <div className="gate-progress-meta">
            <span>{done ? (failed > 0 ? "NEEDS ATTENTION" : "READY") : current ? `CHECKING ${current.label.toUpperCase()}` : "STARTING"}</span>
            {/* A count of answers, not a percentage: a check does not say how far through it is. */}
            <span>{answered} of {steps.length} checked</span>
          </div>
        </div>

        {slow ? (
          <p className="gate-slow" role="alert">
            <strong>The local service has not answered yet.</strong> It starts with the app, and the first launch
            after an update can take up to a minute. This keeps checking on its own - if it never comes up, close
            {PUBLIC_BRAND.name} and open it again.
          </p>
        ) : null}

        {held ? (
          <div className="gate-actions" role="alert">
            <p>{failed === 1 ? "One check did not answer." : `${failed} checks did not answer.`} The rest of the app still opens.</p>
            <button type="button" className="gate-primary" disabled={retrying} onClick={() => void retry()}>{retrying ? "Trying again…" : "Try again"}</button>
            <button type="button" className="gate-secondary" disabled={retrying} onClick={() => void leave()}>Continue without {failed === 1 ? "it" : "them"}</button>
          </div>
        ) : null}

        <ul className={`gate-steps${held ? " held" : ""}`}>
          {steps.map((step) => (
            <li key={step.id} className={`gate-step ${step.state}`}>
              <StepIcon state={step.state} />
              <span className="gate-step-label">{step.label}</span>
              <span className="gate-step-detail" title={step.detail}><span className="sr-only">{stateWords[step.state]}. </span>{step.detail || stateWords[step.state]}</span>
            </li>
          ))}
        </ul>

        <p className="gate-foot">
          <span className="gate-dot" aria-hidden="true" />
          Runs entirely on this machine{version ? ` · v${version}` : ""}
        </p>
      </div>
    </div>
  );
}
