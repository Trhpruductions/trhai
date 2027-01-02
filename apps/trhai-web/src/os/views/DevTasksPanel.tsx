"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, sessionId } from "../../lib/api";
import { devTaskAsk, devTaskState, type ShownDevTask } from "../../lib/devTasks";
import { whenUsed } from "../../lib/conversationGroups";
import { Icon } from "../ui/Icon";
import { useAssistantState } from "../state/assistant";
import { useNav } from "../state/nav";

// The development tasks started from chat: what was asked, each step and what came of it. Everything
// here is read from the saved tasks; nothing is said that the service did not record. Answering one
// is done in the one chat box, so a button here only puts the words there.

export function DevTasksPanel() {
  const { setDraft } = useAssistantState();
  const { go } = useNav();
  const [tasks, setTasks] = useState<ShownDevTask[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const result = await apiGet<{ tasks: ShownDevTask[] }>(`/v1/dev-tasks?sessionId=${encodeURIComponent(sessionId())}`);
    if (result.ok) setTasks(result.data.tasks);
    setNow(new Date());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 4000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Nothing to show is no panel: most people have not asked for one yet.
  if (!tasks?.length) return null;
  // The newest is open until another is chosen.
  const shown = open ?? tasks[0].id;

  return (
    <section className="os-panel" aria-label="Development tasks">
      <header className="os-panel-head">
        <h3 className="os-panel-title">Development tasks</h3>
      </header>
      <div className="os-panel-body">
        <ul className="os-app-list">
          {tasks.map((task) => {
            const state = devTaskState(task);
            const ask = devTaskAsk(task, tasks);
            return (
              <li key={task.id} className="os-app">
                <div className="os-app-head">
                  {/* The head is a three-column grid: dot, names, chip. */}
                  <span className={`os-dot ${state.tone === "accent" ? "ok live" : state.tone}`} aria-hidden="true" />
                  <div className="os-app-names">
                    <strong>{task.goal}</strong>
                    <span className="os-mono os-faint">{task.project} · {whenUsed(task.updatedAt, now)}</span>
                  </div>
                  <span className={`os-chip ${state.tone}`}>{state.words}</span>
                </div>
                <div className="os-app-actions">
                  <button type="button" className="os-btn os-btn-sm os-btn-ghost" aria-expanded={shown === task.id} onClick={() => setOpen(shown === task.id ? "" : task.id)}>
                    <Icon name="grid" size={14} />Steps
                  </button>
                  {ask ? (
                    <button type="button" className="os-btn os-btn-sm" onClick={() => { setDraft(ask.say); go("chat"); }}>
                      <Icon name="pencil" size={14} />{ask.label}
                    </button>
                  ) : null}
                </div>
                {shown === task.id ? (
                  <ol className="os-dev-steps">
                    {task.steps.map((step) => (
                      <li key={step.id}>
                        <span>{step.title}</span> <span className="os-faint os-small">{step.state}</span>
                        {step.files?.length ? <p className="os-mono os-faint os-small">{step.files.join(", ")}</p> : null}
                        {step.result ? <pre className="os-cmd-out">{step.result}</pre> : null}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
