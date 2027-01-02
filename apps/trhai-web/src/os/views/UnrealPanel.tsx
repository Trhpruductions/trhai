"use client";

// Unreal Editor: whether the AETHQORIN Bridge plugin is asking for work, and one look at a time at
// what the editor has open. The looks change nothing. The switch lets the app make changes when
// asked in chat, each one after a yes; it is off until it is turned on here.

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../../lib/api";
import { Waiting } from "../ui/Waiting";

type Status = { connected: boolean; servesPlugin: boolean; changesAllowed?: boolean; takesChanges?: boolean };
type Outcome = { ok: true; text: string } | { ok: false; reason: string };

const looks = [
  ["editor_status", "Project and editor"], ["world_summary", "Level"], ["selection", "Selection"],
  ["selected_actor", "Selected actor"], ["selected_asset", "Selected asset"], ["blueprint_summary", "Blueprint"]
] as const;

export function UnrealPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [found, setFound] = useState<{ label: string; outcome: Outcome } | null>(null);

  const read = useCallback(async () => {
    const result = await apiGet<Status>("/v1/unreal/status");
    if (result.ok) { setStatus(result.data); setRefused(null); } else setRefused(result.reason);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read() sets state only after its request returns
    void read();
    const timer = window.setInterval(() => { if (!document.hidden) void read(); }, 5000);
    return () => window.clearInterval(timer);
  }, [read]);

  const [switching, setSwitching] = useState<string | null>(null);
  const allow = async (allowed: boolean) => {
    setSwitching("Saving…");
    const result = await apiPost<{ changesAllowed: boolean }>("/v1/unreal/changes", { allowed });
    setSwitching(result.ok ? null : result.reason);
    void read();
  };

  const look = async (scope: string, label: string) => {
    setAsking(scope);
    const result = await apiPost<Outcome>("/v1/unreal/inspect", { scope });
    setAsking(null);
    setFound({ label, outcome: result.ok ? result.data : { ok: false, reason: result.reason } });
    void read();
  };

  return (
    <section className="os-panel" aria-label="Unreal Editor">
      <header className="os-panel-head">
        <h3 className="os-panel-title">Unreal Editor</h3>
        <span className="os-chip">{status?.changesAllowed ? "Changes on" : "Read only"}</span>
        {status ? <span className={`os-chip ${status.connected ? "ok" : ""}`}>{status.connected ? "Connected" : "Not connected"}</span> : null}
      </header>
      <div className="os-panel-body os-stack">
        {refused && !status ? <p className="os-faint os-small">{refused}</p> : !status ? <Waiting className="os-small">Asking about the editor…</Waiting> : status.connected ? null : (
          <p className="os-faint os-small">
            {status.servesPlugin
              ? "Open your project in Unreal Editor with the AETHQORIN Bridge plugin enabled. It connects by itself."
              : "The plugin talks to AETHQORIN on port 4000, and this copy is not the one there."}
          </p>
        )}
        {status ? (
          <div className="os-keys-switch">
            <span>
              <strong>Let it make changes</strong>
              <span className="os-small os-dim" id="unreal-changes-note">
                Ask in chat, like &quot;add a cube to the level&quot;. Each change waits for your yes, and nothing is saved until you save.
              </span>
            </span>
            <button type="button" role="switch" className="os-switch" aria-checked={status.changesAllowed === true} aria-label="Let it make changes"
              aria-describedby="unreal-changes-note" disabled={switching === "Saving…"} onClick={() => void allow(status.changesAllowed !== true)}>
              <span className="os-switch-knob" />
            </button>
          </div>
        ) : null}
        {switching && switching !== "Saving…" ? <p className="os-small os-warn-text" role="alert">{switching}</p> : null}
        {status?.changesAllowed && status.connected && status.takesChanges === false
          ? <p className="os-small os-warn-text">The plugin in your project can only read. Copy the newer one into the project and open it again.</p>
          : null}
        <div className="os-unreal-looks">
          {looks.map(([scope, label]) => (
            <button key={scope} type="button" className="os-btn os-btn-sm" disabled={asking !== null || !status} onClick={() => void look(scope, label)}>
              {asking === scope ? "Reading…" : label}
            </button>
          ))}
        </div>
        {found ? (
          <div aria-live="polite">
            <span className="os-label">{found.label}</span>
            {found.outcome.ok
              ? <pre className="os-cmd-out">{found.outcome.text}</pre>
              : <p className="os-small os-warn-text">{found.outcome.reason}</p>}
          </div>
        ) : null}
      </div>
    </section>
  );
}
