// Development tasks from the chat: a request to build something becomes a saved task, and "yes",
// "continue", "what remains" and "cancel" act on it. The steps are run by devRunner.ts.

import { existsSync, readdirSync, rmdirSync } from "node:fs";
import path from "node:path";
import { notBuiltWords } from "./unrealProject.js";
import { readChangeJournal } from "./changeJournal.js";
import { unrealClassRequest, type UnrealClassRequest } from "./unrealClass.js";
import { devRequest, newProjectRequest, projectsNamed, type DevVerb, type ProjectFolders } from "./devRequest.js";
import { alreadyThere, indexProject, type AlreadyThere } from "./projectIndex.js";
import { devTaskReport, runDevTask, type DevChange } from "./devRunner.js";
import { needsItsServer, openedWords } from "./pageOpen.js";
import {
  approveDevTask, createDevTask, getDevTask, listDevTasks, markDevTaskUndone, openDevTask, stopDevTask,
  type DevStepKind, type DevTask
} from "./devTaskStore.js";
import { clearPendingConfirmation, getPendingConfirmation, isDecline, recordPendingConfirmation, type PendingConfirmation } from "./pendingConfirmation.js";
import { isContinuationRequest } from "./requestAnalysis.js";
import { changedByTask, restoreSnapshot } from "./taskSnapshot.js";
import { detectTestCommand } from "./testRunner.js";
import { workspaceRoot } from "./workspace.js";

export type DevChatContext = {
  sessionId: string;
  message: string;
  approving: PendingConfirmation | null;
  folders: ProjectFolders;
  activeProject: string | null;
  /** With machine access on, a project's commands need no yes of their own. */
  machineAccess: boolean;
  /** Whether a message may start a new task; false when something narrower answers it. */
  mayStart: boolean;
  /** When the other work "continue" could mean was last touched. */
  otherWorkAt: string | null;
  change: DevChange;
  onProgress?: (line: string) => void;
  cancel?: AbortSignal;
  now?: number;
};

export type DevChatAnswer = {
  text: string;
  strategy: "dev-task" | "confirm" | "failed";
  confirm?: PendingConfirmation;
};

/** "Which project?" is waiting for a name. */
const asked = new Map<string, { verb: DevVerb; feature: string; candidates: string[]; at: number }>();
const questionLife = 10 * 60 * 1000;
const recent = 60 * 60 * 1000;

const cancelWords = /^(?:please\s+)?(?:cancel|abandon|drop|stop|end) (?:this |the |that |my |our )?(?:[\w-]+ )?(?:development(?: task)?|dev task|task)[\s.!]*$/i;
const pauseWords = /^(?:please\s+)?pause (?:the |this |that )?(?:development|dev task|task)[\s.!]*$/i;
const statusWords = /^(?:(?:so|and|ok|okay)[, ]+)?(?:what are you (?:currently )?(?:working on|doing)(?: right now| now)?|what(?:'s| is) (?:left|remaining|still to do)|what remains|did you finish(?: it| that)?|are you (?:done|finished)|(?:show (?:me )?)?(?:the )?(?:development )?task status|show (?:me )?(?:the )?development task)[\s?.!]*$/i;
const resumeWords = /^(?:please\s+)?(?:continue|resume|carry on with|keep (?:going|working) on|go on with) (?:the |this |that |my )?(?:[\w-]+ )?(?:development(?: task)?|dev task|task)[\s.!]*$/i;

const politeStart = String.raw`^(?:(?:please|ok|okay|so|now|actually)[, ]+)*`;
const undoTaskWords = new RegExp(`${politeStart}(?:(?:undo|revert|roll back|take back) (?:(?:the|this|that|my|your) )?(?:(?:whole|entire|last) )?(?:development )?task`
  + String.raw`|(?:undo|revert|roll back) (?:everything|it all|all of (?:it|that)|(?:all )?(?:of )?(?:the |your |those |these )?changes)(?: you (?:just )?(?:made|did))?)(?: please)?[\s.!]*$`, "i");
const undoThatWords = new RegExp(`${politeStart}(?:undo|revert|take back)(?: (?:that|it|this))?(?: please)?[\\s.!]*$`, "i");

/** The newest task whose changes are still in the files. */
const stillChanged = (sessionId: string): DevTask | null =>
  [...listDevTasks(sessionId)].reverse().find((task) => !task.undone && changedByTask(task.id).length > 0) ?? null;

/** Whether the last file written was none of the task's: a one-off change made after it. */
function writtenSince(task: DevTask): boolean {
  const last = readChangeJournal().at(-1);
  if (!last || last.at < task.createdAt) return false;
  const ours = new Set(changedByTask(task.id).map((file) => path.resolve(workspaceRoot(), task.project, file).toLowerCase()));
  return !ours.has(path.resolve(last.path).toLowerCase());
}

/**
 * "Undo that" right after a task means the task, unless some other file has been written since. It
 * never means an older task than the last one that ran: a string says so.
 */
function meantByUndoThat(sessionId: string, now: number): DevTask | string | null {
  const task = stillChanged(sessionId);
  if (!task || now - Date.parse(task.updatedAt) >= recent || writtenSince(task)) return null;
  const tasks = listDevTasks(sessionId);
  const later = tasks.slice(tasks.findIndex((entry) => entry.id === task.id) + 1).reverse()
    .find((entry) => entry.steps.some((step) => step.kind === "change" && step.state !== "waiting"));
  return later
    ? `The last task, "${later.goal}", left nothing changed, so there is nothing of it to undo. To take out "${task.goal}" as well, say "undo the task".`
    : task;
}

function undo(context: DevChatContext, task: DevTask): DevChatAnswer {
  const done = restoreSnapshot(task.id, path.join(workspaceRoot(), task.project), task.goal, task.createdAt);
  if (!done) return say(`I no longer have the copy of ${task.project} from before "${task.goal}", so nothing was changed.`, "failed");
  if (done.restored.length + done.removed.length > 0 || done.left.length === 0) markDevTaskUndone(context.sessionId, task.id);
  // A project the task made, with nothing left in it, was not there before.
  if (task.fresh) removeIfEmpty(path.join(workspaceRoot(), task.project));
  if (getPendingConfirmation(context.sessionId)?.tool === "dev_task") clearPendingConfirmation(context.sessionId);
  const lines = [
    done.restored.length + done.removed.length > 0 ? `Undone: ${task.goal} (${task.project}).` : null,
    done.restored.length > 0 ? `Put back as it was: ${done.restored.join(", ")}.` : null,
    done.removed.length > 0 ? `Taken out, because the task made it: ${done.removed.join(", ")}.` : null,
    done.left.length > 0 ? `Left as it is, because it was changed again, outside this task: ${done.left.join(", ")}.` : null
  ];
  return say(lines.filter(Boolean).join("\n") || "There was nothing left to put back.", done.restored.length + done.removed.length > 0 ? "dev-task" : "failed");
}

/** Takes away a folder that holds nothing but empty folders. */
function removeIfEmpty(folder: string): void {
  try {
    for (const entry of readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) removeIfEmpty(path.join(folder, entry.name));
    if (readdirSync(folder).length === 0) rmdirSync(folder);
  } catch { /* in use, or already gone: an empty folder left behind harms nothing */ }
}

const say = (text: string, strategy: DevChatAnswer["strategy"] = "dev-task"): DevChatAnswer => ({ text, strategy });
const projectKind = (folder: string, folders: ProjectFolders): string => (folders.unreal.includes(folder) ? `${folder} (Unreal)` : folder);

export async function answerDevTask(context: DevChatContext): Promise<DevChatAnswer | null> {
  const { sessionId, approving } = context;
  const text = context.message.trim();
  const now = context.now ?? Date.now();

  if (approving) {
    if (approving.tool !== "dev_task") return null;
    const id = String(approving.arguments.id ?? "");
    if (!approveDevTask(sessionId, id)) return say("That task is no longer waiting, so nothing was started.", "failed");
    return run(context, id);
  }

  const open = openDevTask(sessionId);
  const held = getPendingConfirmation(sessionId);

  // "the changes you just made" is the latest change, as "that" is; naming the task means the task.
  const namesTask = /\btask\b/i.test(text);
  if (undoTaskWords.test(text) && (namesTask || !/\bjust\b/i.test(text))) {
    const task = stillChanged(sessionId);
    if (task) return !namesTask && writtenSince(task) ? null : undo(context, task);
    return listDevTasks(sessionId).length > 0 ? say("No development task has changes left to undo.") : null;
  }
  if (undoThatWords.test(text) || undoTaskWords.test(text)) {
    const meant = meantByUndoThat(sessionId, now);
    if (typeof meant === "string") return say(meant);
    if (meant) return undo(context, meant);
  }

  if (open && cancelWords.test(text)) {
    stopDevTask(sessionId, open.id);
    if (held?.tool === "dev_task") clearPendingConfirmation(sessionId);
    return say(`Cancelled: ${open.goal} (${open.project}). ${changedByTask(open.id).length > 0 ? `Changes already made stay; say "undo the task" to take them back.` : "Nothing was changed."}`);
  }
  if (held?.tool === "dev_task" && isDecline(text)) {
    stopDevTask(sessionId, String(held.arguments.id ?? ""));
    clearPendingConfirmation(sessionId);
    return say("Not started. The task is cancelled and nothing was changed.");
  }
  if (open && pauseWords.test(text)) {
    return say(`Nothing runs between your messages, so it is paused where it is:\n${devTaskReport(open)}`);
  }
  if (statusWords.test(text)) {
    const last = open ?? listDevTasks(sessionId).at(-1);
    if (last && (open || now - Date.parse(last.updatedAt) < recent)) return say(devTaskReport(last));
    return null;
  }

  // "continue" means the task, unless something else was worked on since.
  const meansTask = open && (resumeWords.test(text)
    || (isContinuationRequest(text) && !(context.otherWorkAt && Date.parse(context.otherWorkAt) > Date.parse(open.updatedAt))));
  if (open && meansTask) {
    if (open.state === "waiting-for-yes") return askForYes(context, open);
    return run(context, open.id);
  }

  const question = asked.get(sessionId);
  if (question) {
    if (now - question.at > questionLife) asked.delete(sessionId);
    else {
      const chosen = projectsNamed(text.replace(/[.!]+$/, ""), context.folders).filter((folder) => question.candidates.includes(folder));
      if (chosen.length === 1) {
        asked.delete(sessionId);
        return start(context, question.verb, question.feature, chosen[0]);
      }
    }
  }

  if (!context.mayStart) return null;
  const fresh = newProjectRequest(text);
  if (fresh) return startNew(context, fresh.name, fresh.purpose);
  const wanted = unrealClassRequest(text, [...context.folders.unreal], context.activeProject);
  if (wanted) return startClass(context, wanted);
  const request = devRequest(text, context.folders);
  if (!request) return null;
  const candidates = request.candidates.length > 1 && context.activeProject && request.candidates.includes(context.activeProject)
    ? [context.activeProject]
    : request.candidates;
  if (candidates.length > 1) {
    asked.set(sessionId, { verb: request.verb, feature: request.feature, candidates, at: now });
    return say(`Which project do you mean: ${candidates.map((folder) => projectKind(folder, context.folders)).join(" or ")}? Nothing is changed yet.`);
  }
  return start(context, request.verb, request.feature, candidates[0]);
}

/**
 * Whether this asks for a new thing, which the project might have already. "Make the jump higher" and
 * "add another enemy" change or add to what is there, so finding it there is no surprise.
 */
const asksForANewThing = (verb: DevVerb, feature: string): boolean =>
  verb !== "fix" && !/\b(?:more|another|second|third|extra)\b/i.test(feature)
  && (verb === "implement" || /^(?:me\s+)?(?:a|an)\b/i.test(feature));

function start(context: DevChatContext, verb: DevVerb, feature: string, project: string): Promise<DevChatAnswer> | DevChatAnswer {
  const checkable = detectTestCommand(path.join(workspaceRoot(), project)).ok;
  const goal = `${verb} ${feature}`;
  const steps: { kind: DevStepKind; title: string; diagnose?: boolean }[] = [
    { kind: "look", title: "Look at the project" },
    // For a fix, what fails now is what the model is given; for anything new, know it worked before touching it.
    ...(checkable
      ? [verb === "fix"
        ? { kind: "test" as const, title: "Build and test it, to see what fails now", diagnose: true }
        : { kind: "test" as const, title: "Check it builds and passes before changing anything" }]
      : []),
    { kind: "change", title: goal.charAt(0).toUpperCase() + goal.slice(1) },
    ...(checkable ? [{ kind: "test" as const, title: "Build and test the change" }] : []),
    { kind: "record", title: "Note it in the project" }
  ];
  // Building a second one of something is worse than asking, so this asks even with machine access on.
  const found = asksForANewThing(verb, feature) ? alreadyThere(indexProject(path.join(workspaceRoot(), project)), feature) : null;
  // Checking the page of a project with a server of its own means starting that server.
  const runs = checkable || needsItsServer(path.join(workspaceRoot(), project));
  return begin(context, { goal, project, steps }, Boolean(found) || (runs && !context.machineAccess), found);
}

function startNew(context: DevChatContext, name: string, purpose: string): Promise<DevChatAnswer> | DevChatAnswer {
  if (existsSync(path.join(workspaceRoot(), name))) {
    return say(`There is already a folder called ${name}. Ask for the change instead, for example "add ... to ${name}", or give the new project another name.`, "failed");
  }
  return begin(context, {
    goal: `make a new project: ${purpose}`.slice(0, 200), project: name, fresh: true,
    steps: [
      { kind: "change", title: "Write the project" },
      { kind: "test", title: "Check it works" },
      { kind: "record", title: "Note it in the project" }
    ]
  }, !context.machineAccess, null);
}

function startClass(context: DevChatContext, wanted: UnrealClassRequest): Promise<DevChatAnswer> | DevChatAnswer {
  const { project, name, parent } = wanted;
  return begin(context, {
    goal: `create a C++ ${parent} class called ${name}`, project,
    steps: [
      { kind: "test", title: "Check it builds and passes before changing anything" },
      { kind: "change", title: `Write the ${name} class`, scaffold: { name, parent } },
      { kind: "test", title: "Build and test with the new class" },
      { kind: "record", title: "Note it in the project" }
    ]
  }, !context.machineAccess, null);
}

function begin(
  context: DevChatContext, input: Parameters<typeof createDevTask>[1], ask: boolean, found: AlreadyThere | null
): Promise<DevChatAnswer> | DevChatAnswer {
  const { sessionId } = context;
  // One open task at a time, so "continue" and "what remains" mean one thing.
  const earlier = openDevTask(sessionId);
  if (earlier) stopDevTask(sessionId, earlier.id);
  const task = createDevTask(sessionId, input);
  if (ask) return askForYes(context, task, earlier, found);
  approveDevTask(sessionId, task.id);
  const answer = run(context, task.id);
  return earlier ? answer.then((said) => ({ ...said, text: `The unfinished task "${earlier.goal}" is set aside.\n\n${said.text}` })) : answer;
}

function askForYes(context: DevChatContext, task: DevTask, replaced: DevTask | null = null, found: AlreadyThere | null = null): DevChatAnswer {
  const pending = { tool: "dev_task", arguments: { id: task.id, goal: task.goal, project: task.project }, request: context.message };
  recordPendingConfirmation(context.sessionId, pending);
  const lines = [
    found ? `${task.project} may already have this: ${found.name}, in ${found.file} at line ${found.line}. Look there first.` : null,
    `I made a development task for ${task.project} and saved it. Nothing is changed yet.`,
    ...task.steps.map((step) => `${step.id}. ${step.title}`),
    replaced ? `The unfinished task "${replaced.goal}" is set aside.` : null,
    task.fresh
      ? `It makes the folder ${task.project}, writes the files in it and runs their check, which runs the new code on this PC. Say yes to start, or no to leave it.`
      : detectTestCommand(path.join(workspaceRoot(), task.project)).ok
      ? "It edits files in the project and runs its build and tests, which run the project's own code on this PC and can take several minutes. Say yes to start, or no to leave it."
      : needsItsServer(path.join(workspaceRoot(), task.project))
      ? "It edits files in the project, then starts its server to open the page and check it, which runs the project's own code on this PC. Say yes to start, or no to leave it."
      : "It edits files in the project. Say yes to start, or no to leave it.",
    found ? "If that is what you meant, say no. Say yes to build it anyway." : null
  ];
  return { text: lines.filter(Boolean).join("\n"), strategy: "confirm", confirm: { ...pending, askedAt: Date.now() } };
}

async function run(context: DevChatContext, id: string): Promise<DevChatAnswer> {
  const task = await runDevTask(context.sessionId, id, {
    change: context.change,
    machineAccess: context.machineAccess,
    ...(context.cancel ? { cancel: context.cancel } : {}),
    onStep: (step) => context.onProgress?.(`${step.title}...\n`)
  });
  const last = task ?? getDevTask(context.sessionId, id);
  if (!last) return say("That task is gone, so nothing was run.", "failed");
  const failed = last.steps.some((step) => step.state === "failed" && !step.superseded);
  // Passing tests say what they test and no more: asked for a footer, a model put it at the top of
  // the page and every test still passed.
  const unchecked = last.state !== "done" ? ""
    : last.steps.some((step) => step.result?.includes(notBuiltWords))
      ? "\nThe changed code compiles, but the game has not been rebuilt, so none of this is in it yet. Build it when more memory is free."
    : last.steps.some((step) => step.kind === "test")
      ? "\nThe build and tests passing does not show that it looks or behaves as you meant. Open it and check."
      : last.steps.some((step) => step.result?.includes(`${openedWords}:`))
        ? "\nNothing in this project tests it. Opening the page shows it loads, not that it does what you asked. Try it yourself."
      : last.steps.some((step) => step.files?.some((file) => /\.(?:html?|m?js|cjs|json)$/i.test(file)))
        ? "\nNothing in this project tests it, so it is NOT checked that it does what you asked. I did check that its pages and scripts still read and match each other. Open it and try it."
        : "\nNothing in this project can build or test it, so the change is made but NOT checked.";
  const back = changedByTask(last.id).length > 0 && !/undo the task/.test(devTaskReport(last))
    ? `\nSay "undo the task" to put ${last.project} back as it was before.`
    : "";
  return say(`${devTaskReport(last)}${unchecked}${back}`, failed ? "failed" : "dev-task");
}
