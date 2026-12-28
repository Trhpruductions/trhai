"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../../lib/api";
import { formatBytes } from "../../lib/files";
import { idleWords, modelRecordWords, reachWords, windowWords, type LoadedModel, type Listening, type ModelRecord } from "../../lib/systemMonitor";
import { Icon } from "../ui/Icon";
import { Trend, type TrendTone } from "../ui/Trend";
import { ViewFrame } from "../ui/ViewFrame";
import { useHealth } from "../state/health";
import { useNotify } from "../state/notify";
import { formatUptime, percent, useSystem, type Reading } from "../state/system";
import { pollDue, windowInFront } from "../../lib/frameRate";
import "../home/home.css";
import "./views.css";
import { Waiting } from "../ui/Waiting";

// This machine, measured live, and the parts of AETHQORIN that run on it: every
// reading is taken when it is shown, and one that cannot be taken says why
// instead of showing a number. The model AETHQORIN's engine is holding in memory
// is listed with the window it was given - and can be let go, to give a game
// or a stream its graphics memory back.

type Runtime = {
  service: { pid: number; node: string; startedAt: string; uptimeSeconds: number; rssBytes: number; heapUsedBytes: number; listening: Listening };
  engine: {
    baseUrl: string; reachable: boolean; version: string | null; loaded: LoadedModel[];
    installed: Array<{ name: string; sizeBytes: number }>;
    idleUnloadSeconds: number;
    /** Why the engine is not running, when the service knows. */
    reason: string | null;
  };
  stores: { failing: Array<{ store: string; error: string; at: string }>; locked: string[] };
};

type Operations = {
  rows: Array<{ id: string; label: string; group: string; status: "ok" | "warn" | "fail"; detail: string; fix?: string }>;
  summary: { ready: number; total: number; failing: number; warnings: number };
};

/** One resource: its reading now, and its last two minutes - or, for one with no history kept, how full it is. */
function ResourceCard({ title, reading, values, tone, facts }: {
  title: string; reading: Reading | null | undefined; values: Array<number | null> | null; tone: TrendTone; facts: Array<string | null | undefined>;
}) {
  const unavailable = reading?.unavailable ?? null;
  const fraction = reading?.fraction ?? null;
  return (
    <section className="os-panel os-resource" aria-label={title}>
      <header className="os-panel-head">
        <h3 className="os-panel-title">{title}</h3>
        <span className="os-resource-value os-mono">{reading ? (unavailable ? "—" : percent(reading.fraction)) : "…"}</span>
      </header>
      <div className="os-panel-body os-stack">
        {values ? <Trend values={values} height={56} tone={tone} label={`${title}, the last two minutes`} />
          : fraction !== null && !unavailable ? (
            <div className={`os-meter os-resource-meter${fraction > 0.9 ? " danger" : fraction > 0.75 ? " warn" : ""}`} role="meter"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label={`${title} used`}>
              <span style={{ width: `${Math.round(fraction * 100)}%` }} />
            </div>
          ) : null}
        {unavailable ? <p className="os-faint os-small">{unavailable}</p> : null}
        <ul className="os-resource-facts">
          {[reading?.detail, ...facts].filter((fact): fact is string => Boolean(fact)).map((fact) => <li key={fact}>{fact}</li>)}
        </ul>
      </div>
    </section>
  );
}

export function SystemView() {
  const { telemetry, history, modelName } = useSystem();
  const { rows, health } = useHealth();
  const { notify } = useNotify();
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [operations, setOperations] = useState<Operations | null>(null);
  const [records, setRecords] = useState<ModelRecord[] | null>(null);
  const [unloading, setUnloading] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [result, ops, usage] = await Promise.all([
      apiGet<Runtime>("/v1/system/runtime"), apiGet<Operations>("/v1/system/operations"), apiGet<{ models: ModelRecord[] }>("/v1/models/usage")
    ]);
    if (result.ok) setRuntime(result.data);
    if (ops.ok) setOperations(ops.data);
    if (usage.ok) setRecords(usage.data.models);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
    // Behind another program, every backgroundPollMs rather than every five seconds (frameRate.ts).
    let lastAt = Date.now();
    const timer = window.setInterval(() => {
      if (document.hidden || !pollDue(lastAt, Date.now(), 5000, windowInFront())) return;
      lastAt = Date.now();
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const unload = async (name: string) => {
    setUnloading(name);
    const result = await apiPost<{ unloaded: string }>("/v1/system/models/unload", { name });
    setUnloading(null);
    if (result.ok) notify({ level: "success", title: `${name} let go`, body: "Its memory is free. The next request that needs it loads it again.", source: "SYSTEM" });
    else notify({ level: "error", title: `Could not unload ${name}`, body: result.reason, source: "SYSTEM" });
    void load();
  };

  const gpu = telemetry?.gpu;
  const reach = reachWords(runtime?.service.listening ?? null);

  return (
    <ViewFrame
      id="system"
      actions={(
        <>
          {telemetry ? <span className="os-chip">Up {formatUptime(telemetry.uptimeSeconds)}</span> : null}
          <span className={`os-chip ${modelName ? "ok" : "warn"}`}>{modelName ? `Model: ${modelName}` : "No model answering"}</span>
        </>
      )}
    >
      <div className="os-resources">
        <ResourceCard title="Processor" reading={telemetry?.cpu} values={history.cpu} tone="accent"
          facts={[telemetry ? `${telemetry.cpu.cores} cores${telemetry.cpu.speedMhz ? ` · ${(telemetry.cpu.speedMhz / 1000).toFixed(2)} GHz` : ""}` : null, telemetry?.cpu.model]} />
        <ResourceCard title="Memory" reading={telemetry?.memory} values={history.memory} tone="violet" facts={[]} />
        <ResourceCard title="Graphics" reading={gpu} values={history.gpu} tone="ok"
          facts={[
            gpu?.name,
            gpu?.vram && !gpu.vram.unavailable ? `Video memory ${percent(gpu.vram.fraction)} · ${gpu.vram.detail}` : null,
            [gpu?.temperatureC != null ? `${gpu.temperatureC} °C` : null, gpu?.clockMhz != null ? `${gpu.clockMhz} MHz` : null, gpu?.powerWatts != null ? `${gpu.powerWatts} W` : null]
              .filter(Boolean).join(" · ") || null
          ]} />
        <ResourceCard title="Disk" reading={telemetry?.disk} values={null} tone="warn" facts={[]} />
      </div>

      <div className="os-tasks-layout">
        <div className="os-tasks-main">
          <section className="os-panel" aria-label="Everything AETHQORIN needs">
            <header className="os-panel-head">
              <h3 className="os-panel-title">Everything AETHQORIN needs</h3>
              {operations ? (
                <span className={`os-chip ${operations.summary.failing > 0 ? "danger" : operations.summary.warnings > 0 ? "warn" : "ok"}`}>
                  {operations.summary.ready} of {operations.summary.total} ready
                </span>
              ) : null}
            </header>
            <div className="os-panel-body">
              {operations === null ? <Waiting>Checking every part…</Waiting> : (
                <ul className="os-ops">
                  {operations.rows.map((row) => (
                    <li key={row.id} className={row.status}>
                      <span className={`os-dot ${row.status === "ok" ? "ok" : row.status === "warn" ? "warn" : "danger"}`} aria-hidden="true" />
                      <div>
                        <strong>{row.label}</strong> <span className="os-faint os-small">{row.group}</span>
                        <p className="os-small">{row.detail}</p>
                        {row.fix ? <p className="os-small os-ops-fix">{row.fix}</p> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="os-panel" aria-label="Models in memory">
            <header className="os-panel-head">
              <h3 className="os-panel-title">Models in memory</h3>
              {runtime ? (
                <span className={`os-chip ${runtime.engine.reachable ? "ok" : "danger"}`}>
                  {runtime.engine.reachable ? `llama.cpp${runtime.engine.version ? ` ${runtime.engine.version}` : ""}` : "Model engine not answering"}
                </span>
              ) : null}
            </header>
            <div className="os-panel-body os-stack">
              {runtime === null ? <Waiting>Asking the model engine…</Waiting>
                : !runtime.engine.reachable ? <p className="os-faint os-small">{runtime.engine.reason ?? `Nothing answered at ${runtime.engine.baseUrl}. Start AETHQORIN again, and it can think again.`}</p>
                  : runtime.engine.loaded.length === 0 ? <p className="os-faint os-small">None. A model loads when AETHQORIN next needs one, and is {idleWords(runtime.engine.idleUnloadSeconds)}.</p>
                    : (
                      <ul className="os-models">
                        {runtime.engine.loaded.map((model) => (
                          <li key={model.name}>
                            <div className="os-models-text">
                              <strong className="os-mono">{model.name}</strong>
                              <span className="os-faint os-small">{[formatBytes(model.sizeBytes), windowWords(model), idleWords(runtime.engine.idleUnloadSeconds)].filter(Boolean).join(" · ")}</span>
                            </div>
                            <button type="button" className="os-btn os-btn-sm" disabled={unloading !== null} onClick={() => void unload(model.name)}>
                              <Icon name="stop" size={13} />{unloading === model.name ? "Letting go…" : "Unload"}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
              {runtime?.engine.installed.length ? (
                <details className="os-models-installed">
                  <summary>Installed · {runtime.engine.installed.length}</summary>
                  <ul>
                    {runtime.engine.installed.map((model) => (
                      <li key={model.name}><span className="os-mono">{model.name}</span><span className="os-faint">{formatBytes(model.sizeBytes)}</span></li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </section>

          <section className="os-panel" aria-label="How each model has done">
            <header className="os-panel-head">
              <h3 className="os-panel-title">How each model has done</h3>
              {records?.length ? <span className="os-chip">{records.length} {records.length === 1 ? "model" : "models"}</span> : null}
            </header>
            <div className="os-panel-body os-stack">
              {records === null ? <Waiting>Reading…</Waiting>
                : records.length === 0 ? <p className="os-faint os-small">Nothing yet. Each model&rsquo;s record starts the first time it answers here.</p>
                  : (
                    <ul className="os-models">
                      {records.map((record) => {
                        const words = modelRecordWords(record);
                        return (
                          <li key={record.name}>
                            <div className="os-models-text">
                              <strong className="os-mono">{record.name}</strong>
                              {words.facts.length ? <span className="os-faint os-small">{words.facts.join(" · ")}</span> : null}
                            </div>
                            <span className={`os-chip ${words.tone}`}>{words.headline}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
              <p className="os-faint os-small">Measured on this PC: counts since each model was first used here, times from its latest 50 replies and loads. Counts and times only - nothing that was asked or answered is kept.</p>
            </div>
          </section>

          <section className="os-panel" aria-label="AETHQORIN's service">
            <header className="os-panel-head"><h3 className="os-panel-title">AETHQORIN&rsquo;s service</h3></header>
            <div className="os-panel-body os-stack">
              {runtime === null ? <Waiting>Reading…</Waiting> : (
                <>
                  <dl className="os-kv">
                    <div><dt>Running for</dt><dd className="os-mono">{formatUptime(runtime.service.uptimeSeconds)}</dd></div>
                    <div><dt>Memory</dt><dd className="os-mono">{formatBytes(runtime.service.rssBytes)}</dd></div>
                    <div><dt>Node</dt><dd className="os-mono">{runtime.service.node}</dd></div>
                    <div><dt>Process</dt><dd className="os-mono">{runtime.service.pid}</dd></div>
                  </dl>
                  <p className={`os-small ${reach.fromNetwork ? "os-warn-text" : "os-faint"}`}>{reach.text}</p>
                  {runtime.stores.failing.length ? (
                    <p className="os-task-alert" role="alert">
                      <Icon name="alert" size={14} />
                      Not saving: {runtime.stores.failing.map((entry) => `${entry.store} (${entry.error})`).join("; ")}. Changes there would be lost on a restart.
                    </p>
                  ) : <p className="os-faint os-small">Every store is saving normally.</p>}
                  {runtime.stores.locked.length ? <p className="os-task-alert"><Icon name="alert" size={14} />Locked and unreadable: {runtime.stores.locked.join(", ")}.</p> : null}
                </>
              )}
            </div>
          </section>
        </div>
        <aside className="os-tasks-side">
          <section className="os-panel" aria-label="Health checks">
            <header className="os-panel-head">
              <h3 className="os-panel-title">Health checks</h3>
              {health ? <span className={`os-chip ${health.passed === health.total ? "ok" : "warn"}`}>{health.passed} of {health.total} passing</span> : null}
            </header>
            <div className="os-panel-body">
              <ul className="os-health-rows">
                {rows.map((row) => (
                  <li key={row.label}>
                    <span className={`os-dot ${row.ok === null ? "" : row.ok ? "ok" : "warn"}`} aria-hidden="true" />
                    <span>{row.label}</span>
                    <span className="os-faint os-mono">{row.state}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </aside>
      </div>
    </ViewFrame>
  );
}
