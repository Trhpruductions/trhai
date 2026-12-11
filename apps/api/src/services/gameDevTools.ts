import path from "node:path";
import {
  designFileName, designMarkdown, emptyRecord, expectation, findStep, gameEngines, gamePhases, isDone,
  nextStep, readRecord, recordFileName, scaffoldGodot, splitList, stepsOf, writeDesignDocument, writeRecord,
  type GameEngine, type GamePhase, type GameRecord
} from "./gameDev.js";

// The assistant's hands on a game project: one tool, a few actions, each leaving a real file in the game's folder.
//   start     make the record (aethqorin-game.json) in a folder
//   show      where the project is: phase, progress, the next step and how to test it
//   set       fill in the design (pitch, loop, mechanics ...)
//   design    write GAME_DESIGN.md from the record
//   scaffold  create a first engine project (Godot) and check what was written
//   step      mark a step done: a step that needs a file is done only when the file is there
//   decide    record a decision
//   advance   move to the next phase once every step of this one is done
//
// It teaches by steps: it says why a step matters and how to test it, and it never marks one done on its own word.

export const gameToolNames = ["game_project"] as const;
export type GameToolName = (typeof gameToolNames)[number];
export type GameResult = { ok: boolean; content: string };

export type GameFolders = {
  /** A folder as the person named it, placed where this run may write; or why not. */
  resolve: (folder: string) => { ok: true; path: string } | { ok: false; reason: string };
  /** The game folders already in the workspace (as the short path to give back to `resolve`). */
  existing: () => string[];
};

const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "game";
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const scalarFields: Array<[argument: string, key: keyof GameRecord, label: string]> = [
  ["pitch", "pitch", "pitch"], ["genre", "genre", "genre"], ["audience", "audience", "audience"], ["platform", "platform", "platform"],
  ["core_loop", "coreLoop", "core loop"], ["controls", "controls", "controls"], ["art", "art", "art direction"], ["audio", "audio", "audio"],
  ["progression", "progression", "progression"], ["scope", "scope", "scope"]
];
const listFields: Array<[argument: string, key: "pillars" | "mechanics" | "risks", label: string]> = [
  ["pillars", "pillars", "pillars"], ["mechanics", "mechanics", "mechanics"], ["risks", "risks", "risks"]
];

/** Which game folder an action means: the one named, else the only one there is, else a question. */
function locate(args: Record<string, unknown>, folders: GameFolders): { ok: true; root: string; shown: string } | { ok: false; content: string } {
  const named = text(args.folder);
  let shown = named;
  if (!shown) {
    const found = folders.existing();
    if (found.length === 1) shown = found[0];
    else if (found.length === 0) return { ok: false, content: "There is no game project in the workspace yet. Start one with action start (a name, and the engine if they have one)." };
    else return { ok: false, content: `There is more than one game project here (${found.join(", ")}). Say which, in folder.` };
  }
  const placed = folders.resolve(shown);
  if (!placed.ok) return { ok: false, content: `${placed.reason} Nothing was changed.` };
  return { ok: true, root: placed.path, shown };
}

function progress(record: GameRecord): string {
  return gamePhases.map((phase) => {
    const steps = stepsOf(phase);
    const done = steps.filter((step) => isDone(record, step.id)).length;
    return `${phase === record.phase ? "> " : "  "}${phase}: ${done}/${steps.length}`;
  }).join("\n");
}

function describeNext(record: GameRecord, root: string): string {
  const step = nextStep(record);
  if (!step) {
    const last = gamePhases[gamePhases.length - 1];
    return record.phase === last
      ? "Every step is done. The game is finished."
      : `Every step of the ${record.phase} phase is done. Move on with action advance.`;
  }
  const met = expectation(step, record, root);
  const state = step.expects ? (met.met ? "Ready: what it needs is there, so it can be marked done." : `Not yet: ${met.missing}`) : "This one is for the person to do and confirm.";
  return `Next: ${step.text} (step ${step.id}).\nWhy: ${step.why}\nHow to test it: ${step.test}\n${state}`;
}

export function runGameTool(name: GameToolName, args: Record<string, unknown>, folders: GameFolders, now: Date): GameResult {
  if (name !== "game_project") return { ok: false, content: `${name} is not a game tool.` };
  const action = text(args.action).toLowerCase();
  const stamp = now.toISOString();

  // ---- start -----------------------------------------------------------------------------------
  if (action === "start" || action === "new" || action === "create") {
    const game = text(args.name ?? args.game ?? args.title);
    if (!game) return { ok: false, content: "start needs the game's name, in name. Nothing was made." };
    const engineGiven = text(args.engine).toLowerCase();
    if (engineGiven && !(gameEngines as readonly string[]).includes(engineGiven)) {
      return { ok: false, content: `The engine is one of ${gameEngines.join(", ")}; "${engineGiven}" is not. Nothing was made.` };
    }
    const folder = text(args.folder) || `games/${slugOf(game)}`;
    const placed = folders.resolve(folder);
    if (!placed.ok) return { ok: false, content: `${placed.reason} Nothing was made.` };
    if (readRecord(placed.path).ok) return { ok: false, content: `${folder} already has a game project. Use action show to see where it is, or pick another folder. Nothing was changed.` };
    const record = emptyRecord(game, stamp);
    if (engineGiven) record.engine = engineGiven as GameEngine;
    for (const [argument, key] of scalarFields) { const value = text(args[argument]); if (value) (record[key] as string) = value; }
    record.updated = stamp;
    writeRecord(placed.path, record);
    return {
      ok: true,
      content: `Started the game "${game}" in ${folder}. The record is ${path.posix.join(folder, recordFileName)}.\n${describeNext(record, placed.path)}`
    };
  }

  const where = locate(args, folders);
  if (!where.ok) return { ok: false, content: where.content };
  const loaded = readRecord(where.root);
  if (!loaded.ok) return { ok: false, content: loaded.reason };
  const record = loaded.record;
  const save = () => { record.updated = stamp; writeRecord(where.root, record); };

  // ---- show ------------------------------------------------------------------------------------
  if (action === "show" || action === "status" || action === "next" || action === "" || action === "list") {
    const { unanswered } = designMarkdown(record);
    return {
      ok: true,
      content: [
        `${record.game} (${record.engine || "engine not chosen"}), in ${where.shown}. Phase: ${record.phase}.`,
        record.pitch ? `Pitch: ${record.pitch}` : "Pitch: not written yet.",
        progress(record),
        describeNext(record, where.root),
        unanswered.length > 0 ? `${plural(unanswered.length, "design question")} still open.` : "The design has no open questions."
      ].join("\n")
    };
  }

  // ---- set -------------------------------------------------------------------------------------
  if (action === "set" || action === "update") {
    const changed: string[] = [];
    for (const [argument, key, label] of scalarFields) {
      const value = text(args[argument]);
      if (value && value !== record[key]) { (record[key] as string) = value; changed.push(label); }
    }
    const engineGiven = text(args.engine).toLowerCase();
    if (engineGiven) {
      if (!(gameEngines as readonly string[]).includes(engineGiven)) return { ok: false, content: `The engine is one of ${gameEngines.join(", ")}; "${engineGiven}" is not. Nothing was changed.` };
      if (engineGiven !== record.engine) { record.engine = engineGiven as GameEngine; changed.push("engine"); }
    }
    const replace = args.replace === true || args.replace === "true";
    for (const [argument, key, label] of listFields) {
      const given = args[argument];
      const raw = typeof given === "string" ? given : Array.isArray(given) ? given.filter((item): item is string => typeof item === "string").join("\n") : "";
      const items = splitList(raw);
      if (items.length === 0) continue;
      const before = record[key].length;
      const merged = replace ? [] : [...record[key]];
      for (const item of items) if (!merged.some((existing) => existing.toLowerCase() === item.toLowerCase())) merged.push(item);
      record[key] = merged.slice(0, 30);
      if (replace || merged.length !== before) changed.push(label);
    }
    if (changed.length === 0) return { ok: false, content: "Nothing to change: give a field to set (pitch, genre, audience, platform, core_loop, controls, art, audio, progression, scope, engine, pillars, mechanics, risks). Nothing was changed." };
    save();
    return { ok: true, content: `Updated ${changed.join(", ")} in ${path.posix.join(where.shown, recordFileName)}.\n${describeNext(record, where.root)}` };
  }

  // ---- design ----------------------------------------------------------------------------------
  if (action === "design" || action === "write_design" || action === "gdd") {
    const written = writeDesignDocument(where.root, record);
    const open = written.unanswered.length > 0
      ? `\nStill undecided (${written.unanswered.length}):\n${written.unanswered.map((line) => `- ${line}`).join("\n")}`
      : "\nEvery section is filled in.";
    const beside = written.beside ? ` There was already a ${designFileName} that was not made here, so it was left alone and this one was written beside it.` : "";
    return { ok: true, content: `Wrote ${path.posix.join(where.shown, written.file)}.${beside}${open}` };
  }

  // ---- scaffold --------------------------------------------------------------------------------
  if (action === "scaffold" || action === "create_project" || action === "engine_project") {
    const engine = (text(args.engine).toLowerCase() || record.engine) as GameEngine | "";
    if (!engine) return { ok: false, content: "No engine is chosen yet. Say which (godot is the one made here), then scaffold. Nothing was written." };
    if (engine !== "godot") {
      return { ok: false, content: `A first project is made here for Godot only. For ${engine}, create the project in the ${engine} editor inside ${where.shown}, then mark the step done and it is checked. Nothing was written.` };
    }
    const result = scaffoldGodot(where.root, record.game);
    if (!result.ok) return { ok: false, content: result.reason };
    record.engine = "godot";
    save();
    const wrote = result.written.length > 0 ? `Wrote ${result.written.join(", ")}.` : "Every file was already there.";
    const left = result.skipped.length > 0 ? ` Left as they were: ${result.skipped.join(", ")}.` : "";
    return {
      ok: true,
      content: `${wrote}${left}\nChecked: ${result.checked.join("; ")}.\nTo run it: install Godot 4, import ${path.posix.join(where.shown, "project.godot")} and press F5. I have not run it: that part is the person's, and it is the next step.`
    };
  }

  // ---- step ------------------------------------------------------------------------------------
  if (action === "step" || action === "done" || action === "complete_step") {
    const wanted = text(args.step) || nextStep(record)?.id || "";
    const found = findStep(wanted);
    if (!found.ok) return { ok: false, content: `${found.reason} Nothing was changed.` };
    const step = found.step;
    if (isDone(record, step.id)) return { ok: true, content: `Step ${step.id} (${step.text}) was already done.` };
    const met = expectation(step, record, where.root);
    if (!met.met) return { ok: false, content: `Not done yet: ${met.missing} Step ${step.id} stays open.` };
    const note = text(args.note);
    if (!step.expects && !note) {
      return { ok: false, content: `Step ${step.id} (${step.text}) is for the person to do and confirm. How to test it: ${step.test} Ask what they saw, and give it in note. Nothing was changed.` };
    }
    record.done.push({ id: step.id, on: stamp, note: note || "checked on disk" });
    // The phase moves only on advance, so each hand-over is said out loud.
    save();
    return { ok: true, content: `Marked done: ${step.text}.\n${describeNext(record, where.root)}` };
  }

  // ---- decide ----------------------------------------------------------------------------------
  if (action === "decide" || action === "decision") {
    const decision = text(args.decision ?? args.note);
    if (!decision) return { ok: false, content: "decide needs the decision in words, in decision. Nothing was recorded." };
    record.decisions.push({ on: stamp, text: decision.slice(0, 500) });
    save();
    return { ok: true, content: `Recorded: ${decision.slice(0, 500)} (${plural(record.decisions.length, "decision")} so far).` };
  }

  // ---- advance ---------------------------------------------------------------------------------
  if (action === "advance" || action === "next_phase") {
    const left = stepsOf(record.phase).filter((step) => !isDone(record, step.id));
    if (left.length > 0) return { ok: false, content: `The ${record.phase} phase is not finished. Still open: ${left.map((step) => `${step.id} (${step.text})`).join("; ")}. The phase stays where it is.` };
    const index = gamePhases.indexOf(record.phase);
    if (index === gamePhases.length - 1) return { ok: true, content: "Every phase is done. The game is finished." };
    record.phase = gamePhases[index + 1] as GamePhase;
    save();
    return { ok: true, content: `Moved on to the ${record.phase} phase.\n${describeNext(record, where.root)}` };
  }

  return { ok: false, content: `Unknown action "${action}". The actions are: start, show, set, design, scaffold, step, decide, advance.` };
}
