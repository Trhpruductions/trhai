"use client";

// What AETHQORIN may do on this PC, in one place: the machine-access switch, what it
// stops to ask about, and what the levels mean. The switch is the same one as on the
// Tools page; nothing here loosens a rule.

import { useCallback, useEffect, useState } from "react";
import { CommandAccess } from "../../components/CommandAccess";
import { apiGet } from "../../lib/api";
import { countByLevel, levels, type ToolEntry } from "../../lib/toolCenter";
import { Waiting } from "../ui/Waiting";
import { useNav } from "../state/nav";

export function PermissionsPanel() {
  const { go } = useNav();
  const [tools, setTools] = useState<ToolEntry[] | null>(null);
  const load = useCallback(async () => {
    const result = await apiGet<{ tools: ToolEntry[] }>("/v1/tools");
    if (result.ok) setTools(result.data.tools);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
  useEffect(() => { void load(); }, [load]);

  const asks = tools?.filter((tool) => tool.asksFirst) ?? [];
  const counts = tools ? countByLevel(tools) : null;

  return (
    <>
      <CommandAccess onChange={() => void load()} />

      <section className="os-panel" aria-label="Asks you first">
        <header className="os-panel-head">
          <h3 className="os-panel-title">Asks you first</h3>
          {tools ? <span className="os-chip violet">{asks.length}</span> : null}
        </header>
        <div className="os-panel-body os-stack">
          <p className="os-faint os-small">Before any of these, AETHQORIN stops and waits for your yes, in the conversation where you asked.</p>
          {!tools ? <Waiting className="os-small">Reading the list…</Waiting> : (
            <ul className="os-asks">{asks.map((tool) => <li key={tool.name} title={tool.summary}>{tool.title}</li>)}</ul>
          )}
        </div>
      </section>

      <section className="os-panel" aria-label="Permission levels">
        <header className="os-panel-head">
          <h3 className="os-panel-title">Levels</h3>
          <button type="button" className="os-btn os-btn-sm" onClick={() => go("tools")}>Every tool</button>
        </header>
        <div className="os-panel-body">
          <ul className="os-level-list">
            {([1, 2, 3, 4] as const).map((key) => (
              <li key={key}>
                <span className={`os-chip ${levels[key].tone}`}>{levels[key].label}</span>
                <p className="os-small">{levels[key].meaning}</p>
                {counts ? <span className="os-mono os-faint">{counts[key] ?? 0}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
