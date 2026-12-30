// Development tasks from the chat: a request to build something becomes a saved task, and "yes",
// "continue", "what remains" and "cancel" act on it. The steps are run by devRunner.ts.

import path from "node:path";
import { devRequest, projectsNamed, type DevVerb, type ProjectFolders } from "./devRequest.js";
import { alreadyThere, indexProject, type AlreadyThere } from "./projectIndex.js";
import { devTaskReport, runDevTask, type DevChange } from "./devRunner.js";
import {
  approveDevTask, createDevTask, getDevTask, listDevTasks, openDevTask, stopDevTask,
  type DevStepKind, type DevTask
} from "./devTaskStore.js";
import { clearPendingConfirmation, getPendingConfirmation, isDecline, recordPendingConfirmation, type PendingConfirmation } from "./pendingConfirmation.js";
import { isContinuationRequest } from "./requestAnalysis.js";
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

  if (open && cancelWords.test(text)) {
    stopDevTask(sessionId, open.id);
    if (held?.tool === "dev_task") clearPendingConfirmation(sessionId);
    return say(`Cancelled: ${open.goal} (${open.project}). Changes already made stay; say "undo that" to take back the last one.`);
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
  const { sessionId } = context;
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
  // One open task at a time, so "continue" and "what remains" mean one thing.
  const earlier = openDevTask(sessionId);
  if (earlier) stopDevTask(sessionId, earlier.id);
  // Building a second one of something is worse than asking, so this asks even with machine access on.
  const found = asksForANewThing(verb, feature) ? alreadyThere(indexProject(path.join(workspaceRoot(), project)), feature) : null;
  const task = createDevTask(sessionId, { goal, project, steps });
  if (found || (checkable && !context.machineAccess)) return askForYes(context, task, earlier, found);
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
    detectTestCommand(path.join(workspaceRoot(), task.project)).ok
      ? "It edits files in the project and runs its build and tests, which run the project's own code on this PC and can take several minutes. Say yes to start, or no to leave it."
      : "It edits files in the project. Say yes to start, or no to leave it.",
    found ? "If that is what you meant, say no. Say yes to build it anyway." : null
  ];
  return { text: lines.filter(Boolean).join("\n"), strategy: "confirm", confirm: { ...pending, askedAt: Date.now() } };
}

async function run(context: DevChatContext, id: string): Promise<DevChatAnswer> {
  const task = await runDevTask(context.sessionId, id, {
    change: context.change,
    ...(context.cancel ? { cancel: context.cancel } : {}),
    onStep: (step) => context.onProgress?.(`${step.title}...\n`)
  });
  const last = task ?? getDevTask(context.sessionId, id);
  if (!last) return say("That task is gone, so nothing was run.", "failed");
  const failed = last.steps.some((step) => step.state === "failed" && !step.superseded);
  // Passing tests say what they test and no more: asked for a footer, a model put it at the top of
  // the page and every test still passed.
  const unchecked = last.state !== "done" ? ""
    : last.steps.some((step) => step.kind === "test")
      ? "\nThe build and tests passing does not show that it looks or behaves as you meant. Open it and check."
      : "\nNothing in this project can build or test it, so the change is made but NOT checked.";
  return say(`${devTaskReport(last)}${unchecked}`, failed ? "failed" : "dev-task");
}
