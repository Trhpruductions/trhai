"use client";

import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";

// Pieces the Business and Growth screens share: a figure tile, a row of things to ask AETHQORIN, and the empty
// state that says what to do instead of showing a blank.

export function Tile({ label, value, sub, tone, children }: {
  label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "danger" | "accent"; children?: ReactNode;
}) {
  return (
    <div className={`os-dash-tile${tone ? ` ${tone}` : ""}`}>
      <span className="os-label">{label}</span>
      <strong className="os-dash-figure os-mono">{value}</strong>
      {sub ? <span className="os-dash-sub os-faint">{sub}</span> : null}
      {children}
    </div>
  );
}

/** Things worth saying to AETHQORIN from here; each puts the words in the chat and sends them. */
export function AskChips({ prompts, onAsk, label = "Ask AETHQORIN" }: { prompts: Array<{ label: string; text: string }>; onAsk: (text: string) => void; label?: string }) {
  return (
    <div className="os-dash-ask" role="group" aria-label={label}>
      <span className="os-label">{label}</span>
      {prompts.map((prompt) => (
        <button key={prompt.label} type="button" className="os-btn os-btn-sm" onClick={() => onAsk(prompt.text)}>
          <Icon name="plus" size={13} />{prompt.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="os-empty os-dash-empty">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}
