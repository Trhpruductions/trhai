"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost, sessionId } from "../../lib/api";
import {
  dueWords, gradeChoices, ringDash, skillLevelWords,
  type DueCard, type Goal, type Grade, type GradedCard, type GrowthDashboard
} from "../../lib/dashboards";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useAssistantState } from "../state/assistant";
import { useNav } from "../state/nav";
import { AskChips, EmptyNote, Tile } from "./dashboardParts";
import "./views.css";
import "./dashboards.css";
import { Waiting, useWhenBack } from "../ui/Waiting";

// Goals, flashcards and the career log, drawn from the same records the assistant keeps for the person. A card can
// be studied and a milestone ticked right here (the same code the assistant's tools run); everything else is said
// to AETHQORIN in chat, from the prompts along the top.

const sid = () => encodeURIComponent(sessionId());
const todayText = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

function Ring({ percent, label }: { percent: number; label: string }) {
  const radius = 26;
  return (
    <svg className="os-dash-ring" viewBox="0 0 64 64" role="img" aria-label={`${label}: ${percent}% done`}>
      <circle cx="32" cy="32" r={radius} className="os-dash-ring-track" />
      <circle cx="32" cy="32" r={radius} className="os-dash-ring-fill" strokeDasharray={ringDash(percent, radius)} transform="rotate(-90 32 32)" />
      <text x="32" y="36" textAnchor="middle" className="os-dash-ring-text">{percent}%</text>
    </svg>
  );
}

function GoalCard({ goal, today, onTick, busy }: { goal: Goal; today: string; onTick: (goal: Goal, index: number, done: boolean) => void; busy: boolean }) {
  const closed = goal.status !== "active";
  return (
    <li className={`os-dash-goal${closed ? " closed" : ""}`}>
      <Ring percent={goal.status === "done" ? 100 : goal.progress} label={goal.title} />
      <div className="os-dash-goal-main">
        <div className="os-dash-goal-head">
          <strong>{goal.title}</strong>
          <span className="os-faint os-mono os-small">{goal.id}</span>
          {goal.status === "done" ? <span className="os-chip ok">Done</span> : goal.status === "dropped" ? <span className="os-chip">Dropped</span> : null}
          {goal.category ? <span className="os-chip accent">{goal.category}</span> : null}
        </div>
        {goal.why ? <p className="os-dash-why os-faint">{goal.why}</p> : null}
        {goal.targetOn && !closed ? <p className="os-faint os-small">Aiming for {goal.targetOn} - {dueWords(goal.targetOn, today)}</p> : null}
        {goal.milestones.length > 0 ? (
          <ul className="os-dash-miles">
            {goal.milestones.map((milestone, index) => (
              <li key={`${index}-${milestone.text}`}>
                <label className={milestone.done ? "done" : ""}>
                  <input type="checkbox" checked={milestone.done} disabled={busy || closed}
                    onChange={(event) => onTick(goal, index + 1, event.target.checked)} />
                  <span>{milestone.text}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : null}
        {goal.checkins.length > 0 ? (
          <p className="os-dash-checkin os-faint os-small">Last check-in {goal.checkins.at(-1)?.on}: {goal.checkins.at(-1)?.note}</p>
        ) : null}
      </div>
    </li>
  );
}

type StudyState =
  | { phase: "idle" }
  | { phase: "asking" | "revealed"; queue: DueCard[]; index: number; missed: number; graded: number }
  | { phase: "finished"; graded: number; missed: number };

function Study({ dashboard, onChanged }: { dashboard: GrowthDashboard; onChanged: () => void }) {
  const [state, setState] = useState<StudyState>({ phase: "idle" });
  const [problem, setProblem] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [last, setLast] = useState<GradedCard | null>(null);
  const [working, setWorking] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const start = useCallback(async (deck?: string) => {
    setProblem(null);
    const result = await apiGet<{ cards: Array<DueCard & { back: string }> }>(`/v1/growth/cards/due?sessionId=${sid()}${deck ? `&deck=${encodeURIComponent(deck)}` : ""}`);
    if (!result.ok) { setProblem("The cards could not be read just now."); return; }
    if (result.data.cards.length === 0) { setState({ phase: "finished", graded: 0, missed: 0 }); return; }
    setAnswers(Object.fromEntries(result.data.cards.map((card) => [card.id, card.back])));
    setLast(null);
    setState({ phase: "asking", queue: result.data.cards, index: 0, missed: 0, graded: 0 });
    window.setTimeout(() => panel.current?.focus(), 0);
  }, []);

  const card = state.phase === "asking" || state.phase === "revealed" ? state.queue[state.index] : null;

  const grade = useCallback(async (value: Grade) => {
    if ((state.phase !== "revealed") || working) return;
    const current = state.queue[state.index];
    setWorking(true);
    const result = await apiPost<{ card?: GradedCard }>(`/v1/growth/cards/${encodeURIComponent(current.id)}/grade`, { sessionId: sessionId(), grade: value });
    setWorking(false);
    if (!result.ok) { setProblem(result.reason); return; }
    setProblem(null);
    if (result.data.card) setLast(result.data.card);
    const missed = state.missed + (value === "again" ? 1 : 0);
    const queue = value === "again" ? [...state.queue, current] : state.queue;
    const graded = state.graded + 1;
    // A missed card comes round again before the end of the sitting.
    if (state.index + 1 >= queue.length) { setState({ phase: "finished", graded, missed }); onChanged(); return; }
    setState({ phase: "asking", queue, index: state.index + 1, missed, graded });
  }, [state, working, onChanged]);

  const onKey = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLButtonElement && event.key === " ") return;
    if (state.phase === "asking" && (event.key === " " || event.key === "Enter")) { event.preventDefault(); setState({ ...state, phase: "revealed" }); return; }
    if (state.phase === "revealed") {
      const choice = gradeChoices.find((entry) => entry.key === event.key);
      if (choice) { event.preventDefault(); void grade(choice.grade); }
    }
  };

  return (
    <section className="os-panel os-dash-study">
      <div className="os-panel-head">
        <h2 className="os-panel-title"><Icon name="bolt" size={14} />Flashcards</h2>
        <span className="os-faint os-small">{dashboard.dueCards > 0 ? `${dashboard.dueCards} due today` : dashboard.totalCards > 0 ? "Nothing due" : "No cards yet"}</span>
      </div>
      <div className="os-panel-body os-dash-study-body" ref={panel} tabIndex={-1} onKeyDown={onKey}>
        {problem ? <p className="os-mv-problem" role="alert">{problem}</p> : null}
        {state.phase === "idle" ? (
          dashboard.totalCards === 0 ? (
            <EmptyNote title="Make your first deck">Ask AETHQORIN to make flashcards on anything - a language, an exam, a skill - and they will be scheduled here.</EmptyNote>
          ) : dashboard.dueCards === 0 ? (
            <EmptyNote title="All caught up">{dashboard.nextDueOn ? `The next card is due ${dashboard.nextDueOn}.` : "Nothing is due."} {dashboard.masteredCards} of {dashboard.totalCards} cards are well known.</EmptyNote>
          ) : (
            <div className="os-dash-study-start">
              <p><strong>{dashboard.dueCards}</strong> {dashboard.dueCards === 1 ? "card is" : "cards are"} due. Answers you miss come back today; the ones you know come back later and later.</p>
              <button type="button" className="os-btn os-btn-primary" onClick={() => void start()}>Start studying</button>
            </div>
          )
        ) : state.phase === "finished" ? (
          <div className="os-dash-study-start">
            <p>{state.graded === 0 ? "Nothing was due." : <>Done: <strong>{state.graded}</strong> {state.graded === 1 ? "card" : "cards"} reviewed{state.missed ? `, ${state.missed} missed (they came round again)` : ", none missed"}.</>}</p>
            <button type="button" className="os-btn" onClick={() => setState({ phase: "idle" })}>Close</button>
          </div>
        ) : card ? (
          <div className="os-dash-card-wrap">
            <div className="os-dash-card-meta os-faint os-small">
              <span>{card.deck}</span>
              <span>Card {Math.min(state.index + 1, state.queue.length)} of {state.queue.length}</span>
            </div>
            <div className={`os-dash-flash${state.phase === "revealed" ? " revealed" : ""}`} aria-live="polite">
              <p className="os-dash-flash-q">{card.front}</p>
              {state.phase === "revealed" ? <p className="os-dash-flash-a">{answers[card.id]}</p> : null}
            </div>
            {state.phase === "asking" ? (
              <button type="button" className="os-btn os-btn-primary" onClick={() => setState({ ...state, phase: "revealed" })}>Show the answer <span className="os-faint os-small">(Space)</span></button>
            ) : (
              <div className="os-dash-grades" role="group" aria-label="How did you do?">
                {gradeChoices.map((choice) => (
                  <button key={choice.grade} type="button" className={`os-btn os-dash-grade ${choice.grade}`} disabled={working} onClick={() => void grade(choice.grade)}>
                    <span>{choice.label}</span>
                    <span className="os-faint os-small">{choice.hint} · {choice.key}</span>
                  </button>
                ))}
              </div>
            )}
            {last ? <p className="os-faint os-small">Last: {last.front} - next due {last.dueOn} (box {last.box} of 6)</p> : null}
          </div>
        ) : null}
        {dashboard.decks.length > 0 && (state.phase === "idle" || state.phase === "finished") ? (
          <ul className="os-dash-decks">
            {dashboard.decks.map((deck) => (
              <li key={deck.name}>
                <span className="os-dash-deck-name">{deck.name}</span>
                <span className="os-faint os-small">{deck.total} {deck.total === 1 ? "card" : "cards"}</span>
                <span className="os-dash-deck-bar" aria-hidden="true"><span style={{ width: `${deck.total ? Math.round((deck.mastered / deck.total) * 100) : 0}%` }} /></span>
                <span className={`os-chip ${deck.due > 0 ? "warn" : "ok"}`}>{deck.due > 0 ? `${deck.due} due` : "Up to date"}</span>
                {deck.due > 0 ? <button type="button" className="os-btn os-btn-sm" onClick={() => void start(deck.name)}>Study</button> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

export function GrowthView() {
  const { send } = useAssistantState();
  const { go } = useNav();
  const [dashboard, setDashboard] = useState<GrowthDashboard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ticking, setTicking] = useState(false);
  const today = todayText();

  const load = useCallback(async () => {
    const result = await apiGet<{ dashboard: GrowthDashboard }>(`/v1/growth?sessionId=${sid()}`);
    if (!result.ok) { setProblem("Your goals and cards could not be read just now."); return; }
    setProblem(null);
    setDashboard(result.data.dashboard);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
    // The assistant changes these in chat; read them again when the person comes back to the screen.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);
  useWhenBack(load);

  const tick = useCallback(async (goal: Goal, index: number, done: boolean) => {
    setTicking(true);
    const result = await apiPost<{ dashboard: GrowthDashboard }>(`/v1/growth/goals/${encodeURIComponent(goal.id)}/milestone`, { sessionId: sessionId(), index, done });
    setTicking(false);
    if (!result.ok) { setProblem(result.reason); return; }
    setProblem(null);
    setDashboard(result.data.dashboard);
  }, []);

  const ask = (text: string) => { void send(text); go("chat"); };
  const active = useMemo(() => dashboard?.goals.filter((goal) => goal.status === "active") ?? [], [dashboard]);
  const closed = useMemo(() => dashboard?.goals.filter((goal) => goal.status !== "active") ?? [], [dashboard]);
  const topActivity = Math.max(1, ...(dashboard?.recentActivity.map((day) => day.count) ?? [1]));

  return (
    <ViewFrame id="growth" actions={<button type="button" className="os-btn os-btn-sm" onClick={() => void load()}><Icon name="refresh" size={14} />Refresh</button>}>
      <AskChips onAsk={ask} prompts={[
        { label: "Set a goal", text: "Help me set a professional goal with milestones." },
        { label: "Make flashcards", text: "Make flashcards for me. Ask me what I want to learn." },
        { label: "Log a win", text: "Log an achievement for my career log. Ask me what I did and what came of it." },
        { label: "Review prep", text: "Prepare me for my performance review from my career log." }
      ]} />
      {problem ? <p className="os-mv-problem" role="alert">{problem}</p> : null}
      {!dashboard ? <Waiting className="os-small">Reading your goals and cards…</Waiting> : (
        <>
          <div className="os-dash-tiles">
            <Tile label="Goals in progress" value={dashboard.activeGoals} sub={dashboard.activeGoals ? `${dashboard.averageProgress}% on average` : "None yet"} tone="accent" />
            <Tile label="Cards due" value={dashboard.dueCards} sub={dashboard.totalCards ? `${dashboard.totalCards} in all` : "No cards yet"} tone={dashboard.dueCards ? "warn" : "ok"} />
            <Tile label="Well known" value={dashboard.masteredCards} sub="cards in the top boxes" tone="ok" />
            <Tile label="Wins this year" value={dashboard.achievementsThisYear} sub={`${dashboard.skillCount} ${dashboard.skillCount === 1 ? "skill" : "skills"} logged`} />
          </div>

          <div className="os-dash-cols">
            <section className="os-panel">
              <div className="os-panel-head">
                <h2 className="os-panel-title"><Icon name="ok" size={14} />Goals</h2>
                <span className="os-faint os-small">{dashboard.doneGoals} finished</span>
              </div>
              <div className="os-panel-body">
                {active.length === 0 && closed.length === 0 ? (
                  <EmptyNote title="No goals yet">Tell AETHQORIN what you are working toward. It will break it into milestones you can tick off here.</EmptyNote>
                ) : (
                  <>
                    <ul className="os-dash-goals">
                      {active.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} onTick={tick} busy={ticking} />)}
                    </ul>
                    {active.length === 0 ? <p className="os-faint os-small">Nothing in progress right now.</p> : null}
                    {closed.length > 0 ? (
                      <details className="os-dash-closed">
                        <summary>Finished and set aside ({closed.length})</summary>
                        <ul className="os-dash-goals">
                          {closed.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} onTick={tick} busy />)}
                        </ul>
                      </details>
                    ) : null}
                  </>
                )}
              </div>
            </section>

            <Study dashboard={dashboard} onChanged={() => void load()} />
          </div>

          <div className="os-dash-cols">
            <section className="os-panel">
              <div className="os-panel-head">
                <h2 className="os-panel-title"><Icon name="sliders" size={14} />Skills</h2>
                <span className="os-faint os-small">1 learning to 5 expert</span>
              </div>
              <div className="os-panel-body">
                {dashboard.skills.length === 0 ? (
                  <EmptyNote title="No skills logged">Tell AETHQORIN what you can do and how well, and it keeps the list for your resume.</EmptyNote>
                ) : (
                  <ul className="os-dash-skills">
                    {dashboard.skills.map((skill) => (
                      <li key={skill.name}>
                        <span className="os-dash-skill-name">{skill.name}</span>
                        <span className="os-dash-pips" role="img" aria-label={`${skill.level} of 5, ${skillLevelWords[skill.level]}`}>
                          {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= skill.level ? "on" : ""} />)}
                        </span>
                        <span className="os-faint os-small">{skillLevelWords[skill.level]}{skill.notes ? ` · ${skill.notes}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="os-panel">
              <div className="os-panel-head">
                <h2 className="os-panel-title"><Icon name="clock" size={14} />Career log</h2>
                <span className="os-faint os-small">last 14 days</span>
              </div>
              <div className="os-panel-body">
                <div className="os-dash-activity" role="img" aria-label={`${dashboard.recentActivity.reduce((sum, day) => sum + day.count, 0)} entries in the last 14 days`}>
                  {dashboard.recentActivity.map((day) => (
                    <span key={day.day} title={`${day.day}: ${day.count}`} style={{ height: `${day.count ? 20 + Math.round((day.count / topActivity) * 80) : 8}%` }} className={day.count ? "on" : ""} />
                  ))}
                </div>
                {dashboard.achievements.length === 0 ? (
                  <EmptyNote title="No wins logged">Log what you got done and what came of it. This is what a review or a resume is made from.</EmptyNote>
                ) : (
                  <ol className="os-dash-wins">
                    {dashboard.achievements.slice(0, 8).map((win) => (
                      <li key={win.id}>
                        <span className="os-faint os-mono os-small">{win.on}</span>
                        <span><strong>{win.text}</strong>{win.impact ? <span className="os-dim"> - {win.impact}</span> : null}{win.skill ? <span className="os-chip accent os-dash-win-tag">{win.skill}</span> : null}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </ViewFrame>
  );
}
