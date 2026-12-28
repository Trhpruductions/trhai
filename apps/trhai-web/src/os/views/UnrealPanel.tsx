"use client";

// Unreal Editor, read only: whether the AETHQORIN Bridge plugin is asking for work, and one look at
// a time at what the editor has open. Nothing here can change the project.

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../../lib/api";
import { Waiting } from "../ui/Waiting";

type Status = { connected: boolean; servesPlugin: boolean };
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
        <span className="os-chip">Read only</span>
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
