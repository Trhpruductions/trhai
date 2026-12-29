"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, sessionId } from "../../lib/api";
import { dayOfUpdate, gameLine, share, type GameCard, type ProjectCard, type ProjectsOverview } from "../../lib/projects";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useAssistantState } from "../state/assistant";
import { useNav } from "../state/nav";
import { AskChips, EmptyNote, Tile } from "./dashboardParts";
import "./views.css";
import "./dashboards.css";
import "./projects.css";
import { Waiting, useWhenBack } from "../ui/Waiting";

// Each project's own record and the games in progress, read from the files in their folders. It reads; the changes
// are made by saying them to AETHQORIN in chat (the prompts along the top), so the screen and the files can never
// disagree about what is left, what is broken or which step the game is on.

const sid = () => encodeURIComponent(sessionId());

function Lines({ title, items, empty }: { title: string; items: Array<{ n: number; text: string }>; empty: string }) {
  return (
    <div className="os-pj-list">
      <h3 className="os-label">{title} <span className="os-faint">({items.length})</span></h3>
      {items.length === 0 ? <p className="os-faint os-small">{empty}</p> : (
        <ul>{items.map((item) => <li key={item.n}><span className="os-mono os-faint">{item.n}</span>{item.text}</li>)}</ul>
      )}
    </div>
  );
}

function ProjectPanel({ project }: { project: ProjectCard }) {
  const day = dayOfUpdate(project.updated);
  return (
    <section className="os-panel" aria-label={project.name}>
      <div className="os-panel-head">
        <h2 className="os-panel-title"><Icon name="archive" size={14} />{project.name}</h2>
        <span className="os-faint os-small">{[project.stack, day ? `kept ${day}` : ""].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="os-panel-body">
        {project.purpose ? <p className="os-pj-purpose">{project.purpose}</p> : <p className="os-faint os-small">No purpose written yet. Tell AETHQORIN what this project is.</p>}
        <div className="os-pj-cols">
          <Lines title="Still to do" items={project.open} empty="Nothing left on the list." />
          <Lines title="Known issues" items={project.issues} empty="Nothing known to be wrong." />
        </div>
        <details className="os-pj-more">
          <summary>Done ({project.done.length}) and decisions ({project.decisions.length})</summary>
          <Lines title="Done, most recent last" items={project.done} empty="Nothing finished yet." />
          <div className="os-pj-list">
            <h3 className="os-label">Decisions <span className="os-faint">({project.decisions.length})</span></h3>
            {project.decisions.length === 0 ? <p className="os-faint os-small">None recorded yet.</p> : (
              <ul>{project.decisions.map((decision, index) => <li key={index}><span className="os-mono os-faint">{decision.on.slice(0, 10)}</span>{decision.text}</li>)}</ul>
            )}
          </div>
        </details>
        <p className="os-faint os-small os-pj-folder">Kept in <span className="os-mono">{project.folder}/aethqorin-project.json</span></p>
      </div>
    </section>
  );
}

function GamePanel({ game, onAsk }: { game: GameCard; onAsk: (text: string) => void }) {
  const overall = share(game.stepsDone, game.stepsTotal);
  return (
    <section className="os-panel" aria-label={game.game}>
      <div className="os-panel-head">
        <h2 className="os-panel-title"><Icon name="play" size={14} />{game.game}</h2>
        <span className="os-faint os-small">{[game.engine || "engine not chosen", game.genre].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="os-panel-body">
        {game.pitch ? <p className="os-pj-purpose">{game.pitch}</p> : <p className="os-faint os-small">No pitch yet: it is the first step.</p>}
        <p className="os-sr">{gameLine(game)}</p>
        <div className="os-pj-meter" role="img" aria-label={`${overall} percent of the steps done`}><span style={{ width: `${overall}%` }} /></div>
        <ol className="os-pj-phases" aria-label="Phases">
          {game.phases.map((phase) => (
            <li key={phase.phase} className={phase.phase === game.phase ? "now" : phase.done === phase.total ? "done" : ""} aria-current={phase.phase === game.phase ? "step" : undefined}>
              <span>{phase.phase}</span>
              <span className="os-mono os-faint">{phase.done}/{phase.total}</span>
            </li>
          ))}
        </ol>
        {game.next ? (
          <div className="os-pj-next">
            <span className="os-label">Next step</span>
            <strong>{game.next.text}</strong>
            <p><span className="os-faint">Why: </span>{game.next.why}</p>
            <p><span className="os-faint">How to test it: </span>{game.next.test}</p>
            <button type="button" className="os-btn os-btn-sm" onClick={() => onAsk(`Let's carry on with my game ${game.game}. Take me through the next step.`)}><Icon name="plus" size={13} />Do this step with me</button>
          </div>
        ) : <p className="os-faint os-small">Every step of this phase is done. Ask AETHQORIN to move on to the next phase.</p>}
        <p className="os-faint os-small os-pj-folder">Kept in <span className="os-mono">{game.folder}/aethqorin-game.json</span></p>
      </div>
    </section>
  );
}

export function ProjectsView() {
  const { send } = useAssistantState();
  const { go } = useNav();
  const [overview, setOverview] = useState<ProjectsOverview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await apiGet<ProjectsOverview>(`/v1/projects?sessionId=${sid()}`);
    if (!result.ok) { setProblem("Your projects could not be read just now."); return; }
    setProblem(null);
    setOverview(result.data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
    // The assistant changes the records in chat; read them again when the person comes back to the screen.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);
  useWhenBack(load);

  const ask = (text: string) => { void send(text); go("chat"); };
  const empty = overview !== null && overview.projects.length + overview.games.length === 0;
  const openCount = overview?.projects.reduce((sum, project) => sum + project.open.length, 0) ?? 0;
  const issueCount = overview?.projects.reduce((sum, project) => sum + project.issues.length, 0) ?? 0;

  return (
    <ViewFrame id="projects" actions={<button type="button" className="os-btn os-btn-sm" onClick={() => void load()}><Icon name="refresh" size={14} />Refresh</button>}>
      <AskChips onAsk={ask} prompts={[
        { label: "Start a game", text: "Help me make a game. Ask me what it is and which engine I want to use." },
        { label: "Keep notes on a project", text: "Start the project notes for one of my projects. Ask me which one, what it is and what it is made with." },
        { label: "What is left?", text: "What is left to do on my projects?" },
        { label: "Record a decision", text: "Record a decision about one of my projects. Ask me which project and what we decided." }
      ]} />
      {problem ? <p className="os-mv-problem" role="alert">{problem}</p> : null}
      {!overview ? <Waiting className="os-small">Reading your projects…</Waiting> : empty ? (
        <section className="os-panel"><div className="os-panel-body">
          <EmptyNote title="No project records yet">
            Tell AETHQORIN what a project is and what is left to do, or ask it to help you make a game, and this fills in. Each record is a small file in the project&apos;s own folder, so it stays with the project.
          </EmptyNote>
        </div></section>
      ) : (
        <>
          <div className="os-dash-tiles">
            <Tile label="Projects with notes" value={overview.projects.length} />
            <Tile label="Still to do" value={openCount} tone={openCount ? "accent" : undefined} />
            <Tile label="Known issues" value={issueCount} tone={issueCount ? "warn" : undefined} />
            <Tile label="Games in progress" value={overview.games.length} />
          </div>
          {overview.games.map((game) => <GamePanel key={game.folder} game={game} onAsk={ask} />)}
          {overview.projects.map((project) => <ProjectPanel key={project.folder} project={project} />)}
        </>
      )}
    </ViewFrame>
  );
}
