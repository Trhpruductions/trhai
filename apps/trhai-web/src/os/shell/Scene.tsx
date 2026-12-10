"use client";

import { useEffect, useRef } from "react";
import { activeStage, stages } from "../../components/corePresence";
import { useElementWidth } from "../../hooks/useElementWidth";
import { Icon } from "../ui/Icon";
import { coreWords } from "../core/coreWords";
import { CoreCanvas } from "../home/Stage";
import { useAssistantState } from "../state/assistant";
import "./scene.css";

// The core's own scene. While AETHQORIN is really working with tools, the core comes forward and
// everything it is doing is shown around it: the steps (from the tools that really started), the web
// pages a search found and the one being read, and the reply as it is written. The top bar and the
// message box stay where they are. Esc or Minimize puts it away for the rest of that turn.

export function Scene() {
  const { core, status, steps, found, messages, lastAsked, lastReply, replyFromThisRun, busy, stop, scene } = useAssistantState();
  const box = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(box);

  // Esc puts the scene away (before the shell's own Esc, which would stop the request).
  useEffect(() => {
    if (!scene.visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target instanceof HTMLTextAreaElement)) {
        event.stopImmediatePropagation();
        scene.minimize();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [scene]);

  if (!scene.visible) return null;

  const words = coreWords(core);
  const stageNow = activeStage(core, messages.length > 0);
  const detail = status.state === "executing" ? `${status.tool.replace(/_/g, " ")}${status.stage ? ` · ${status.stage}` : ""}`
    : status.state === "thinking" ? (status.stage ?? "Working out the next step")
      : status.state === "success" ? "Finished" : "";
  const reply = replyFromThisRun && lastReply ? lastReply.text.replace(/[*_`#>]/g, "").trim() : "";

  return (
    <section className={`os-scene ${words.tone}`} aria-label="AETHQORIN is working">
      <header className="os-scene-bar">
        <span className="os-label">AETHQORIN · working</span>
        <span className="os-scene-actions">
          {busy ? (
            <button type="button" className="os-btn os-btn-sm" onClick={stop}><Icon name="stop" size={14} />Stop</button>
          ) : null}
          <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={scene.minimize}>
            <Icon name="close" size={14} />Minimize <kbd className="os-kbd">Esc</kbd>
          </button>
        </span>
      </header>

      <div className="os-scene-grid">
        <aside className="os-scene-side" aria-label="What AETHQORIN is doing">
          <h2 className="os-label">What I&apos;m doing</h2>
          <ol className="os-scene-steps" aria-live="polite">
            {steps.map((step) => (
              <li key={step.id} className={step.state}>
                <span className={`os-dot ${step.state === "running" ? "accent live" : "ok"}`} aria-hidden="true" />
                <span>{step.label}{step.state === "running" ? "…" : ""}</span>
                <span className="os-faint os-small">{step.state === "running" ? "now" : "done"}</span>
              </li>
            ))}
          </ol>
        </aside>

        <div className="os-scene-center">
          <div className="os-scene-core" ref={box}>
            <CoreCanvas size={width ? Math.round(width) : 300} />
          </div>
          <h1 className={`os-state-word ${words.tone}`}>{words.word}</h1>
          <p className="os-state-detail" aria-live="polite">{detail}</p>
          <ol className="os-stages" aria-label="Progress">
            {stages.map((stage) => (
              <li key={stage} className={stage === stageNow ? "active" : ""} aria-current={stage === stageNow ? "step" : undefined}>
                {stage.charAt(0) + stage.slice(1).toLowerCase()}
              </li>
            ))}
          </ol>
        </div>

        <aside className="os-scene-side" aria-label="Web pages found">
          <h2 className="os-label">Found on the web</h2>
          {found.sources.length === 0 ? (
            <p className="os-faint os-small">Nothing from the web this turn.</p>
          ) : (
            <ul className="os-scene-sources">
              {found.sources.map((source) => (
                <li key={source.url} className={source.url === found.reading ? "reading" : ""}>
                  <span>{source.title}</span>
                  <span className="os-faint os-small">{source.host}{source.url === found.reading ? " · reading" : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      <footer className="os-scene-reply" aria-live="polite">
        {lastAsked ? <p className="os-scene-asked"><span className="os-label">You</span>{lastAsked.text}</p> : null}
        <p className={reply ? "" : "os-faint"}>{reply ? reply.slice(-600) : "Working on it…"}</p>
      </footer>
    </section>
  );
}
