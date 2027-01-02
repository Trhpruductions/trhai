"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../ui/Icon";
import { Trend } from "../ui/Trend";
import { useSystem, formatRate, formatUptime, percent } from "../state/system";
import { useActivity, useLevels, useVoice } from "../state/assistant";
import { useHealth } from "../state/health";
import { useNav } from "../state/nav";
import { normalisedToPeak } from "../../lib/telemetryHistory";
import {
  ago, between, finishedTone, finishedWords, formatDuration, taskTitle, toolLabel, toolTally, type FinishedTask
} from "../../lib/taskCenter";
import { earlierRows, type ActivityEntry as RecordedEntry } from "../../lib/activity";
import { apiGet, sessionId } from "../../lib/api";
import type { CalendarEvent } from "@ascend/shared";
import { pausedCount, upcomingRows } from "../../lib/upcoming";
import { levelWord, loadLevel, temperatureLevel, type VitalLevel } from "../../lib/vitals";
import type { WidgetId } from "./layout";

// The Home widgets. Every number is a reading the API returned; a reading that
// could not be taken shows a dash and says why, never a plausible figure.

export const widgetTitles: Record<WidgetId, string> = {
  vitals: "System vitals",
  health: "Health",
  modules: "Modules",
  activity: "Live activity",
  tasks: "Tasks",
  upcoming: "Upcoming",
  voice: "Voice"
};

function Reading({ label, value, values, tone, note, level }: {
  label: string; value: string; values?: Array<number | null>; tone?: "accent" | "violet" | "ok" | "warn"; note?: string | null; level?: VitalLevel | null;
}) {
  const word = levelWord(level ?? null);
  return (
    <div className={`os-reading${word ? ` ${level}` : ""}`}>
      <div className="os-reading-head">
        <span className="os-label">{label}</span>
        <span className="os-reading-value os-mono">{word ? <em>{word}</em> : null}{value}</span>
      </div>
      {values ? <Trend values={values} height={30} tone={tone} label={label} /> : null}
      {note ? <span className="os-reading-note">{note}</span> : null}
    </div>
  );
}

export function VitalsWidget({ expanded }: { expanded: boolean }) {
  const { telemetry, history } = useSystem();
  const gpu = telemetry?.gpu;
  return (
    <div className="os-readings">
      <Reading label="Processor" value={percent(telemetry?.cpu.fraction)} level={loadLevel(telemetry?.cpu.fraction)} values={history.cpu} note={telemetry?.cpu.unavailable} />
      <Reading label="Memory" value={percent(telemetry?.memory.fraction)} level={loadLevel(telemetry?.memory.fraction)} values={history.memory} tone="violet" note={telemetry?.memory.unavailable} />
      <Reading label="Graphics" value={percent(gpu?.fraction)} level={loadLevel(gpu?.fraction)} values={history.gpu} tone="ok" note={gpu?.unavailable} />
      <Reading
        label="Network"
        value={telemetry?.network ? formatRate(telemetry.network.receivedBytesPerSecond, telemetry.network.sentBytesPerSecond) : "—"}
        values={normalisedToPeak(history.network)}
        tone="warn"
      />
      <Reading label="Disk space" value={percent(telemetry?.disk.fraction)} level={loadLevel(telemetry?.disk.fraction)} note={telemetry?.disk.unavailable} />
      {telemetry ? (
        <div className="os-vitals-line os-mono">
          <span className={temperatureLevel(gpu?.temperatureC) ?? ""}>
            GPU {gpu?.temperatureC != null ? `${Math.round(gpu.temperatureC)} °C` : "temperature unavailable"}
            {levelWord(temperatureLevel(gpu?.temperatureC)) ? ` · ${levelWord(temperatureLevel(gpu?.temperatureC))}` : ""}
          </span>
          <span>Up {formatUptime(telemetry.uptimeSeconds)}</span>
        </div>
      ) : null}
      {expanded ? (
        <dl className="os-kv">
          <div><dt>GPU power</dt><dd className="os-mono">{gpu?.powerWatts != null ? `${Math.round(gpu.powerWatts)} W` : "—"}</dd></div>
          <div><dt>Video memory</dt><dd className="os-mono">{gpu?.vram?.detail || "—"}</dd></div>
          <div><dt>Disk</dt><dd className="os-mono">{telemetry?.disk.detail || "—"}</dd></div>
          <div><dt>Processor temperature</dt><dd className="os-mono">Not read on this PC</dd></div>
        </dl>
      ) : null}
    </div>
  );
}

export function HealthWidget({ expanded }: { expanded: boolean }) {
  const { rows, health } = useHealth();
  const { checkedAt, refresh, recheckTranscription } = useSystem();
  const { speech } = useVoice();
  const [checking, setChecking] = useState(false);
  const checkAgain = () => {
    setChecking(true);
    speech.recheck();
    void Promise.all([refresh(), recheckTranscription()]).finally(() => setChecking(false));
  };
  const stability = health ? Math.round((health.passed / health.total) * 100) : null;
  const circumference = 2 * Math.PI * 26;
  return (
    <div className="os-health">
      <div className="os-health-ring" role="img" aria-label={stability === null ? "Checking" : `${stability}% of checks passing`}>
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle className="os-ring-track" cx="32" cy="32" r="26" />
          <circle
            className={`os-ring-live${stability !== null && stability < 100 ? " warn" : ""}`}
            cx="32" cy="32" r="26"
            strokeDasharray={circumference}
            strokeDashoffset={(1 - (stability ?? 0) / 100) * circumference}
          />
        </svg>
        <span className="os-mono">{stability === null ? "…" : `${stability}%`}</span>
      </div>
      <ul className="os-health-rows">
        {(expanded ? rows : rows.slice(0, 4)).map((row) => (
          <li key={row.label}>
            <span className={`os-dot ${row.ok === null ? "" : row.ok ? "ok" : "warn"}`} aria-hidden="true" />
            <span>{row.label}</span>
            <span className="os-faint os-mono">
              {row.state}
              {row.ok === false ? <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={checkAgain} disabled={checking} aria-label={`Check ${row.label} again`}>{checking ? "Checking…" : "Retry"}</button> : null}
            </span>
          </li>
        ))}
      </ul>
      <div className="os-health-foot">
        <span>{checkedAt ? `Last answer ${new Date(checkedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "No answer yet"}</span>
        <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={checkAgain} disabled={checking}>{checking ? "Checking…" : "Check again"}</button>
      </div>
    </div>
  );
}

export function ModulesWidget({ expanded }: { expanded: boolean }) {
  const { modules } = useHealth();
  const { go } = useNav();
  const tone = { online: "ok", standby: "accent", offline: "", checking: "" } as const;
  const ready = modules.filter((module) => module.state === "online" || module.state === "standby").length;
  return (
    <div className="os-modules-widget">
      <ul className="os-modules">
        {modules.map((module) => (
          <li key={module.name}>
            <button type="button" onClick={() => go(module.view)} title={`${module.detail}. Opens ${module.view === "settings" ? "Settings" : module.view[0].toUpperCase() + module.view.slice(1)}.`}>
              <span className={`os-dot ${tone[module.state]}`} aria-hidden="true" />
              <span className="os-module-name">{module.name}</span>
              <span className={`os-chip ${tone[module.state]}`}>{module.state}</span>
              {/* Why something is off is said without having to expand. */}
              {expanded || module.state === "offline" ? <span className="os-module-detail">{module.detail}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <span className="os-module-count">{modules.some((module) => module.state === "checking") ? "Checking…" : `${ready} of ${modules.length} ready`}</span>
    </div>
  );
}

/** When this window opened: the record from before it is "Earlier", and what came after is in the live list. */
const openedAt = Date.now();

/** The service's record of tools run and actions held, read once: it never holds a tool's arguments or results. */
function useRecord() {
  const [record, setRecord] = useState<{ entries: RecordedEntry[]; titles: Record<string, string> }>({ entries: [], titles: {} });
  useEffect(() => {
    let gone = false;
    void Promise.all([
      apiGet<{ entries: RecordedEntry[] }>(`/v1/activity?sessionId=${encodeURIComponent(sessionId())}&limit=40`),
      apiGet<{ tools: Array<{ name: string; title: string }> }>("/v1/tools")
    ]).then(([log, tools]) => {
      if (gone || !log.ok) return;
      setRecord({ entries: log.data.entries, titles: tools.ok ? Object.fromEntries(tools.data.tools.map((tool) => [tool.name, tool.title])) : {} });
    });
    return () => { gone = true; };
  }, []);
  return record;
}

export function ActivityWidget({ expanded }: { expanded: boolean }) {
  const activity = useActivity();
  const record = useRecord();
  const earlier = earlierRows(record.entries, record.titles, openedAt, expanded ? 16 : Math.max(0, 6 - activity.length));
  if (activity.length === 0 && earlier.length === 0) {
    return (
      <div className="os-empty">
        <strong>Quiet so far</strong>
        <p>Listening, thinking, tools running and replies appear here as they happen.</p>
      </div>
    );
  }
  return (
    <>
    <ol className="os-activity">
      {activity.slice(0, expanded ? 16 : 6).map((entry) => (
        <li key={entry.id} className={entry.tone}>
          <span className="os-activity-time os-mono">{new Date(entry.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
          <span className="os-activity-source">{entry.source}</span>
          <span className="os-activity-text">{entry.text}</span>
        </li>
      ))}
    </ol>
    {earlier.length > 0 ? (
      <>
        <p className="os-label os-activity-earlier">Earlier</p>
        <ol className="os-activity">
          {earlier.map((row) => (
            <li key={row.key} className={row.tone}>
              <span className="os-activity-time os-mono">{row.when}</span>
              <span className="os-activity-source">{row.outcome}</span>
              <span className="os-activity-text">{row.text}</span>
            </li>
          ))}
        </ol>
      </>
    ) : null}
    </>
  );
}

/** The last few things it finished, each opening to what came of it. Read only while the panel is expanded. */
function RecentlyFinished() {
  const [history, setHistory] = useState<FinishedTask[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const { checkedAt } = useSystem();
  useEffect(() => {
    let stale = false;
    const read = async () => {
      const result = await apiGet<{ history: FinishedTask[] }>(`/v1/agent-tasks/history?sessionId=${encodeURIComponent(sessionId())}`);
      if (!stale && result.ok) setHistory(result.data.history.slice(0, 5));
    };
    void read();
    const timer = window.setInterval(() => { if (!document.hidden) void read(); }, 15_000);
    return () => { stale = true; window.clearInterval(timer); };
  }, []);
  if (history === null) return <p className="os-faint os-small">Reading what has finished…</p>;
  if (history.length === 0) return <p className="os-faint os-small">Nothing has finished yet.</p>;
  const now = new Date(checkedAt ?? 0);
  return (
    <ul className="os-recent-tasks" aria-label="Recently finished">
      {history.map((task) => {
        const open = openId === task.id;
        const took = between(task.startedAt, task.finishedAt);
        return (
          <li key={task.id}>
            <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : task.id)}>
              <span className={`os-chip ${finishedTone[task.status]}`}>{finishedWords[task.status]}</span>
              <span className="os-recent-title">{taskTitle(task.request, 80)}</span>
              <span className="os-recent-meta">{[took !== null ? formatDuration(took) : "", checkedAt ? ago(task.finishedAt, now) : ""].filter(Boolean).join(" · ")}</span>
            </button>
            {open ? (
              <div className="os-recent-detail">
                {task.error ? <p className="os-warn-text">{task.error}</p> : null}
                <p>{task.result ? taskTitle(task.result, 400) : "No written answer was kept."}</p>
                <p className="os-faint">
                  {toolTally(task.toolsUsed).map((tool) => `${toolLabel(tool.name)}${tool.count > 1 ? ` ×${tool.count}` : ""}`).join(", ") || "Answered without running a tool."}
                </p>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function TasksWidget({ expanded }: { expanded: boolean }) {
  const { tasks, agentTasks } = useSystem();
  const { go } = useNav();
  const open = tasks?.filter((task) => !task.done) ?? [];
  const done = tasks?.filter((task) => task.done).length ?? 0;
  // Running is what the API measures. A task left "executing" by a restart
  // stopped long ago, and counting it here showed work that was not happening.
  const running = agentTasks?.filter((task) => task.running).length ?? 0;
  const failed = agentTasks?.filter((task) => task.status === "failed").length ?? 0;
  // Never ran or was stopped, which is not the same as failing; one still being worked on is neither.
  const blocked = agentTasks?.filter((task) => task.status === "blocked" && !task.running).length ?? 0;
  const succeeded = agentTasks?.filter((task) => task.status === "succeeded").length ?? 0;
  return (
    <div className="os-tasks-widget">
      <div className="os-counts">
        <div><strong className="os-mono">{open.length}</strong><span>To do</span></div>
        <div><strong className="os-mono">{running}</strong><span>Running</span></div>
        <div><strong className="os-mono">{done + succeeded}</strong><span>Done</span></div>
        <div className={failed ? "warn" : ""}><strong className="os-mono">{failed}</strong><span>Failed</span></div>
        <div className={blocked ? "warn" : ""}><strong className="os-mono">{blocked}</strong><span>Blocked</span></div>
      </div>
      {open.length > 0 ? (
        <ul className="os-todo-peek">
          {open.slice(0, expanded ? 8 : 3).map((task) => <li key={task.id}><span className="os-dot accent" aria-hidden="true" />{task.title}</li>)}
        </ul>
      ) : <p className="os-faint os-small">No to-dos. Ask AETHQORIN to add one, or add one in Tasks.</p>}
      {expanded ? <RecentlyFinished /> : null}
      <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={() => go("tasks")}>Open Tasks<Icon name="chevronRight" size={14} /></button>
    </div>
  );
}

/** What is on the calendar: read every half a minute while the window shows, as the Tasks screen does. */
function useCalendarEvents(): CalendarEvent[] {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  useEffect(() => {
    let stale = false;
    const read = async () => {
      const result = await apiGet<{ events: CalendarEvent[] }>(`/v1/calendar?sessionId=${encodeURIComponent(sessionId())}`);
      if (!stale && result.ok) setEvents(result.data.events);
    };
    void read();
    const timer = window.setInterval(() => { if (!document.hidden) void read(); }, 30_000);
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => {
      stale = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  return events;
}

export function UpcomingWidget({ expanded }: { expanded: boolean }) {
  const { schedules, checkedAt } = useSystem();
  const { go } = useNav();
  const events = useCalendarEvents();
  // Counted from when the schedules were last read, which is every few seconds while the window shows.
  const rows = upcomingRows(schedules ?? [], checkedAt ?? 0, checkedAt ? events : []);
  const paused = pausedCount(schedules ?? []);
  const open = (
    <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={() => go("tasks")}>
      {paused > 0 ? `${paused} paused` : "All schedules"}<Icon name="chevronRight" size={14} />
    </button>
  );
  if (rows.length === 0) {
    return (
      <div className="os-empty">
        <strong>{schedules === null ? "Reading the schedules…" : "Nothing scheduled"}</strong>
        <p>Try &ldquo;remind me every day at 9 am to stretch&rdquo; in the command bar.</p>
        {paused > 0 ? open : null}
      </div>
    );
  }
  return (
    <div className="os-upcoming-widget">
      <ul className="os-upcoming">
        {rows.slice(0, expanded ? 8 : 3).map((row) => (
          <li key={row.id}>
            <span className="os-upcoming-name">{row.name}</span>
            <span className={row.tone === "warn" ? "os-upcoming-note warn" : "os-upcoming-note"}>{row.note}</span>
            <span className={`os-chip ${row.tone}`}>{row.chip}</span>
            {expanded && row.action ? <span className="os-upcoming-action">{row.action}</span> : null}
          </li>
        ))}
      </ul>
      {open}
    </div>
  );
}

function Waveform({ bars = 32 }: { bars?: number }) {
  const { level } = useLevels();
  return (
    <div className="os-wave" aria-hidden="true">
      {Array.from({ length: bars }, (_, index) => {
        const profile = Math.abs(Math.sin((index / bars) * Math.PI * 3));
        return <span key={index} style={{ height: `${Math.max(2, Math.round((0.12 + level * 0.88) * profile * 26))}px` }} />;
      })}
    </div>
  );
}

export function VoiceWidget() {
  const { mic, speech, handsFree, setHandsFree, toggleMic } = useVoice();
  const recognition = mic.supported && mic.transcriptionAvailable !== false;
  return (
    <div className="os-voice-widget">
      <Waveform />
      <ul className="os-health-rows">
        <li><span className={`os-dot ${mic.listening ? "accent live" : recognition ? "ok" : ""}`} aria-hidden="true" /><span>Recognition</span>
          <span className="os-faint os-mono">{mic.transcribing ? "transcribing" : mic.listening ? "listening" : recognition ? "ready" : "unavailable"}</span></li>
        <li><span className={`os-dot ${speech.speaking ? "accent live" : speech.enabled && speech.engine !== "none" ? "ok" : ""}`} aria-hidden="true" /><span>Output</span>
          <span className="os-faint os-mono">{speech.speaking ? "speaking" : speech.engine === "none" ? "no engine" : speech.enabled ? "on" : "muted"}</span></li>
      </ul>
      <div className="os-view-actions">
        <button type="button" className={`os-btn os-btn-sm${mic.listening ? " on" : ""}`} disabled={!mic.supported} onClick={() => void toggleMic()}>
          <Icon name="mic" size={14} />{mic.listening ? "Stop" : "Speak"}
        </button>
        <button type="button" className={`os-btn os-btn-sm${handsFree ? " on" : ""}`} disabled={!recognition} onClick={() => setHandsFree(!handsFree)}>
          <Icon name="wave" size={14} />Hands-free {handsFree ? "on" : "off"}
        </button>
      </div>
      {mic.error ? <p className="os-small os-warn-text" role="status">{mic.error}</p> : null}
    </div>
  );
}

export function widgetBody(id: WidgetId, expanded: boolean): ReactNode {
  switch (id) {
    case "vitals": return <VitalsWidget expanded={expanded} />;
    case "health": return <HealthWidget expanded={expanded} />;
    case "modules": return <ModulesWidget expanded={expanded} />;
    case "activity": return <ActivityWidget expanded={expanded} />;
    case "tasks": return <TasksWidget expanded={expanded} />;
    case "upcoming": return <UpcomingWidget expanded={expanded} />;
    case "voice": return <VoiceWidget />;
  }
}
