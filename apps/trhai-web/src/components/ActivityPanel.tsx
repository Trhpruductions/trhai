"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "../os/ui/Icon";
import { apiGet, sessionId } from "../lib/api";
import { radioTabIndex } from "../lib/focus";
import { moveRadio } from "../lib/radio";
import {
  activityFilters, activitySummary, entryDetail, entryTitle, filterActivity, groupByDay, outcomeChip,
  type ActivityEntry, type ActivityFilter
} from "../lib/activity";
import { Waiting } from "../os/ui/Waiting";

// Settings > Activity: what AETHQORIN did for you, and when (TASKS P6-3).
//
// Every tool that ran, every action held for your yes, and what you answered -
// the record a person keeps of a program they have handed their machine to. It
// holds no tool's arguments or results, so there is nothing on it that should not
// be on screen. Where this copy is the person's own, the schedules' runs are in
// it too, marked as having happened with nobody watching.

type ActivityData = { entries: ActivityEntry[]; includesSchedules: boolean; more?: boolean };

export function ActivityPanel() {
  const [data, setData] = useState<ActivityData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [readingOlder, setReadingOlder] = useState(false);

  const load = useCallback(() => apiGet<ActivityData>(`/v1/activity?sessionId=${encodeURIComponent(sessionId())}`).then((result) => {
    if (result.ok) {
      setData(result.data);
      setProblem(null);
    } else setProblem(result.reason);
  }), []);

  useEffect(() => {
    void apiGet<ActivityData>(`/v1/activity?sessionId=${encodeURIComponent(sessionId())}`).then((result) => {
      if (result.ok) setData(result.data);
      else setProblem(result.reason);
    });
    // Titles from the catalogue, so an entry reads "Read a file", not read_file. Without it the names are still readable.
    void apiGet<{ tools: Array<{ name: string; title: string }> }>("/v1/tools").then((result) => {
      if (result.ok) setTitles(Object.fromEntries(result.data.tools.map((tool) => [tool.name, tool.title])));
    });
  }, []);

  // Nothing is forgotten: past the newest 300, older actions are archived, and read a page at a time.
  const older = useCallback(() => {
    const oldest = data?.entries.at(-1)?.at;
    if (!oldest || !data) return;
    // Entries can share a millisecond: say how many at that time are already on screen.
    const shownAtBefore = data.entries.filter((entry) => entry.at === oldest).length;
    setReadingOlder(true);
    void apiGet<ActivityData>(`/v1/activity?sessionId=${encodeURIComponent(sessionId())}&before=${encodeURIComponent(oldest)}&shownAtBefore=${shownAtBefore}`).then((result) => {
      setReadingOlder(false);
      if (result.ok) setData((now) => now ? { ...now, entries: [...now.entries, ...result.data.entries], more: result.data.more } : result.data);
      else setProblem(result.reason);
    });
  }, [data]);

  const choices = activityFilters.filter((option) => option.id !== "schedules" || data?.includesSchedules);
  const shown = data ? filterActivity(data.entries, filter) : [];
  const groups = groupByDay(shown);
  const chosenIndex = choices.findIndex((option) => option.id === filter);

  return (
    <section className="os-panel">
      <header className="os-panel-head">
        <h3 className="os-panel-title">What AETHQORIN did</h3>
        <button type="button" className="os-btn os-btn-ghost os-btn-sm" onClick={() => void load()}>
          <Icon name="refresh" size={13} />Refresh
        </button>
      </header>
      <div className="os-panel-body os-stack">
        <p className="os-small os-dim">
          Each tool it ran for you, each action it held for your yes, and what you answered. Only which tool, how it went and when
          are kept - never what a tool was given or what it found. Nothing is dropped: older actions are archived, and shown here a page at a time.
          {data?.includesSchedules ? " Runs from your schedules are here too." : ""}
        </p>
        {problem ? <p className="os-task-alert"><Icon name="alert" size={14} />{problem}</p> : null}
        {data ? (
          <>
            <div className="os-choice" role="radiogroup" aria-label="Show">
              {choices.map((option, index) => (
                <button key={option.id} type="button" role="radio" aria-checked={filter === option.id} className={filter === option.id ? "on" : ""}
                  tabIndex={radioTabIndex(chosenIndex, index)}
                  onClick={() => setFilter(option.id)} onKeyDown={(event) => moveRadio(event, choices.length, index, (next) => setFilter(choices[next].id))}>
                  {option.label}<span className="os-faint"> {filterActivity(data.entries, option.id).length}</span>
                </button>
              ))}
            </div>
            <p className="os-small" aria-live="polite">{activitySummary(shown)}</p>
            {groups.map((group) => (
              <div key={group.day} className="os-stack">
                <h4 className="os-small os-dim">{group.day}</h4>
                <ul className="os-data-files" aria-label={group.day}>
                  {group.entries.map((entry, index) => {
                    const chip = outcomeChip(entry);
                    const detail = entryDetail(entry, titles);
                    return (
                      <li key={`${entry.at}-${entry.tool}-${index}`}>
                        <div className="os-data-file-text">
                          <strong>{entryTitle(entry, titles)}</strong>
                          <span className="os-faint os-small">
                            <time dateTime={entry.at}>{new Date(entry.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
                            {detail ? ` · ${detail}` : ""}
                          </span>
                        </div>
                        <span className={`os-chip ${chip.tone}`}>{chip.words}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {data.more ? (
              <button type="button" className="os-btn os-btn-ghost os-btn-sm" disabled={readingOlder} onClick={older}>
                {readingOlder ? "Reading…" : "Show older"}
              </button>
            ) : null}
          </>
        ) : !problem ? <Waiting>Reading…</Waiting> : null}
        <p className="os-faint os-small">Erasing your data under Privacy and consent removes this record too.</p>
      </div>
    </section>
  );
}
