import { asksWhatItChanged, noteTurn, whatItChanged } from "./changeReport.js";
import { asEditorChange, describeEditorChange, editorChangeAfterwards, editorChangeRefusal, editorChangeRequest, submitEditorChange } from "./unrealEditorChanges.js";
import { unrealEditorConnected } from "./unrealInspectionQueue.js";
import { recordActivity } from "./activityRecord.js";
import { parseChangeScheduleRequest, type RequestedScheduleChange, type ScheduleChangeOutcome } from "./scheduleChange.js";
import { ModelRouter, type ComposerKnowledge, type MemoryWriteOutcome } from "./modelRouter.js";
import { checkAvailability, pinnedModel, readLocalModelConfig, stoppedBeforeFinishing } from "./localModel.js";
import { withChosenModel } from "./modelCatalog.js";
import { cardRecentlyBusy, isBigModel, knownHardware, modelOrderFor, noteBusyCard, taskKindFor, type Routing } from "./modelRouting.js";
import { buildCapabilityReply, trailingRequest } from "./replyComposer.js";
import { runAgent, type ActionAudit, type ToolOutcome } from "./agentLoop.js";
import { inOwnName } from "./requiredAction.js";
import { appNamedIn, driveNamedIn, readingsFor, readingsOnTheirOwnLines, readMachineStatus, runTool, type AgentLens, type ToolContext } from "./agentTools.js";
import type { TodoAccess } from "./todoTools.js";
import type { CalendarAccess } from "./calendarTools.js";
import type { BusinessAccess } from "./businessTools.js";
import type { GrowthAccess } from "./growthTools.js";
import type { readTelemetry } from "./systemTelemetry.js";
import type { UnrealInspectionRequest, UnrealInspectionOutcome } from "./unrealInspectionQueue.js";
import { readWorkspaceFile, resolveInWorkspace, workspaceRoot, writeWorkspaceFile } from "./workspace.js";
import { commandsArmed } from "./commandRunner.js";
import { checkTurnPages } from "./turnPageCheck.js";
import { readdirSync } from "node:fs";
import path from "node:path";
import { asksForMoreThanTests, asksToRunTests } from "./testRunner.js";
import { answerAboutItself } from "./aboutItself.js";
import { answerDevTask } from "./devChat.js";
import type { DevChange } from "./devRunner.js";
import { isUnrealGameOpen, unrealProject, unrealRequest } from "./unrealProject.js";
import { describeUnrealLog, readUnrealLog, unrealLogRequest } from "./unrealLog.js";
import { gameSettingRequest, gameSettingsFile, readGameSettings, refusedValue, settingsList, withSetting } from "./gameSettings.js";
import { nothingWasStarted } from "./workRequests.js";
import { changesSomething } from "./toolPermissions.js";
import { convertUnits } from "./unitConversion.js";
import { answerArithmeticQuestion } from "./arithmeticQuestion.js";
import { answerClockQuestion } from "./clockQuestion.js";
import type { RunningApp, StartResult } from "./appRunner.js";
import { clearRunningTool, setActivity } from "./agentActivity.js";
import { gitReplyForChat, parseGitLookup } from "./gitTools.js";
import { parseDatabaseLookup } from "./sqliteDatabases.js";
import { readConnection } from "./databaseConnections.js";
import { splitServerTarget } from "./serverDatabases.js";
import { enterStage } from "./reasoningStage.js";
import { isContinuationRequest, looksDeclarative, looksLikeScheduleRequest } from "./requestAnalysis.js";
import { asksAboutTheScreen, planProject } from "@ascend/shared";
import { asksForAReading, asksForWordsInTheReply, asksToChangeAProject, classifyIntent, wantsASummary, wantsTodo, wantsToStopAnApp, wantsWebSearch } from "./actionIntent.js";
import { workspaceFolderNames } from "./projectContext.js";
import { asksForAPlan, detectTaskType } from "./taskPlanning.js";
import { describeOpened, parseOpenRequest } from "./openSiteRequest.js";
import { openInBrowser, type OpenResult } from "./openInBrowser.js";
import { getResumableTask, recordTask, updateTask } from "./taskStore.js";
import { firstLine, planReport, planSteps, stepSucceeded, type StepOutcome } from "./workPlan.js";
import { changeWholeFiles, earlierTry } from "./wholeFileChange.js";
import { readChangeJournal } from "./changeJournal.js";
import { goneAfterStep, goneItemsNote, missingAfterStep, missingFilesNote, watchingStep } from "./stepWorld.js";
import { archiveIfInterrupted, recordFinishedTask, runTrackedTask, stepsSince } from "./taskHistory.js";
import {
  approvesTheSend,
  clearPendingConfirmation,
  consumePendingConfirmation,
  describePendingAction,
  getPendingConfirmation,
  isAffirmative,
  isDecline,
  recordPendingConfirmation,
  type PendingConfirmation
} from "./pendingConfirmation.js";
import {
  describeHeldMessage, linkedPhone, messageProblem, phoneLinkProblem, phoneLinkStatus, sendingTools, type MessagingDeps
} from "./messaging.js";
import { parseDirectMessage } from "./messageRequest.js";
import { randomUUID } from "node:crypto";
import { addSchedule, describeCadence, listSchedules } from "./scheduleStore.js";
import { parseReminderRequest } from "./scheduleRequest.js";
import { answerWeekdayQuestion } from "./dateMath.js";
import { summarizeDocument, type GenerateText } from "./summarize.js";
import { lookAtImages, type VisionImage, type VisionResult } from "./vision.js";
import { describeEmailAccount } from "./emailAccount.js";
import {
  isLastAskRequest, isListMemoriesRequest, isListSchedulesRequest, isListAppsRequest, isListWorkspaceRequest, isRunningAppsRequest,
  parseForgetRequest,
  parseNthThingRequest, parsePinRequest,
  parseRemoveScheduleRequest, parseToggleScheduleRequest
} from "./memoryRequests.js";
import { matchMemories, withoutForgotten, type ForgottenFact } from "./factWording.js";
import { savedConversations } from "./conversationStore.js";
import { parseChatRecall, recallReply } from "./chatRecall.js";
import { isNotANewWebApp } from "./workRequests.js";
import { activeProject, noteProjectTouched, resolveFilePronoun, resolveProjectReference } from "./activeProject.js";
import { contentToKeep, pageToKeep } from "./pageSave.js";
import { fetchRawPage, readablePage, type RawFetchOutcome } from "./webFetch.js";
import { engineFetch } from "./engineFetch.js";
import { declinesTheTask, insistOnTheTask } from "./declines.js";
import { recordModelDecline } from "./modelUsage.js";
import type { ProjectRecall } from "./projectRecall.js";
import type { CategoryMemories } from "./memoryByCategory.js";

/** Worth another try only where something may yet change: not after an install is needed, or a load has failed. */
const tryAgain = (reason: string): string => /\binstall\b|could not be loaded by the model engine/i.test(reason) ? "" : " Try again in a moment; the model may still be starting.";

export type OrchestratorInput = {
  mode: "general" | "build" | "code" | "debug" | "research" | "plan" | "coding" | "business" | "creator";
  userMessage: string;
  /** Present only when there is a session to report live tool activity against. */
  sessionId?: string;
  memoryContext?: Array<{ id?: string; title: string; body: string; pinned?: boolean; createdAt?: string }>;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  /** What actually happened to memory this turn; see MemoryWriteOutcome. */
  memoryWrite?: MemoryWriteOutcome;
  /** Knowledge passages available to ground an answer. */
  knowledge?: ComposerKnowledge[];
  /**
   * Writes a fact to memory for the "remember" tool. Omitted when there is
   * nowhere to write, in which case the tool reports that nothing was saved
   * rather than the assistant claiming otherwise. "duplicate" is a success —
   * the fact is already there — not a failure to report as one.
   */
  saveMemory?: (fact: string) => "saved" | "duplicate" | "empty";
  /** Removes a saved memory by id, for the "forget" tool. */
  forgetMemory?: (id: string) => boolean;
  /** Removes an older memory the person said a newer one replaces; see replaceOlderMemory. */
  replaceMemory?: (id: string) => boolean;
  /** The Tasks screen's list, for the to-do tools; absent without a session. */
  todo?: TodoAccess;
  calendar?: CalendarAccess;
  /** The caller's business books, for the business tools; absent without a session. */
  business?: BusinessAccess;
  /** The caller's goals, flashcards and career log, for the growth tools; absent without a session. */
  growth?: GrowthAccess;
  /** Facts the user asked to forget this session; see ComposerInput.forgottenFacts. */
  forgottenFacts?: ForgottenFact[];
  /** The file "it" means this turn; see resolveFilePronoun. Set by the orchestrator. */
  impliedFile?: string;
  /**
   * The agent the user made active, already checked against the catalogue.
   * Reaches the model as a lens on the system prompt; see describeAgentLens.
   */
  agent?: AgentLens;
  /**
   * Every memory in the session, for the forget flow. memoryContext is the
   * newest few, chosen for the model's prompt; a request to forget something
   * older than those must still find it.
   */
  listMemories?: () => Array<{ id: string; body: string; pinned?: boolean }>;
  /**
   * What is known about the project a request is about (projectRecall.ts): read from the store by the
   * caller, given to the model with the question. `workingIn` is the workspace project the
   * conversation is in.
   */
  recallProject?: (request: string, workingIn: string | null) => ProjectRecall | null;
  /** The memories filed under one category, for search_memory and list_memories (memoryByCategory.ts). */
  memoriesInCategory?: (name: string) => CategoryMemories;
  /** Clears the session's memory, for "forget everything". Returns how many went. */
  forgetAllMemories?: () => number;
  /** The machine's schedules, described, for "what schedules do I have". */
  listSchedules?: () => Array<{ id: string; name: string; cadenceLabel: string; actionLabel: string; enabled: boolean }>;
  /** Apps build_app has written to the workspace, for "what apps have I built". */
  listApps?: () => Array<{ name: string; running: boolean; url: string | null }>;
  /** Deletes a built app's folder, for "delete the X app". */
  deleteApp?: (name: string) => boolean;
  /** Removes a schedule by id, for "cancel my daily reminder". */
  removeSchedule?: (id: string) => boolean;
  /** Pauses or resumes a schedule by id, for "turn off the 9am reminder". */
  setScheduleEnabled?: (id: string, enabled: boolean) => boolean;
  /** Changes a schedule in place, for "move my 9am reminder to 10". */
  changeSchedule?: (id: string, change: RequestedScheduleChange) => ScheduleChangeOutcome;
  /** Documents in this session, for the document tools. */
  documents?: Array<{ id: string; title: string; body: string }>;
  /** Saves a new document, for the "write_document" tool. */
  saveDocument?: (title: string, body: string) => boolean;
  /** Replaces a document's body, for the "update_document" tool. */
  updateDocument?: (id: string, body: string) => boolean;
  /** Deletes a document, for the "delete_document" tool. */
  deleteDocument?: (id: string) => boolean;
  /** Pins or unpins a memory, for the "pin_memory" tool. */
  pinMemory?: (id: string, pinned: boolean) => boolean;
  /** What sending an approved text or email touches; the real ones when absent. See messaging.ts. */
  messaging?: MessagingDeps;
  /** One call to the local model with a prompt as written, for summarize_document. */
  generateText?: GenerateText;
  /** Images sent with this turn, decoded. See resolveImages. */
  images?: VisionImage[];
  /** Asks the vision model about images; the real local one when absent. Injected for tests. */
  vision?: (images: VisionImage[], question: string, cancel?: AbortSignal) => Promise<VisionResult>;
  /** Reads this machine's sensors; the real ones when absent. Injected for tests. */
  readTelemetry?: typeof readTelemetry;
  /** Read-only inspection of the connected Unreal Editor. */
  inspectUnreal?: (request: UnrealInspectionRequest, cancel?: AbortSignal) => Promise<UnrealInspectionOutcome>;
  /** Fetches a page as it is served; the real fetch when absent. Injected for tests. See resolveSavePage. */
  fetchPageAsServed?: (url: string) => Promise<RawFetchOutcome>;
  /** Opens a web address in the person's browser; the real launcher when absent. Injected for tests. See resolveOpenSite. */
  openUrl?: (url: string) => Promise<OpenResult>;
  /**
   * The model the user picked for this conversation. The usual choice if it
   * names none, or names one that is no longer installed (see modelCatalog).
   */
  model?: string;
  /** Launches a built app so it runs live; see appRunner. Forwarded to run_app and build_app. */
  launchApp?: (project: string) => Promise<StartResult>;
  stopApp?: (project: string) => boolean;
  runningApps?: () => RunningApp[];
  /** Writes an application with the local model, for requests no template covers. `cancel` is the turn's Stop. */
  authorApp?: (description: string, cancel?: AbortSignal) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;
  /**
   * Fired with each new piece of a generated reply, for callers that can show
   * it arriving. Optional throughout: without it every request is made and
   * answered exactly as before.
   *
   * Only ever fires on the branch that reaches a model. A reply quoted from
   * saved memory or a stored document is not generated a token at a time and
   * has nothing to stream — it is already whole when it is found.
   */
  onToken?: (text: string) => void;
  /**
   * Everything streamed so far is to be thrown away: the reply is being asked for again (a model
   * that declined, see declines.ts). The finished reply replaces what streamed in any case; this
   * clears it while the new one arrives, rather than writing the second after the first.
   */
  onReset?: () => void;
  /**
   * True when nothing is watching this turn — a schedule firing on a timer
   * rather than someone sitting at the machine.
   *
   * Command access is withheld whatever the arming window says. Switching
   * machine control on is a grant for working at the machine; a scheduled run
   * must not inherit it merely because the window happens to still be open
   * when the timer fires.
   */
  unattended?: boolean;
  /**
   * Stops this turn: the user pressed Stop, or their browser went away.
   *
   * Real cancellation rather than a discarded result. A local model can hold
   * the GPU for a minute, so throwing the reply away while it kept generating
   * would leave the whole cost and remove only the benefit.
   *
   * Every model call a turn makes takes it: the agent loop's, the vision
   * model's, and the ones the tools make - a summary, app authoring.
   */
  cancel?: AbortSignal;
  /** This turn is one step of a plan (workPlan.ts), so it is not split into steps again. */
  partOfPlan?: boolean;
  /** For the model, not from the person: see ToolContext.notes. */
  modelNotes?: string;
  /** This turn writes the code of a development task: see ToolContext.developmentStep. */
  developmentStep?: boolean;
};

export type OrchestratorResult = {
  model: string;
  assistantMessage: string;
  inputTokens: number;
  outputTokens: number;
  /** How the reply was produced. */
  strategy: string;
  /** The text a build should be generated from, when this was a build request. */
  buildRequest?: string;
  /**
   * Tools the assistant actually called, in order, each with whether it
   * achieved anything. Empty when it used none.
   */
  toolsUsed?: ToolOutcome[];
  /**
   * A destructive action waiting on the user's approval.
   *
   * Present only when the permission gate refused something this turn. The
   * client renders a confirmation dialog from it; without this the refusal
   * is only a sentence in the reply, and the user has to know to type "yes".
   */
  pendingConfirmation?: { tool: string; verb: string; target: string };
  /** Memory ids the reply was actually grounded on, not merely retrieved. */
  groundedOn: string[];
  /** Conversation turns the reply was actually grounded on, not merely sent. */
  groundedOnHistory: number;
  /** Which kind of task this was read as, and so why the model that answered was chosen (modelRouting.ts). */
  routing?: Routing;
  /** What the agent loop recorded about intent, tool activity and retries. */
  actionAudit?: ActionAudit;
};

const modelRouter = new ModelRouter();

/** A request this long is a brief, worth keeping as a file when the model could not take it in. */
const longRequest = 6000;

function keepLongRequest(message: string): string {
  if (message.length <= longRequest) return "";
  const name = `briefs/brief-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.md`;
  if (!writeWorkspaceFile(name, message).ok) return "";
  return ` Your message is saved as ${name} in the workspace, so nothing is lost. `
    + `Ask me to "summarize ${name}" (I read that in parts), then give me one step from it at a time.`;
}

export async function runAssistantOrchestrator(
  input: OrchestratorInput
): Promise<OrchestratorResult> {
  // A step of a task or of a plan is checked by the turn it belongs to.
  if (input.developmentStep || input.partOfPlan) return recordedTurn(input);
  const since = new Date().toISOString();
  const result = await recordedTurn(input);
  // A project's own server is not started by a run nobody is watching.
  const pages = await checkTurnPages(since, commandsArmed() && !input.unattended);
  if (!pages) return result;
  return { ...result, assistantMessage: [pages.warning, result.assistantMessage, pages.note].filter(Boolean).join("\n\n") };
}

async function recordedTurn(
  input: OrchestratorInput
): Promise<OrchestratorResult> {
  const sessionId = input.sessionId;
  // "Did you actually change any files?" is answered from the record of what was written; see changeReport.ts.
  if (sessionId && asksWhatItChanged(input.userMessage)) {
    const report = whatItChanged(sessionId);
    if (report) return deterministicResult(input.userMessage, report, "record");
  }
  const startedAt = Date.now();
  const result = await answerTurn(input);
  if (sessionId) noteTurn(sessionId, startedAt, (result.toolsUsed ?? []).map((used) => (typeof used === "string" ? used : used.name)));
  return result;
}

async function answerTurn(
  input: OrchestratorInput
): Promise<OrchestratorResult> {
  // An affirmative answers the offer that is actually standing, or it is
  // ordinary conversation. Consumed rather than merely read, so one "yes"
  // cannot authorise a second destructive action later in the same session.
  //
  // A null here is a real answer: "yes" with nothing pending grants nothing
  // at all, which is the whole point of holding the offer rather than
  // trusting the word on its own. Checked before continuation because the
  // two overlap — "do it" is both — and answering a standing offer to delete
  // something is the more specific reading.
  // "send it" counts too, but only for a message waiting to be sent: it must
  // never approve a deletion. See approvesTheSend.
  const approving = input.sessionId && (isAffirmative(input.userMessage)
      || (approvesTheSend(input.userMessage) && sendingTools.has(getPendingConfirmation(input.sessionId)?.tool ?? "")))
    ? consumePendingConfirmation(input.sessionId)
    : null;

  // The person's answer to a held action goes in the activity record (activityRecord.ts): which
  // action, in the confirmation's own words, never its target.
  if (input.sessionId) {
    const answered = approving ?? (isDecline(input.userMessage) ? getPendingConfirmation(input.sessionId) : null);
    if (answered) {
      recordActivity(input.sessionId, {
        tool: answered.tool,
        outcome: approving ? "approved" : "declined",
        action: describePendingAction(answered).verb
      });
    }
  }

  // Building something in a project here is a saved task with checked steps (devChat.ts). Before
  // "continue" is read below, because a task in hand is what it means.
  const developing = await resolveDevTask(input, approving);
  if (developing) return developing;

  // A continuation carries no content of its own — "do it" is two words with
  // nothing to act on. What it means is entirely in the task it refers back
  // to, so that task's request is what the rest of this function works from.
  //
  // When nothing is resumable the message is left exactly as it arrived. It
  // then reaches the composer's vague branch and asks what to do, which is
  // the honest answer: inventing a task here to look responsive is the
  // failure this whole store exists to prevent.
  const resuming = input.sessionId && !approving && isContinuationRequest(input.userMessage)
    ? getResumableTask(input.sessionId)
    : null;

  const effectiveMessage = approving
    ? approving.request
    : resuming
      ? resuming.request
      : input.userMessage;

  if (resuming && input.sessionId) {
    updateTask(input.sessionId, { status: "executing" });
  }

  // Nobody is watching a timer, so it runs no code. Said in those words and counted as not done:
  // left to a model, a scheduled "check the build" got a general plan and was recorded as "Ran".
  if (input.unattended && asksToRunCodeAlone.test(effectiveMessage.trim())) {
    return deterministicResult(effectiveMessage, "A scheduled run cannot build, test or open a project, because nobody is watching it. Nothing was run. Ask me in the chat and I will do it then, or make this a reminder.", "cannot");
  }

  // "what version are you", "undo that", "stop", "did you finish": the app knows; a model does not.
  if (!approving && !resuming && !input.unattended) {
    const held = input.sessionId ? getPendingConfirmation(input.sessionId) : null;
    const about = await answerAboutItself(effectiveMessage, {
      waitingFor: held ? `${describePendingAction(held).verb.toLowerCase()}: ${describePendingAction(held).target}` : null,
      games: unrealFolders(),
      ...(input.runningApps ? { runningApps: input.runningApps } : {})
    });
    if (about) return deterministicResult(effectiveMessage, about.text, about.strategy);
  }

  // "add a cube to the level": a change in the editor, held for a yes. See unrealEditorChanges.ts.
  const editing = await resolveEditorChange(input, approving, effectiveMessage);
  if (editing) return editing;

  // "build CatfightUE", "open my game": the project says how, so no model is needed. Before the
  // steps below, which would take "build and open it" apart and lose what "it" was.
  const unreal = !approving && !resuming
    ? resolveGameSettings(input, effectiveMessage) ?? await resolveUnrealGame(input, effectiveMessage)
    : null;
  if (unreal) return unreal;

  // Several things asked for in order are done as steps, each its own turn through everything
  // below, each checked, and reported together; see workPlan.ts. Not while answering a yes (that
  // is one held action), and not inside a step.
  if (!approving && !input.partOfPlan) {
    const steps = planSteps(effectiveMessage);
    if (steps.length >= 2) return runPlan(input, steps);
  }

  // A text or an email the user has just approved, or turned down.
  const sending = await resolveSendMessage(input, approving, effectiveMessage);
  if (sending) return sending;

  // A project's tests the user has just approved running, or turned down.
  const testing = await resolveRunTests(input, approving, effectiveMessage);
  if (testing) return testing;

  // A change to a database the user has just approved, or turned down.
  const changing = await resolveChangeDatabase(input, approving, effectiveMessage);
  if (changing) return changing;

  // "git status", "show the last 5 commits in my-app": git's own answer, no model.
  const gitLookup = await resolveGitLookup(input, effectiveMessage);
  if (gitLookup) return gitLookup;

  // "list databases", "what's in shop.db": the database's own answer, no model.
  const databaseLookup = approving ? null : await resolveDatabaseLookup(input, effectiveMessage);
  if (databaseLookup) return databaseLookup;

  // Images sent with the message go to the vision model with the question.
  const looking = !approving && !resuming ? await resolveImages(input) : null;
  if (looking) return looking;

  // A text or an email that says who and what outright is held for approval
  // without the model writing it; see resolveDirectMessage.
  const direct = !approving && !resuming ? resolveDirectMessage(input) : null;
  if (direct) return direct;

  // Forgetting is done here, deterministically, and never by the model.
  //
  // It used to reach the agent loop like any other request, and the loop is
  // the wrong place for it. Caught live: "forget that my printer is on the
  // second floor" went to the model, which called forget with an empty fact,
  // was told to fill it in, and answered with a call to every one of the
  // twenty tools on offer, in the order they were listed. The loop ran them:
  // it built an app called "Forget", rendered a video and installed a global
  // npm package through run_command - on a request to delete one sentence.
  // Nothing about that request needs a model. The memories are a list, the
  // request names one, and the only decision is the user's.
  const forgetting = resolveForget(input, approving, effectiveMessage);
  if (forgetting) return forgetting;

  // "my api port is 9090" saved while "my api port is 8080" was already there:
  // asked which stands, never replaced on a guess (TASKS P3-3).
  const conflicting = resolveMemoryConflict(input, approving, effectiveMessage);
  if (conflicting) return conflicting;

  // "delete my Scratch document" - a destructive doc op. Left to the model it
  // called delete_document, got "needs confirmation", retried with placeholder
  // titles across four rounds, invented a confirm_action tool and returned an
  // empty reply, and the document was never removed. Handled here with the same
  // confirm-then-do flow as forget.
  const deletingDocument = resolveDeleteDocument(input, approving, effectiveMessage);
  if (deletingDocument) return deletingDocument;

  const pinning = resolvePin(input, approving, effectiveMessage);
  if (pinning) return pinning;

  const listing = resolveListMemories(input, approving, effectiveMessage);
  if (listing) return listing;

  const recap = resolveLastAsk(input, approving, effectiveMessage);
  if (recap) return recap;

  // "what code word did I mention in an earlier chat?" - searched here; see chatRecall.ts.
  const recalled = resolveChatRecall(input, approving, effectiveMessage);
  if (recalled) return recalled;

  const schedules = resolveListSchedules(input, approving, effectiveMessage);
  if (schedules) return schedules;

  // "what apps have I built" - a workspace listing, off the model.
  const apps = resolveListApps(input, approving, effectiveMessage);
  if (apps) return apps;

  // "list the files in my workspace" - the same, for everything at the top.
  const workspaceListing = await resolveListWorkspace(approving, effectiveMessage);
  if (workspaceListing) return workspaceListing;

  // "read notes.txt" - a workspace file shown as it is, off the model.
  const fileShown = await resolveReadFile(approving, effectiveMessage);
  if (fileShown) return fileShown;

  // "stop the calculator app" - a lookup among the running apps and one call.
  const stopping = resolveStopApp(input, approving, effectiveMessage);
  if (stopping) return stopping;

  // "delete the recipe box app" - a destructive folder removal, confirm-then-do.
  const deletingApp = resolveDeleteApp(input, approving, effectiveMessage);
  if (deletingApp) return deletingApp;

  // "cancel my daily reminder" answered "Got it." and cancelled nothing; "turn
  // off the 9am reminder" called add_schedule and made a second one. Both are
  // decided here now: a confirm-then-do cancel, and a reversible pause/resume.
  const removingSchedule = resolveRemoveSchedule(input, approving, effectiveMessage);
  if (removingSchedule) return removingSchedule;

  const togglingSchedule = resolveToggleSchedule(input, approving, effectiveMessage);
  if (togglingSchedule) return togglingSchedule;

  // "move my 9am reminder to 10" made a second reminder at 10 and kept the
  // one at 9. Changed in place here; see scheduleChange.ts.
  const changingSchedule = resolveChangeSchedule(input, approving, effectiveMessage);
  if (changingSchedule) return changingSchedule;

  // "every day at 9:15 am remind me to drink water" - saved here when the
  // words and the timing are all there; see resolveCreateReminder.
  const reminding = resolveCreateReminder(input, approving, effectiveMessage);
  if (reminding) return reminding;

  // "convert 5 miles to kilometers" - a table lookup and a multiplication.
  // Asked of the model it came back as 44.5, as 20°C for 70°F, and as a bare
  // formula; worked out here it is exact every time. See unitConversion.ts.
  const conversion = approving ? null : convertUnits(effectiveMessage);
  if (conversion) return deterministicResult(effectiveMessage, conversion.text, "conversion");

  // "what is 487 times 263?" - a sum. Handed to the model it had to call the
  // calculator and say what came back: 377 seconds, then 531, on a PC with no
  // graphics card. The calculator is exact and instant; the model was only
  // ever the way to reach it. See arithmeticQuestion.ts.
  const sum = approving ? null : answerArithmeticQuestion(effectiveMessage);
  if (sum) return deterministicResult(effectiveMessage, sum, "arithmetic");

  // "what day of the week is December 25, 2026?" - a calendar lookup. The
  // model answered Sunday, Wednesday and Thursday in three runs; it is a
  // Friday. See answerWeekdayQuestion.
  const weekday = approving ? null : answerWeekdayQuestion(effectiveMessage, new Date());
  if (weekday) return deterministicResult(effectiveMessage, weekday, "calendar");

  // "what's today's date?" and "what time is it?" - a reading off the clock.
  // Handed to the model it had to call current_datetime and say what came
  // back: 113 seconds on a PC with no graphics card, and a tool it has called
  // twice and then denied ("Today's date is not recorded"). See clockQuestion.ts.
  const clock = approving ? null : answerClockQuestion(effectiveMessage, new Date());
  if (clock) return deterministicResult(effectiveMessage, clock, "calendar");

  // "fetch https://example.com and save it to example.html" - the page, kept
  // exactly as it is served. Left to the model the file held "<html></html>"
  // and the reply said it held the page; see resolveSavePage.
  const savingPage = await resolveSavePage(input, approving, effectiveMessage);
  if (savingPage) return savingPage;

  // "open spotify.com, and stream all the songs from the band X" - the page, or the service's search,
  // opened in the person's browser. With no model that sentence came back as a four-step plan, and
  // with one it depended on the model reaching for a shell command; see resolveOpenSite.
  const openingSite = await resolveOpenSite(input, approving, effectiveMessage);
  if (openingSite) return openingSite;

  // "save a document called X with the text Y" is a list operation, not a
  // reasoning one: a title and a body, straight into the store. Left to the
  // model it reached for write_file (an X.txt in the workspace), then
  // update_document (which will not create), then flailed - never write_document.
  const savingDocument = resolveSaveDocument(input, approving, effectiveMessage);
  if (savingDocument) return savingDocument;

  // "add to my Roadmap document: ..." — left to the model it fumbled
  // update_document's arguments across four rounds and reported confusion.
  const appendingDocument = resolveAppendDocument(input, approving, effectiveMessage);
  if (appendingDocument) return appendingDocument;

  // "summarize the Harbor Town Handbook" - a saved document named outright,
  // read in full and summarized here; see resolveDocumentSummary.
  const summarizing = approving ? null : await resolveDocumentSummary(input, effectiveMessage);
  if (summarizing) return summarizing;

  // "how much memory is my computer using?" - the answer is the reading.
  // Given the readings with the question, the model still answered a few
  // turns in with the date and time: the question said "right now", and so
  // does the sentence giving it the date. A reading is not a judgement call.
  // Advice about one ("why is it slow?", "is 80°C too hot?") still goes to
  // the model, with the readings - see asksForAReading.
  if (!approving && asksForAReading(effectiveMessage)) {
    const readings = await readMachineStatus(input.readTelemetry ? { readTelemetry: input.readTelemetry } : {}, driveNamedIn(effectiveMessage));
    return deterministicResult(effectiveMessage, readingsOnTheirOwnLines(readingsFor(effectiveMessage, readings)), "reading");
  }

  // "search my documents for X" — left to the model it ran search_files and
  // read back workspace paths instead of the knowledge base.
  const searchingDocuments = resolveSearchDocuments(input, approving, effectiveMessage);
  if (searchingDocuments) return searchingDocuments;

  // "list my documents" is a list operation too; left to the model it ran
  // list_files and read back workspace paths instead of the knowledge base.
  const listingDocuments = resolveListDocuments(input, approving, effectiveMessage);
  if (listingDocuments) return listingDocuments;

  // "plan an app for X" is a plan, not a build. Left to the model it ran
  // build_app - build_app and plan_app both said "when the user wants something
  // built" - and built the app despite "do not build it yet". planProject is
  // deterministic, so the plan comes straight from it.
  const planningApp = resolvePlanApp(input, approving, effectiveMessage);
  if (planningApp) return planningApp;

  // Working out what was asked. Set here because this is the line that does
  // it, not a step announced before it starts.
  enterStage(input.sessionId, "understanding");

  const modelReply = await modelRouter.generate({
    mode: input.mode,
    userMessage: effectiveMessage,
    memoryContext: input.memoryContext,
    history: input.history,
    memoryWrite: input.memoryWrite,
    knowledge: input.knowledge,
    forgottenFacts: input.forgottenFacts
  });

  // "What can you do?" must describe what is actually wired up right now, so the
  // one branch whose answer depends on the backend asks before answering.
  if (modelReply.strategy === "capability") {
    const config = readLocalModelConfig();
    const availability = await checkAvailability(config);
    if (availability.available) {
      return {
        ...toResult(modelReply),
        assistantMessage: buildCapabilityReply(`local/${availability.model}`)
      };
    }
  }

  // The deterministic path had nothing, so try a local model if one is running.
  // Only this branch is eligible: a reply grounded in saved memory or a document
  // is an exact quote with a source, and must never be replaced by a generation.
  // Eligible when the deterministic path had no answer, and also when it fell
  // back to a generic plan for something that is not a build. "Explain what a
  // REST API is" was answered with "1. Clarify the end state ... 2. Identify the
  // highest-impact next move", which is a template, not an answer. Only a
  // "create" request produces an app, so only there is the plan worth keeping.
  // Every plan is now eligible, including a "create" one.
  //
  // That exception existed because a create request produced a scaffold the
  // model could not, so the deterministic plan was the better answer. The
  // assistant can build the app itself now, and keeping the exception made
  // build_app unreachable from a conversation: "build me an app to track
  // invoices" returned a four-step plan and never called the tool that would
  // have built it.
  const isPlan = modelReply.strategy === "plan";

  // A grounded answer or a confirmed save that only covers part of the
  // message is also eligible.
  //
  // Two live failures of the same shape. "Which database does my billing run
  // on, and what is today's date?" matched memory on the database, returned
  // that answer whole, and dropped the date half without a word. "Remember
  // that the server room door code is 4471. Then tell me every door code I
  // have saved." saved the fact and answered with a bare "Saved." — the
  // remember branch returns as soon as it recognises the opening clause and
  // never reads what follows. Both are covered by the same partial flag; the
  // agent can call search_memory, list_memories or current_datetime and
  // answer the rest, and if there is no model to ask, the partial reply below
  // still stands, because half an answer beats none.
  const isPartialAnswer = modelReply.partial === true
    && (modelReply.strategy === "answer" || modelReply.strategy === "acknowledge");

  if (modelReply.strategy === "no-answer" || isPlan || isPartialAnswer) {
    // When the deterministic path already found or just wrote the fact, hand
    // it over rather than making the model search for it again. Asked the
    // database and the date, memory had matched the database — and the
    // agent's own search_memory then came back empty and it reported the
    // database as unrecorded. Rediscovering a fact we are already holding is
    // a coin flip we do not need to take.
    const known = isPartialAnswer
      ? modelReply.strategy === "answer"
        ? modelReply.groundedOn.map((id) => input.memoryContext?.find((entry) => entry.id === id))
          .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
          .map((entry) => entry.body)
        // The acknowledge case: groundedOn is empty, since nothing was
        // searched — this was a write, not a retrieval. What was actually
        // written is what needs to be handed over instead.
        : input.memoryWrite?.savedBodies ?? []
      : [];

    // A "plan" reply's buildRequest is the merged text — the original request
    // plus a clarifying answer, when there was one — while input.userMessage
    // is only ever this single turn. Caught live: "Build me something to help
    // my business", then asked to clarify, answered "customers with email,
    // phone and company". The composer correctly merged those into one build
    // request and returned strategy "plan" — and the agent was then handed
    // only the current turn, "customers with email, phone and company", with
    // no idea it was ever about a build. It searched the user's documents for
    // "customers" and reported finding nothing. Passing the merged text here
    // is what the composer already computed and this branch already trusts;
    // not using it was passing up the answer sitting one line above.
    //
    // For a "create" plan specifically, the deterministic path has already
    // decided this is a build — that is the entire reason this branch exists.
    // The agent still gets to choose its own tool, and on the next attempt at
    // this exact scenario it chose plan_app over build_app: it worked out
    // what the app would contain, correctly, and then invented a description
    // of a "Build screen" with a "Plan" selector that this app does not have,
    // rather than building anything. Stating the right tool by name is the
    // same move already proven twice on this branch — the date stated
    // outright rather than left to current_datetime, a fact stated as already
    // saved rather than left to the model's own search — because a model that
    // is told what to do and does something else anyway is not fixed by
    // asking more politely; it is fixed by removing the choice that goes
    // wrong.
    // Naming a file to write is not asking for an app, however create-shaped
    // the sentence looks.
    //
    // "Create a file called launch-check.txt containing the single line: it
    // works" reaches the composer's create plan, because it does open with
    // "create". Instructing build_app from there set two parts of the system
    // against each other: agentLoop withholds the scaffolding tools from a
    // write that names its file, so the model was ordered to call a tool it
    // could not see, produced nothing, and the turn fell back to a generic
    // four-step plan. No file was written at all - worse than the spurious
    // build_app it replaced.
    //
    // The same classifier both sites already consult decides it, so they can
    // no longer disagree. classifyIntent tests generate before write, so
    // "build me a todo app" is untouched and keeps its instruction.
    //
    // "it" spelled out first, before this check and before the classifier
    // that decides how a failure is reported. Resolved only in the loop, "now
    // add a line saying omega to the end of it" was still no action to this
    // function: the composer's create plan got the build_app instruction
    // appended - "Do not stop at explaining what it would contain" - and the
    // word "contain" in that sentence made the loop's classifier read the
    // whole thing as a request for a file's contents, so the tools that
    // write were withheld from a request to write. See resolveFilePronoun.
    const impliedFile = resolveFilePronoun(effectiveMessage, input.sessionId);
    // The project, when no file was meant: "add a notes field to the plants",
    // "run its smoke test", "what files did that create?".
    const impliedProject = impliedFile ? null : resolveProjectReference(effectiveMessage, input.sessionId);
    const implied = impliedFile ?? impliedProject;
    const planIntent = classifyIntent(implied?.request ?? modelReply.buildRequest ?? "");
    const planWritesANamedFile = planIntent.kind === "write" && planIntent.hasTarget;
    // The build_app instruction goes only with a request for an app. The
    // composer's "create" plan fires on the word "build" anywhere, so "every
    // weekday at 8am ask me whether the build passed" - a schedule - reached
    // the model with "Call build_app with this" appended.
    // Nor with a request for a piece of writing. Live, "Write a short welcome
    // message for new members of a running club." reached the model with the
    // instruction appended, and it built - or said it could not build - a
    // "Welcome Message App" in three runs of four.
    const planWantsAnApp = (planIntent.kind === "generate"
      || (planIntent.kind === undefined && !looksLikeScheduleRequest(modelReply.buildRequest ?? "")))
      && !asksForWordsInTheReply(modelReply.buildRequest ?? "")
      // Nor with a to-do: "add buy milk to my to-do list" reached the model told to build an app. Nor
      // with a change to a project that is here, which is not a new app.
      && !wantsTodo(modelReply.buildRequest ?? "")
      // Nor with an engine game or work on what is already here; see workRequests.ts.
      && !isNotANewWebApp(modelReply.buildRequest ?? "")
      && !asksToChangeAProject(modelReply.buildRequest ?? "", workspaceFolderNames());

    // A remembered fact with a trailing request: the trailing clause is what
    // the model is asked, with the fact marked as already stored. Handed the
    // whole sentence, the model called remember a second time on one run and
    // answered "No changes were made." on the next - the save it was reading
    // about had already happened without it. And when the trailing clause
    // is itself a list of what is saved, no model is needed at all.
    const trailing = isPartialAnswer && modelReply.strategy === "acknowledge"
      ? trailingRequest(input.userMessage)
      : null;
    if (trailing && input.sessionId && isListMemoriesRequest(trailing)) {
      const listed = resolveListMemories(input, null, trailing);
      if (listed) {
        return { ...listed, assistantMessage: `Saved.\n\n${listed.assistantMessage}`, strategy: "acknowledge" };
      }
    }

    const question = implied
      ? implied.request
      : isPlan && modelReply.buildRequest
        ? modelReply.planTaskType === "create" && !planWritesANamedFile && planWantsAnApp
          ? `${modelReply.buildRequest}\n\nCall build_app with this. Not plan_app — the user wants it `
            + `actually built, not described. Do not stop at explaining what it would contain.`
          : modelReply.buildRequest
        : trailing ?? undefined;

    // This branch is where real work happens — it is the one that reaches the
    // agent and its tools. Recording here rather than on every turn keeps the
    // store to things there is actually something to resume, instead of
    // filing a "task" for every greeting.
    const attemptStartedAt = new Date().toISOString();
    if (input.sessionId && !resuming) {
      // The task this replaces, if it never finished, goes into the history
      // as interrupted rather than being overwritten without a trace.
      archiveIfInterrupted(input.sessionId);
      recordTask(input.sessionId, {
        request: effectiveMessage,
        taskType: detectTaskType(effectiveMessage),
        status: "executing"
      });
    }

    const attempt = await runTrackedTask(input.sessionId, attemptStartedAt, () => answerWithLocalModel(
      { ...input, userMessage: effectiveMessage, ...(impliedFile ? { impliedFile: impliedFile.file } : {}) },
      known,
      question,
      // Authorised for this turn only, and only for the exact tool the user
      // was asked about. An approval does not become a standing permission.
      approving ? new Set([approving.tool]) : undefined,
      // And only for the call they were shown, once; see approvedCall in agentTools.ts.
      approving ? { tool: approving.tool, arguments: approving.arguments } : undefined
    ));
    const generated = attempt.ok ? attempt : null;

    // The gate refused something. Hold the offer open so the user's "yes"
    // has a specific action to attach to, rather than being read as blanket
    // permission for whatever comes next.
    if (input.sessionId && generated?.awaitingConfirmation) {
      recordPendingConfirmation(input.sessionId, {
        tool: generated.awaitingConfirmation.tool,
        arguments: generated.awaitingConfirmation.arguments,
        request: effectiveMessage
      });
    }

    if (input.sessionId) {
      const ended = updateTask(input.sessionId, attempt.ok
        ? {
          status: "succeeded",
          // Names only: the task store is a record of what ran, not the
          // source of a user-facing label.
          toolsUsed: attempt.toolsUsed.map((used) => used.name),
          lastResult: attempt.text
        }
        // What actually happened, which the Task center shows as the reason.
        // This was "No local model was available to run this" for every
        // failure - including a model that was installed, loaded, and still
        // writing when the time ran out. Blocked when the work never ran (no
        // model could take it, or it was stopped); failed when a model took it
        // and came back without an answer. Resumable either way, rather than
        // quietly dropped.
        : { status: attempt.kind === "failed" ? "failed" : "blocked", error: attempt.reason });
      if (ended) recordFinishedTask(input.sessionId, ended, stepsSince(input.sessionId, attemptStartedAt));
    }

    // Read back rather than reconstructed, so what the dialog offers is
    // exactly what a later approval will consume.
    const nowPending = input.sessionId ? getPendingConfirmation(input.sessionId) : null;
    const described = nowPending ? describePendingAction(nowPending) : null;

    // Stopped by the user, and said as that whatever was asked. Everything
    // below answers for a model that failed, and the composer's fallback
    // would be kept in the transcript as the reply to a turn the user ended.
    if (!attempt.ok && attempt.kind === "stopped") {
      const stopped = deterministicResult(effectiveMessage, attempt.reason, "stopped");
      return attempt.actionAudit ? { ...stopped, actionAudit: attempt.actionAudit } : stopped;
    }

    // An order the model could not carry out is reported as that. The
    // fallback below is the composer's reply, and for a "plan" it is a
    // generic four-step template - "1. Write down what done looks like for
    // now add a line saying omega to the end of it" was returned, verbatim,
    // for a request to append one line to a file.
    //
    // A create plan is the exception: with no model at all, the deterministic
    // generator still builds it from the "Build this" control, so the plan is
    // a real deliverable there rather than a template.
    // A web lookup with the model down must not fall through to the composer's
    // task plan. "search the web for the official Node.js release schedule"
    // came back as a four-step deploy checklist, because "release" reads as a
    // deploy task and the plan is the composer's model-unavailable fallback.
    // The search needs the model to drive it, so say plainly it could not run.
    // "Isn't available" only when that is what happened: a model that timed
    // out, or ran past its length limit, was there.
    if (!attempt.ok && isPlan && wantsWebSearch(effectiveMessage)) {
      const text = attempt.kind === "unavailable"
        ? "I couldn't run that web search just now - the local model that drives it isn't "
          + "available. Nothing was changed, and no plan was made. Try again in a moment."
        : `I couldn't finish that web search. ${attempt.reason} Nothing was changed, and no plan was made.`
          + (attempt.final ? "" : " Try again in a moment.");
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: [],
        groundedOnHistory: 0
      };
    }

    const failedIntent = classifyIntent(implied?.request ?? effectiveMessage);
    const deterministicBuild = isPlan && modelReply.planTaskType === "create" && Boolean(modelReply.buildRequest)
      && failedIntent.kind !== "write";

    // The graphics card was too busy for the models tried. Said as that, with
    // what to do about it: the owner got "the local model did not manage to
    // carry it out" on 2026-12-02 while OBS had the card, and went looking at
    // the model. A model that changed something first never gets here - the
    // loop answers with what it did (reportWhatWasDone).
    if (!attempt.ok && attempt.busyCard && !deterministicBuild) {
      const text = "I couldn't do that just now - your graphics card is too busy. Another program is most likely "
        + "using it (OBS or a game, for example). Nothing was changed. Close that program and try again.";
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: [],
        groundedOnHistory: 0
      };
    }

    // A long brief reads as an order too, and goes on to where it is kept.
    if (!generated && !deterministicBuild && failedIntent.action && effectiveMessage.length <= longRequest) {
      const text = "I could not complete that. The local model did not manage to carry it out - "
        + "nothing was changed. Try again, or say the file or command in full.";
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: [],
        groundedOnHistory: 0
      };
    }

    // A model that took the work and came back without an answer - out of
    // time, or past its length limit - says so, and why. The composer's reply
    // is the fallback for when there is no model at all, and for a plan it is
    // the generic four-step template: once the time limit could reach a
    // streamed reply, a checklist that had been on screen for the whole limit
    // was replaced by "1. Clarify the end state for the short checklist..."
    // with nothing to say the model had run out of time. Any part already
    // answered from the user's own notes is still given.
    // A long brief is not a build the composer can stand in for: its four-step template said nothing about it.
    if (!attempt.ok && attempt.kind === "failed" && (!deterministicBuild || effectiveMessage.length > longRequest)) {
      const answered = isPartialAnswer ? modelReply.output : "";
      // Not where trying again would be refused the same way.
      const again = attempt.final ? "" : " Try again in a moment.";
      // A brief too long to read in one go is kept rather than lost, and there is a next step that works on it.
      const kept = keepLongRequest(effectiveMessage);
      const text = (answered
        ? `${answered}\n\nI couldn't finish the rest. ${attempt.reason}${again}`
        : `I couldn't finish that. ${attempt.reason}${again}`) + kept;
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: answered ? modelReply.groundedOn : [],
        groundedOnHistory: 0
      };
    }

    // The composer's generic plan is a reply to a request for a plan, and to nothing else. With no
    // model able to take a request that is not one - "open spotify.com, and stream all the songs from
    // the band X", "explain what a REST API is" - it was shown anyway, as though it were the answer,
    // under a status bar that said Online (that chip says the API is up, not that a model is). Say
    // what happened instead, with the reason the model could not take it, and make no plan in its
    // place. "Unavailable" is also every installed model having come back with nothing at all.
    if (!attempt.ok && attempt.kind === "unavailable" && isPlan && modelReply.planTaskType === "generic" && !asksForAPlan(effectiveMessage)) {
      const again = tryAgain(attempt.reason);
      const text = `I couldn't answer that just now. ${attempt.reason} Nothing was changed, and I did not make a plan in its place.${again}`;
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: [],
        groundedOnHistory: 0
      };
    }

    // A question that nothing saved answers, with no model to put it to, was answered "I don't
    // have anything saved that answers that yet" - true, and not the reason: the model is the
    // thing missing, and the reply read as if the assistant only ever answers from notes.
    // Say what happened, with the reason the model could not take it, and keep the offer to
    // remember what the person tells it.
    if (!attempt.ok && attempt.kind === "unavailable" && modelReply.strategy === "no-answer") {
      const again = tryAgain(attempt.reason);
      const text = `I couldn't answer that just now. ${attempt.reason} Nothing saved on this PC answers it either - tell me and I'll keep it.${again}`;
      return {
        model: "memory",
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        strategy: "failed",
        toolsUsed: [],
        ...(!attempt.ok && attempt.actionAudit ? { actionAudit: attempt.actionAudit } : {}),
        groundedOn: [],
        groundedOnHistory: 0
      };
    }

    if (generated) {
      // A message held for approval is shown as itself, word for word, and
      // the model's own account of it is set aside: a model asked to repeat a
      // message back can quietly reword it, and the approval has to be of the
      // words that will actually go. Only this turn's own offer, never one
      // left standing from earlier.
      const heldMessage = nowPending && generated.awaitingConfirmation && sendingTools.has(nowPending.tool)
        ? describeHeldMessage(nowPending.tool, nowPending.arguments, describeEmailAccount(), linkedPhone(input.messaging ?? {}))
        : null;
      // A long brief the model could not act on is kept, with a next step, rather than ending at "nothing was done".
      const briefNotTaken = effectiveMessage.length > longRequest
        // Nor with "which file do you mean?": a brief of pages was not a question about one file.
        && (["no-tool-failure", "clarified"].includes(generated.actionAudit?.outcome ?? "") || generated.text === nothingWasStarted);
      const kept = briefNotTaken ? keepLongRequest(effectiveMessage) : "";
      const text = heldMessage ?? (kept ? `That is more than I can act on in one go, so nothing was started.${kept}` : generated.text);
      return {
        model: generated.model,
        assistantMessage: text,
        inputTokens: modelReply.inputTokens,
        outputTokens: estimateTokens(text),
        // A distinct strategy: this was written by a model, not quoted from
        // anything the user saved, and the client labels provenance from it.
        strategy: "generated",
        toolsUsed: generated.toolsUsed,
        ...(generated.routing ? { routing: generated.routing } : {}),
        ...(generated.actionAudit ? { actionAudit: generated.actionAudit } : {}),
        ...(nowPending && described
          ? { pendingConfirmation: { tool: nowPending.tool, ...described } }
          : {}),
        // No build offer here. Only a "create" plan survives to be built, and
        // neither case that reaches this branch is one — so carrying the
        // discarded plan's build request through put a "Build this" button
        // under a two-sentence explanation of what a mutex is.
        buildRequest: undefined,
        groundedOn: [],
        groundedOnHistory: 0
      };
    }
  }

  return toResult(modelReply);
}

/**
 * A text or an email the user has approved, sent; or one they turned down,
 * dropped.
 *
 * Sent from the arguments that were held and shown, verbatim - the model is
 * not asked again, because a fresh call after the "yes" could carry different
 * words, a different number, or nothing at all, and what was approved would
 * not be what went out.
 */
async function resolveSendMessage(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const reply = (text: string, strategy = "message") => deterministicResult(effectiveMessage, text, strategy);

  if (approving && sendingTools.has(approving.tool)) {
    const result = await runTool(
      { name: approving.tool, arguments: approving.arguments },
      {
        memories: [],
        knowledge: [],
        sessionId,
        request: approving.request,
        confirmedActions: new Set([approving.tool]),
        ...(input.messaging ? { messaging: input.messaging } : {})
      }
    );
    return reply(result.content, result.ok ? "message" : "failed");
  }
  if (approving) return null;

  if (isDecline(effectiveMessage) && sendingTools.has(getPendingConfirmation(sessionId)?.tool ?? "")) {
    clearPendingConfirmation(sessionId);
    return reply("Not sent. Nothing went out.");
  }
  return null;
}

/** "run the tests", "re-run its tests again", "do the tests pass?" - asking about no project in particular. */
/** A request that is only to build, test or check a project: "Check the build", "run the tests for notes-app". */
const asksToRunCodeAlone = /^(?:please\s+)?(?:(?:check|run|re-?run|verify|do)\s+(?:on\s+)?(?:all\s+)?(?:the\s+|my\s+)?(?:build|unit tests?|tests?|test suite)|(?:re)?build\s+(?:the\s+|my\s+)?(?:project|game|app))(?:\s+(?:for|of|in|on)\s+[\w .-]{1,60}?)?(?:\s+(?:please|now|again))?\s*[.!?]*$/i;

const bareRunTests = /^(?:please\s+|can you\s+|could you\s+)?(?:(?:run|re-?run|execute)\s+(?:all\s+)?(?:the\s+|its\s+|my\s+|these\s+|those\s+)?(?:unit\s+)?(?:tests?|test suite|smoke tests?|specs?)(?:\s+again)?|(?:do|are)\s+(?:all\s+)?(?:the\s+|its\s+|my\s+)?tests\s+(?:pass|passing|still pass|still passing)(?:\s+now)?)(?:\s+(?:please|now))?\s*[.!?]*$/i;

/**
 * The workspace folder a request names, whole: "tip-calculator" in "run the
 * tests for the tip calculator". The longest wins, so "tip-calculator" beats
 * "calculator". A part of a folder's name is not the folder.
 */
function folderNamedIn(folders: string[], request: string): string | null {
  const words = (value: string) => ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const said = words(request);
  const named = folders
    // A folder called "tests" or "app" is not named by "run the tests" or "the app's tests".
    .filter((folder) => words(folder).trim().length > 0 && !/^ (?:tests?|specs?|app|apps|project|src|lib) $/.test(words(folder)))
    .filter((folder) => said.includes(words(folder)))
    .sort((a, b) => words(b).length - words(a).length);
  return named[0] ?? null;
}

/** The top-level folders of the workspace: the projects a request can name. */
function workspaceFolders(): string[] {
  try {
    return readdirSync(workspaceRoot(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * Running a project's tests, decided here rather than left to the model:
 * "run the tests for the calculator" finds the folder and its test command,
 * and asks - naming both - before anything runs (or runs it, when machine
 * access is on, which is the authorisation for commands). A yes runs the
 * held call itself, the folder and the command that were shown, not a fresh
 * model call that could name another project; the handler checks the
 * project's command is still that one. See testRunner.ts.
 */
async function resolveRunTests(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const context = {
    memories: [], knowledge: [], sessionId,
    ...(input.listApps ? { listApps: input.listApps } : {}),
    // Without this a scheduled "run the tests" ran them whenever machine access was on.
    ...(input.unattended ? { unattended: true } : {})
  };

  if (approving?.tool === "run_tests") {
    const result = await runTool(
      { name: "run_tests", arguments: approving.arguments },
      { ...context, request: approving.request, confirmedActions: new Set(["run_tests"]) }
    );
    return deterministicResult(effectiveMessage, result.content, result.ok ? "tests" : "failed");
  }
  if (approving) return null;
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "run_tests") {
    clearPendingConfirmation(sessionId);
    return deterministicResult(effectiveMessage, "Not run. No tests were started.", "tests");
  }
  if (!asksToRunTests(effectiveMessage) || asksForMoreThanTests(effectiveMessage)) return null;

  // Which project: a workspace folder the request names in full, or - only for
  // a bare "run the tests" - the one worked on most recently. Anything else
  // ("the calculator tests" with no folder called that, "the tests in my-lib")
  // is the model's to sort out: a loose match ran a folder called no-tests for
  // "run the tests", which is the wrong project with a confident face.
  const named = folderNamedIn(workspaceFolders(), effectiveMessage);
  if (!named && !(bareRunTests.test(effectiveMessage.trim()) && activeProject(sessionId))) return null;

  return startProjectTests(sessionId, context, effectiveMessage, named);
}

async function resolveDevTask(input: OrchestratorInput, approving: PendingConfirmation | null): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  // A timer starts no task, and a step of a plan or of a task is its own work.
  if (!sessionId || input.unattended || input.partOfPlan) return null;
  const unreal = unrealFolders();
  const games = unreal
    .map((project) => ({ project, settings: readGameSettings(path.join(workspaceRoot(), project)) }))
    .filter((game) => game.settings.length > 0);
  const answer = await answerDevTask({
    sessionId,
    message: input.userMessage,
    approving,
    folders: { all: workspaceFolders(), unreal },
    activeProject: activeProject(sessionId),
    machineAccess: commandsArmed() && !input.unattended,
    mayStart: gameSettingRequest(input.userMessage, games, activeProject(sessionId)) === null,
    otherWorkAt: getResumableTask(sessionId)?.updatedAt ?? null,
    change: devChange(input),
    ...(input.onToken ? { onProgress: input.onToken } : {}),
    ...(input.cancel ? { cancel: input.cancel } : {})
  });
  if (!answer) return null;
  return deterministicResult(
    input.userMessage,
    answer.text,
    answer.strategy,
    answer.confirm ? { tool: answer.confirm.tool, ...describePendingAction(answer.confirm) } : undefined
  );
}

/**
 * The step of a development task that writes code, given straight to the model with the project
 * named, so its code comes with it. Not through the chat's shortcuts: "a button to delete the score"
 * read by them is a request to delete something. Done only if files in that project were written,
 * whatever the reply says.
 */
function devChange(input: OrchestratorInput): DevChange {
  return async (task, step) => {
    // A small model writing a whole file back runs out of room, so with the failing lines in hand it
    // is told to change only those. Said in the notes: in the request, the word "edit" was read as an
    // order about this PC, the tools for that were offered too, and the request no longer fitted.
    const afresh = step.problem?.startsWith(earlierTry) ?? false;
    const notes = step.problem
      ? `${step.problem}\n\nUse edit_file to ${afresh ? "change a file that is already there" : "replace only the lines that are wrong"}. Never write out a whole file that is already there.`
      : undefined;
    const request = step.repair && !afresh
      ? `Change the ${task.project} project. You were asked to ${task.goal}, and now the build or tests fail. `
        + "Fix the code so they pass. Do not change the tests."
      : task.fresh
        ? `Change the ${task.project} project: ${task.goal}. It is new and empty. Write every file it needs with write_file, `
          + `one file at a time, each path starting with ${task.project}/. Include a package.json whose test script runs a `
          + "small check file that exits with an error when the project does not work."
        : `Change the ${task.project} project: ${task.goal}. `
          + "Read the files you need, then write the change into the project's own files."
          + (step.problem && !afresh ? " Do not change the tests. This is what fails now." : "");
    // A small project is changed by its whole files first: see wholeFileChange.ts.
    const whole = task.fresh ? null : await wholeChange(input, task.project, task.goal, step.problem);
    if (whole) {
      if (whole.files.length > 0) noteProjectTouched(input.sessionId, path.join(workspaceRoot(), whole.files[0]));
      return whole;
    }
    const recorded = new Set(readChangeJournal().map((record) => record.id));
    const { result, files } = await watchingStep(() => answerWithLocalModel(
      {
        ...input, userMessage: request, history: [], onToken: undefined, onReset: undefined,
        developmentStep: true, ...(notes ? { modelNotes: notes } : {})
      }
    ));
    const folder = path.join(workspaceRoot(), task.project) + path.sep;
    const changed = files
      .map((file) => resolveInWorkspace(file.path) ?? path.resolve(file.path))
      .filter((file) => file.startsWith(folder))
      .map((file) => path.relative(workspaceRoot(), file).split(path.sep).join("/"))
      // Written back word for word as it was is not a change.
      .filter((file) => {
        const writes = readChangeJournal().filter((record) => !recorded.has(record.id) && path.resolve(record.path) === path.resolve(workspaceRoot(), file));
        return writes.length === 0 || writes[0].kind === "move" || writes[0].beforeHash !== writes[writes.length - 1].afterHash;
      });
    // Wanting to run the tests itself needs no yes of its own: the next step runs them.
    const testsItself = result.ok && changed.length > 0 && ["run_tests", "run_command", "run_app"].includes(result.awaitingConfirmation?.tool ?? "");
    if (result.ok && result.awaitingConfirmation && !testsItself) {
      // Held in the same way any request holds it, so a yes runs exactly what was shown.
      const pending = { ...result.awaitingConfirmation, request };
      recordPendingConfirmation(input.sessionId!, pending);
      const { verb, target } = describePendingAction({ ...pending, askedAt: Date.now() });
      return { ok: false, files: changed, result: `It wants to ${verb.toLowerCase()} (${target}), which needs its own yes. Answer that, then say "continue".` };
    }
    if (!result.ok) return { ok: false, files: changed, result: result.reason };
    // A repair that wrote a file back as it was still counts as a try: the tests say whether it worked.
    if (changed.length === 0 && step.repair && files.length > 0) return { ok: true, files: [], result: "It wrote the file back as it was, so nothing changed." };
    if (changed.length === 0) return { ok: false, result: `No file in ${task.project} was changed. It answered: ${firstLine(result.text, 300)}` };
    return { ok: true, files: changed, result: `Changed: ${changed.join(", ")}` };
  };
}

async function wholeChange(input: OrchestratorInput, project: string, goal: string, problem?: string) {
  const config = withChosenModel(readLocalModelConfig(), input.model);
  const availability = await checkAvailability(config);
  if (!availability.available) return null;
  const [model] = modelOrderFor("code", availability.installedModels, {
    hardware: knownHardware(),
    loaded: availability.loadedModels ?? [],
    pinned: pinnedModel(config, availability.installedModels),
    busy: cardRecentlyBusy()
  });
  if (!model) return null;
  if (input.sessionId) setActivity(input.sessionId, "write_file");
  try {
    return await changeWholeFiles({
      config: { ...config, model }, project, goal,
      ...(problem ? { problem } : {}), ...(input.cancel ? { cancel: input.cancel } : {})
    });
  } finally {
    if (input.sessionId) clearRunningTool(input.sessionId);
  }
}

/** The workspace folders that hold an Unreal project. */
function unrealFolders(): string[] {
  return workspaceFolders().filter((folder) => unrealProject(path.join(workspaceRoot(), folder)) !== null);
}

/**
 * "set the round time to 60", "what can I change in my game?": read from and written to the game's
 * own settings file, one line at a time and recorded so it can be undone. See gameSettings.ts.
 */
function resolveGameSettings(input: OrchestratorInput, effectiveMessage: string): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const games = unrealFolders()
    .map((project) => ({ project, settings: readGameSettings(path.join(workspaceRoot(), project)) }))
    .filter((game) => game.settings.length > 0);
  const asked = gameSettingRequest(effectiveMessage, games, activeProject(sessionId));
  if (!asked) return null;
  const say = (text: string, strategy = "game") => deterministicResult(effectiveMessage, text, strategy);
  if (asked.action === "list") {
    const settings = games.find((game) => game.project === asked.project)!.settings;
    return say(`In ${asked.project} you can change:\n${settingsList(settings)}\nFor example: set ${settings[0].label} to ${settings[0].value}.`);
  }
  if (asked.action === "read") {
    const { label, value, min, max } = asked.setting;
    const range = min !== null ? `, and can be ${min} to ${max}` : "";
    return say(`${label.charAt(0).toUpperCase()}${label.slice(1)} in ${asked.project} is ${value}${range}.`);
  }
  if (asked.action === "unknown") {
    return say(`${asked.project} has no setting called "${asked.name}". It has:\n${settingsList(asked.settings)}`, "failed");
  }
  const { project, setting, value } = asked;
  const named = setting.label.charAt(0).toUpperCase() + setting.label.slice(1);
  const refused = refusedValue(setting, value);
  if (refused) return say(`Nothing was changed: ${refused}.`, "failed");
  if (setting.value.toLowerCase() === value.toLowerCase()) return say(`${named} in ${project} is already ${value}.`);
  const dir = path.join(workspaceRoot(), project);
  const changed = withSetting(dir, setting, value);
  const written = changed === null ? null : writeWorkspaceFile(`${project}/${gameSettingsFile}`, changed);
  if (!written?.ok) return say(`Nothing was changed: ${gameSettingsFile} in ${project} could not be written.`, "failed");
  noteProjectTouched(sessionId, `${project}/${gameSettingsFile}`);
  const open = isUnrealGameOpen(dir) ? " The game is open now, so close it and open it again." : " It counts from the next time the game starts.";
  return say(`${named} in ${project} is now ${value} (it was ${setting.value}).${open}`);
}

/**
 * One change to make in the Unreal Editor. Only with the person's switch on, only after a yes, and
 * the change made is the one that was held: a yes is never read again for a different one.
 */
async function resolveEditorChange(input: OrchestratorInput, approving: PendingConfirmation | null, effectiveMessage: string): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const say = (text: string, strategy = "game") => deterministicResult(effectiveMessage, text, strategy);
  if (approving) {
    if (approving.tool !== "unreal_change") return null;
    const change = asEditorChange(approving.arguments.change);
    if (!change) return say("That change is no longer one I can make. Nothing was changed.", "failed");
    const outcome = await submitEditorChange(change);
    return say(outcome.text, outcome.ok ? "game" : "failed");
  }
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "unreal_change") {
    clearPendingConfirmation(sessionId);
    return say("Not done. Nothing in the editor was changed.");
  }
  const change = editorChangeRequest(effectiveMessage);
  if (!change) return null;
  // With no Unreal project and no editor, "add a light to the scene" is about something else.
  if (change.action !== "blueprint" && unrealFolders().length === 0 && !unrealEditorConnected()) return null;
  // Nobody is there to say yes.
  if (input.unattended) return say("A scheduled run cannot change the Unreal Editor, because nobody is watching it. Nothing was changed.", "cannot");
  const refusal = editorChangeRefusal();
  if (refusal) return say(refusal, "cannot");
  const said = describeEditorChange(change);
  const pending = { tool: "unreal_change", arguments: { change, said }, request: effectiveMessage };
  recordPendingConfirmation(sessionId, pending);
  return deterministicResult(
    effectiveMessage,
    `This would ${said}. ${editorChangeAfterwards(change)} Say yes to do it, or no to leave it.`,
    "confirm",
    { tool: "unreal_change", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
  );
}

/**
 * A message that is only "build <game>" or "open <game>", for an Unreal project in the workspace.
 * Building is held for a yes like running tests, which it goes through; opening is the game the
 * person named, as run_app runs an app. See unrealProject.ts.
 */
async function resolveUnrealGame(input: OrchestratorInput, effectiveMessage: string): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const logged = unrealLogRequest(effectiveMessage, unrealFolders(), activeProject(sessionId));
  if (logged) {
    noteProjectTouched(sessionId, `${logged}/Saved`);
    return deterministicResult(effectiveMessage, describeUnrealLog(logged, readUnrealLog(path.join(workspaceRoot(), logged))), "game");
  }
  const asked = unrealRequest(effectiveMessage, unrealFolders(), activeProject(sessionId));
  if (!asked) return null;
  const context = { memories: [], knowledge: [], sessionId, ...(input.unattended ? { unattended: true } : {}) };
  if (asked.action === "build") return startProjectTests(sessionId, context, effectiveMessage, asked.project);
  const result = await runTool(
    { name: "run_app", arguments: { project: asked.project } },
    // These words were read as asking to run that game, so they are the yes.
    { ...context, request: effectiveMessage, launchApp: input.launchApp, confirmedActions: new Set(["run_app"]) }
  );
  return deterministicResult(effectiveMessage, result.content, result.ok ? "game" : "failed");
}

/** run_tests on a project, or the question that has to be answered first. */
async function startProjectTests(
  sessionId: string,
  context: ToolContext,
  effectiveMessage: string,
  named: string | null
): Promise<OrchestratorResult> {
  const call = { name: "run_tests", arguments: (named ? { project: named } : {}) as Record<string, unknown> };
  const result = await runTool(call, { ...context, request: effectiveMessage });
  if (result.needsConfirmation) {
    const pending = { tool: "run_tests", arguments: call.arguments, request: effectiveMessage };
    recordPendingConfirmation(sessionId, pending);
    return deterministicResult(
      effectiveMessage,
      /^Unreal /.test(String(call.arguments.command))
        ? `This would run \`${String(call.arguments.command)}\` in ${String(call.arguments.project)} - the project's own code runs on `
          + "this PC, and a build can take several minutes. Say yes to run it, or no to leave it."
        : `This would run \`${String(call.arguments.command)}\` in ${String(call.arguments.project)} - the project's own tests, which can do `
          + "anything its test script says. Say yes to run them, or no to leave them.",
      "confirm",
      { tool: "run_tests", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
    );
  }
  return deterministicResult(effectiveMessage, result.content, result.ok ? "tests" : "failed");
}

/**
 * A change to a database, once the person has said yes to it, runs as it was shown: the held call
 * itself, the same file and the same SQL. Handed back to the model with the approval, it could
 * write the statements again differently, and the approval covers the tool, not the words - so it
 * is never handed back. A no changes nothing and says so.
 */
async function resolveChangeDatabase(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  if (approving?.tool === "change_database") {
    const result = await runTool(
      { name: "change_database", arguments: approving.arguments },
      { memories: [], knowledge: [], sessionId, request: approving.request, confirmedActions: new Set(["change_database"]) }
    );
    return deterministicResult(effectiveMessage, result.content, result.ok ? "database" : "failed");
  }
  if (!approving && isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "change_database") {
    clearPendingConfirmation(sessionId);
    return deterministicResult(effectiveMessage, "Not changed. The database is as it was.", "database");
  }
  return null;
}

/** "this project", "my repo", "the app": the one being worked on, not a folder of that name. */
const theProjectAtHand = /^(?:this|the\s+current|my|our|the)?\s*(?:project|repo|repository|app|folder|code)$/i;

/**
 * A request that is nothing but a git read - status, log, branches, diff - run
 * as asked and answered with git's own words. A small model asked "git status"
 * sometimes answered from what it had changed earlier in the conversation;
 * the tool's line is the truth, so it is the reply. Only for a place the
 * request names exactly (a workspace folder) or none at all (the project at
 * hand); "the branches on origin" or a path is left to the model, as is
 * anything worded beyond the lookup itself.
 */
async function resolveGitLookup(input: OrchestratorInput, effectiveMessage: string): Promise<OrchestratorResult | null> {
  const asked = parseGitLookup(effectiveMessage);
  if (!asked) return null;
  const vague = asked.where === null || theProjectAtHand.test(asked.where);
  const named = vague ? null : folderNamedIn(workspaceFolders(), asked.where ?? "");
  if (!vague && !named) return null;

  if (input.sessionId) setActivity(input.sessionId, asked.tool);
  const result = await runTool(
    { name: asked.tool, arguments: { ...asked.args, ...(named ? { repository: named } : {}) } },
    {
      memories: [],
      knowledge: [],
      request: effectiveMessage,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.unattended ? { unattended: true } : {})
    }
  );
  return deterministicResult(effectiveMessage, result.ok ? gitReplyForChat(asked.tool, result.content) : result.content, result.ok ? "git" : "failed");
}

/** A plain look at databases, answered by the tool itself; see parseDatabaseLookup. */
async function resolveDatabaseLookup(input: OrchestratorInput, effectiveMessage: string): Promise<OrchestratorResult | null> {
  const asked = parseDatabaseLookup(effectiveMessage, (target) => readConnection(splitServerTarget(target).name) !== null);
  if (!asked) return null;
  if (input.sessionId) setActivity(input.sessionId, asked.tool);
  const result = await runTool(
    { name: asked.tool, arguments: { ...asked.args } },
    {
      memories: [],
      knowledge: [],
      request: effectiveMessage,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.unattended ? { unattended: true } : {})
    }
  );
  return deterministicResult(effectiveMessage, result.content, result.ok ? "database" : "failed");
}

export const screenNotShared = "I can only see your screen when a picture of it comes with your message. "
  + "In the AETHQORIN app, ask again or press **SCREEN** and it's shared for that one question - looked at on this PC, "
  + "never saved. You can also attach a screenshot with **VISION**.";

/**
 * A message that came with images, answered by the vision model.
 *
 * The chat model reads text only; asked about a picture it cannot see, it
 * would answer from the words alone - the one kind of invented answer this
 * app exists to refuse. So the images and the question go to the vision
 * model, and its answer is the reply. Without one installed, the reply says
 * so and how to get one, rather than pretending to have looked.
 */
async function resolveImages(input: OrchestratorInput): Promise<OrchestratorResult | null> {
  const images = input.images ?? [];
  const question = input.userMessage;
  // A question about the screen with no picture of it. The web client shares
  // the screen before sending one of these, so this is a client that cannot -
  // and the chat model, asked anyway, would describe a screen it never saw.
  if (images.length === 0 && asksAboutTheScreen(question)) {
    return { ...deterministicResult(question, screenNotShared, "vision"), model: "memory" };
  }
  if (images.length === 0) return null;
  const look = input.vision ?? ((shown: VisionImage[], asked: string, cancel?: AbortSignal) =>
    lookAtImages(shown, asked, readLocalModelConfig(), { cancel }));
  if (input.sessionId) setActivity(input.sessionId, "look_at_image");
  const seen = await look(images, question, input.cancel);
  // Stopped, and said as that - as a stopped answer is (see
  // runAssistantOrchestrator) - rather than as the vision model failing.
  if (!seen.ok && input.cancel?.aborted) return deterministicResult(question, stoppedBeforeFinishing, "stopped");
  if (!seen.ok) {
    return { ...deterministicResult(question, seen.reason, "failed"), model: "memory" };
  }
  return { ...deterministicResult(question, seen.text, "vision"), model: `local/${seen.model}` };
}

/**
 * A text or an email that names its recipient and its words outright, held
 * for approval without the model writing it. See messageRequest.ts: a few
 * turns into a conversation the model stopped calling send_text at all.
 *
 * Held exactly as a model's call would be - the same check first, the same
 * pending record, the same word-for-word display - so "yes" and "no" go
 * through resolveSendMessage unchanged.
 */
function resolveDirectMessage(input: OrchestratorInput): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId || input.unattended) return null;
  const direct = parseDirectMessage(input.userMessage);
  if (!direct) return null;
  if (direct.tool === "send_text") {
    const unavailable = phoneLinkProblem(input.messaging?.phoneLink ?? phoneLinkStatus());
    if (unavailable) return deterministicResult(input.userMessage, unavailable, "message");
  }
  // Anything else the check finds - a text too long for one message - goes
  // the model's way, which already explains each problem.
  if (messageProblem(direct.tool, direct.arguments, input.messaging ?? {})) return null;
  const pending = { tool: direct.tool, arguments: direct.arguments, request: input.userMessage };
  recordPendingConfirmation(sessionId, pending);
  return deterministicResult(
    input.userMessage,
    describeHeldMessage(direct.tool, direct.arguments, describeEmailAccount(), linkedPhone(input.messaging ?? {})),
    "message",
    { tool: direct.tool, ...describePendingAction({ ...pending, askedAt: Date.now() }) }
  );
}

/**
 * "every day at 9:15 am remind me to drink water" - a reminder whose words and
 * timing are all in the request, saved without the model. See
 * parseReminderRequest. A few turns into a conversation the model printed the
 * schedule as text and said "Saved the schedule" - and nothing had been saved.
 *
 * Saved as a "remind" action: when it fires, the words themselves are the
 * reminder, and the app shows them. Nothing is asked of a model at nine.
 */
function resolveCreateReminder(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  asked: string
): OrchestratorResult | null {
  if (approving || input.unattended) return null;
  const reminder = parseReminderRequest(asked);
  if (!reminder) return null;
  const reply = (text: string, strategy = "schedule") => deterministicResult(asked, text, strategy);
  const when = describeCadence(reminder.cadence);
  const wanted = reminder.text.toLowerCase();
  // The same reminder is not made twice - the rule add_schedule keeps.
  const existing = listSchedules().find((schedule) => describeCadence(schedule.cadence) === when
    && (schedule.name.trim().toLowerCase() === wanted || schedule.prompt.trim().toLowerCase() === wanted));
  if (existing) return reply(`Already scheduled - "${existing.name}": ${when}. Nothing new was added; that one covers it.`);
  const saved = addSchedule({
    id: randomUUID(), name: reminder.text.slice(0, 60), action: { kind: "remind", text: reminder.text }, cadence: reminder.cadence
  });
  if (!saved) return reply("That reminder could not be saved, so nothing was scheduled.", "failed");
  return reply(`Scheduled "${saved.name}": ${describeCadence(saved.cadence)}. AETHQORIN shows the reminder when it's due, while it's running.`);
}

/** The saved document a request names - its title in the words, the longest such title winning. */
function documentNamedIn(asked: string, documents: Array<{ title: string; body: string }>) {
  const words = asked.toLowerCase();
  const names = (title: string) => {
    const whole = title.trim().toLowerCase();
    // "Q3 report.pdf" is asked for as "the Q3 report" - but a bare "report"
    // is too common a word to stand for one document.
    const bare = whole.replace(/\.[a-z0-9]{2,5}$/, "");
    return [whole, ...(bare !== whole && bare.length >= 8 ? [bare] : [])].filter((name) => name.length >= 3);
  };
  return documents
    .filter((document) => names(document.title).some((name) => words.includes(name)))
    .sort((a, b) => b.title.length - a.title.length)[0] ?? null;
}

/** What the reader wants the summary to dwell on, when the request says. */
function summaryFocus(asked: string): string {
  const focus = /\b(?:focus(?:ing|ed)?\s+on|with\s+(?:a\s+)?focus\s+on|especially(?:\s+on)?|paying\s+attention\s+to)\s+(.+?)[.?!]*\s*$/i.exec(asked);
  return focus ? focus[1].trim() : "";
}

/**
 * "summarize briefs/brief.md", which is what a brief too long to act on is answered with: a text
 * file in the workspace, asked for outright and for nothing else. The model, left to it, said it
 * would read the file and stopped.
 */
function fileToSummarize(asked: string): { title: string; body: string } | null {
  const named = /^\W*(?:(?:can|could|will) you |please )?(?:summari[sz]e|sum up|(?:give|tell) me (?:a |the )?(?:summary|gist|key points|main points) (?:of|from|in))\s+(?:the (?:file |brief )?)?["'`]?([\w./\\ -]+?\.(?:md|txt|log|csv|json|html?|[cm]?[jt]sx?|py|ya?ml))["'`]?(?:\s+(?:for me|please|focus(?:ing)? on [^\n]+))?[\s.?!]*$/i.exec(asked)?.[1];
  if (!named) return null;
  const read = readWorkspaceFile(named);
  if (!read.ok || !read.content.trim()) return null;
  return { title: read.truncated ? `${named} (the first 100,000 characters)` : named, body: read.content };
}

/**
 * "summarize the Harbor Town Handbook" - a saved document, named outright,
 * read in full and summarized without leaving the reading to the model.
 *
 * Offered summarize_document, the model mostly did not call it: live, it once
 * asked for the path of a document it had just been given by name, and once
 * summarized the single passage the prompt happened to carry. Neither read the
 * document. When the request names a saved document there is nothing to choose.
 */
async function resolveDocumentSummary(input: OrchestratorInput, asked: string): Promise<OrchestratorResult | null> {
  if (!input.generateText || !wantsASummary(asked)) return null;
  const document = documentNamedIn(asked, input.documents ?? []) ?? fileToSummarize(asked);
  if (!document) return null;
  if (input.sessionId) setActivity(input.sessionId, "summarize_document");
  const written = await summarizeDocument(document.title, document.body,
    { focus: summaryFocus(asked), generate: input.generateText, cancel: input.cancel });
  if (!written.ok && input.cancel?.aborted) return deterministicResult(asked, stoppedBeforeFinishing, "stopped");
  if (!written.ok) return deterministicResult(asked, written.reason, "failed");
  return { ...deterministicResult(asked, written.text, "generated"), model: written.model ? `local/${written.model}` : "local" };
}

/**
 * "fetch https://example.com and save it to example.html" - fetched and
 * written here, with no model; see pageSave.ts for which requests are that.
 *
 * The write goes through write_file itself, so every rule about where a file
 * may be written, and about not emptying one that is already there, applies as
 * it does when a model writes.
 */
async function resolveSavePage(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  if (approving) return null;
  const asked = pageToKeep(effectiveMessage);
  if (!asked) return null;

  if (input.sessionId) setActivity(input.sessionId, "fetch_url");
  const fetched = await (input.fetchPageAsServed ?? fetchRawPage)(asked.url);
  if (!fetched.ok) return deterministicResult(effectiveMessage, `Nothing was saved. ${fetched.reason}`, "failed");
  const keeping = contentToKeep(fetched, asked.as);
  if (!keeping) return deterministicResult(effectiveMessage, "Nothing was saved. That page had no readable text.", "failed");

  if (input.sessionId) setActivity(input.sessionId, "write_file");
  const written = await runTool(
    { name: "write_file", arguments: { path: asked.file, content: keeping.content } },
    {
      memories: [],
      knowledge: [],
      request: effectiveMessage,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.unattended ? { unattended: true } : {})
    }
  );
  if (!written.ok) {
    // write_file's own words are for a model ("use edit_file ..."). A file that
    // is already there and holds something else is said to the person plainly.
    const alreadyThere = /\bwould keep \d+ of\b/.test(written.content);
    return {
      ...deterministicResult(effectiveMessage, alreadyThere
        ? `${asked.file} is already there and holds something else, so it was left as it is. To replace it with the page, `
          + "say the same again with \"overwrite\" in it, or name another file."
        : written.content, "failed"),
      toolsUsed: [{ name: "fetch_url", ok: true }, { name: "write_file", ok: false }]
    };
  }
  return {
    ...deterministicResult(effectiveMessage,
      `${written.content} It holds ${keeping.holds}: ${keeping.content.length.toLocaleString("en-US")} characters.`, "saved"),
    toolsUsed: [{ name: "fetch_url", ok: true }, { name: "write_file", ok: true }]
  };
}

/** A reply written here, by neither a model nor the composer. */
/**
 * A request to open a page, or to play something on a service, done here: the address is built from
 * the words (see openSiteRequest.ts), opened in the person's browser, and the reply says what was
 * opened. No model is asked, so it works when none is running.
 *
 * Only when the person is there to see a window open: a schedule firing on a timer does not open
 * one. And only for a message that names the place outright; anything that merely resembles a
 * request goes on to the rest of the app. The reply is honest about the limit: playing is the
 * person's button to press, since this has no way into their account on any service.
 */
async function resolveOpenSite(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  if (approving || input.unattended) return null;
  const request = parseOpenRequest(effectiveMessage);
  if (!request) return null;
  const opened = await (input.openUrl ?? openInBrowser)(request.url);
  if (!opened.ok) {
    return deterministicResult(
      effectiveMessage,
      `I couldn't open ${request.label}: ${opened.reason} The address is ${request.url}`,
      "failed"
    );
  }
  return deterministicResult(effectiveMessage, describeOpened(request), "open");
}

function deterministicResult(
  request: string,
  text: string,
  strategy: string,
  pending?: { tool: string; verb: string; target: string }
): OrchestratorResult {
  return {
    model: "memory",
    assistantMessage: text,
    inputTokens: estimateTokens(request),
    outputTokens: estimateTokens(text),
    strategy,
    toolsUsed: [],
    groundedOn: [],
    groundedOnHistory: 0,
    ...(pending ? { pendingConfirmation: pending } : {})
  };
}

/** Every memory the session has, or the prompt's few when the caller gave no list. */
function allMemories(input: OrchestratorInput): Array<{ id: string; body: string; pinned?: boolean }> {
  const listed = input.listMemories?.();
  if (listed) return listed;
  return (input.memoryContext ?? [])
    .filter((entry): entry is typeof entry & { id: string } => typeof entry.id === "string")
    .map((entry) => ({ id: entry.id, body: entry.body, pinned: entry.pinned }));
}

/**
 * "what do you know about me", "list everything you have saved" - the list,
 * read straight from the store.
 *
 * This went to the model, which either called list_memories and then also
 * remember (on a request to list), or called nothing and answered "I don't
 * have any specific information about you" with the facts sitting in the
 * session. A list is not a judgement call.
 */
function resolveListMemories(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.sessionId || !isListMemoriesRequest(effectiveMessage)) return null;

  const memories = allMemories(input);
  if (memories.length === 0) {
    return deterministicResult(effectiveMessage,
      "Nothing is saved yet. Tell me something to remember and I will keep it.", "list");
  }
  const lines = memories.map((memory) => `- ${memory.pinned ? "[important] " : ""}${memory.body}`).join("\n");
  return deterministicResult(effectiveMessage, `Saved so far (${memories.length}):\n${lines}`, "list");
}

/**
 * "what schedules do I have" - the list, read from the store.
 *
 * This was answered from the transcript ("You mentioned this earlier: every
 * weekday at 8am ask me...") - the request that made the schedule, quoted
 * back as if it were the answer.
 */
function resolveListSchedules(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.listSchedules || !isListSchedulesRequest(effectiveMessage)) return null;

  const schedules = input.listSchedules();
  if (schedules.length === 0) {
    return deterministicResult(effectiveMessage,
      "No schedules are set. Say when and what - \"every weekday at 8am ask me whether the build passed\" - and I will add one.",
      "list");
  }
  const lines = schedules
    .map((schedule) => `- ${schedule.name}: ${schedule.cadenceLabel}. ${schedule.actionLabel}${schedule.enabled ? "" : " (paused)"}`)
    .join("\n");
  return deterministicResult(effectiveMessage, `Schedules (${schedules.length}):\n${lines}`, "list");
}

/**
 * "what apps have I built" - answered from the workspace, off the model.
 *
 * The model had no tool for this: build_app builds and run_app/stop_app act on
 * one, but nothing listed what exists, so a stopped app built in an earlier
 * session was invisible and unreachable by name. listBuiltApps reads the
 * workspace directly, so the list is real rather than remembered.
 */
function resolveListApps(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  // "what apps are running?" - read from the runner, not recalled; see
  // isRunningAppsRequest.
  if (!approving && input.runningApps && isRunningAppsRequest(effectiveMessage)) {
    const running = input.runningApps();
    return deterministicResult(effectiveMessage, running.length === 0
      ? "No apps are running right now. Say \"run the <name> app\" to start one."
      : `Running now (${running.length}):\n${running.map((app) => `- ${app.project} at ${app.url}`).join("\n")}`,
    "list");
  }
  if (approving || !input.listApps || !isListAppsRequest(effectiveMessage)) return null;

  const apps = input.listApps();
  if (apps.length === 0) {
    return deterministicResult(effectiveMessage,
      "You haven't built any apps yet. Say \"build me a ...\" and I will create one.", "list");
  }
  // Running apps first (most relevant), then the rest, capped so a workspace
  // with dozens of apps does not return an unreadable wall of bullets.
  const displayCap = 40;
  const ordered = [...apps.filter((app) => app.running), ...apps.filter((app) => !app.running)];
  const lines = ordered.slice(0, displayCap)
    .map((app) => `- ${app.name}${app.running && app.url ? ` (running at ${app.url})` : ""}`)
    .join("\n");
  const more = ordered.length > displayCap ? `\n- ...and ${ordered.length - displayCap} more` : "";
  const runningCount = apps.filter((app) => app.running).length;
  const tail = runningCount > 0 ? `\n\n${runningCount} running now.` : "\n\nNone are running - say \"run the <name> app\" to start one.";
  return deterministicResult(effectiveMessage, `Your apps (${apps.length}):\n${lines}${more}${tail}`, "list");
}

/**
 * "stop the calculator app" - stopped here, not left to the model.
 *
 * With the conversation in view, the model answered it with directions: "run
 * the following command in your command prompt: cd ...\tip-calculator && npm
 * stop" - the wrong app, and nothing stopped. Before that it stopped the app
 * and then started it again. Which app is a lookup among the running ones,
 * and stopping it is one call. Only a message that opens with the stop is
 * taken here; "build a timer, then stop the old one" is still the model's.
 */
function resolveStopApp(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const text = effectiveMessage.trim();
  if (approving || !input.stopApp || !input.runningApps || !wantsToStopAnApp(text)) return null;
  const stopVerb = /^(?:(?:please|can you|could you|now|ok(?:ay)?|and)\s+)*(?:stop|close|shut\s*down|shutdown|kill|quit|halt|terminate)\b/i;
  if (!stopVerb.test(text)) return null;

  const running = input.runningApps();
  const runningNames = running.map((app) => app.project);
  const named = appNamedIn(runningNames, text);
  // What the request calls the app, once the stop and the generic words are
  // gone: "calculator" in "stop the calculator app", nothing in "stop the app".
  const calledIt = text.toLowerCase().replace(stopVerb, "")
    .replace(/\b(?:the|my|this|that|it|its|running|current|open|web|local|app|apps|application|server|site|website|preview|please|now|for me|down)\b/g, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
  const reply = (message: string) => deterministicResult(effectiveMessage, message, "app");

  // The one it names, or the only one running when it names none. A name
  // that matches nothing running never falls back to whatever is: "stop the
  // weather app" must not stop the todo app.
  const target = named ?? (!calledIt && running.length === 1 ? runningNames[0] : null);
  if (target) {
    const url = running.find((app) => app.project === target)?.url;
    return reply(input.stopApp(target)
      ? `Stopped ${target}${url ? ` (it was at ${url})` : ""}.`
      : `${target} could not be stopped.`);
  }
  const notRunning = calledIt ? `Nothing running is called "${calledIt}"` : "No app is running";
  if (running.length === 0) return reply(`${calledIt ? `"${calledIt}" is not running` : "No app is running"}, so there was nothing to stop.`);
  return reply(`${calledIt ? `${notRunning}, so nothing was stopped.` : "Which one?"} Running now: ${runningNames.join(", ")}.`);
}

/**
 * "list the files in my workspace" - the top of the workspace, read here
 * rather than left to the model; see isListWorkspaceRequest. The listing is
 * list_files' own, so it reads exactly as the model would have been shown it.
 */
async function resolveListWorkspace(
  approving: PendingConfirmation | null,
  effectiveMessage: string
): Promise<OrchestratorResult | null> {
  if (approving || !isListWorkspaceRequest(effectiveMessage)) return null;

  const listed = await runTool({ name: "list_files", arguments: {} }, { memories: [], knowledge: [] });
  if (!listed.ok) return deterministicResult(effectiveMessage, listed.content, "list");

  // The tool's closing note is addressed to the model ("pass recursive:
  // true"); the person reading this gets the plain version instead.
  const listing = listed.content.replace(/\n\n\[top level only;[^\]]*\]$/, "");
  const count = listing.split("\n").filter((line) => line.startsWith("- ")).length;
  return deterministicResult(effectiveMessage,
    `Your workspace (${workspaceRoot()}) has ${count} item${count === 1 ? "" : "s"} at the top level:\n${listing}`
      + "\n\nAsk what is in any of these folders to see inside it.",
    "list");
}

/**
 * The workspace file a request asks to see and nothing more: "read notes.txt", "show me todo.md", "what's in
 * notes.txt?". Null for anything else - a path outside the workspace, a web address, or a request that also
 * asks for something done with the file ("read notes.txt and summarise it"), which is the model's.
 */
export function parseReadFileRequest(message: string): string | null {
  const text = (message ?? "").trim().replace(/[?.!]+$/, "");
  const name = String.raw`([\w][\w .()-]*(?:/[\w][\w .()-]*)*\.[a-z0-9]{1,8})`;
  const asked = new RegExp(String.raw`^(?:please\s+)?(?:read|show(?:\s+me)?|display|cat)\s+(?:me\s+)?(?:the\s+file\s+|my\s+file\s+|my\s+|the\s+)?${name}$`, "i").exec(text)
    ?? new RegExp(String.raw`^what(?:'s|\s+is)\s+in\s+(?:the\s+file\s+|my\s+)?${name}$`, "i").exec(text);
  if (!asked) return null;
  const file = asked[1].trim();
  // Plain text only. "what's in cat.png?" is for the model that sees, a song or a video for the tools that
  // listen, a document for one that reads it to answer about it - and "read example.com" is a web page.
  if (!/\.(?:txt|text|md|markdown|csv|tsv|json|jsonl|log|ini|cfg|conf|toml|ya?ml|xml|html?|css|scss|[cm]?[jt]sx?|py|rb|go|rs|java|cs|cpp|c|h|hpp|php|sh|ps1|bat|cmd|sql|env|gitignore|lua|kt|swift)$/i.test(file)) return null;
  return /\.\.|\s{2}/.test(file) ? null : file;
}

/**
 * "read notes.txt", the second step of "list my files and read notes.txt", went to a model the answer did not
 * need: the file is shown as read_file reads it, in a fence no line of it can close. A file that is not there
 * is said so, with how to see what is.
 */
async function resolveReadFile(approving: PendingConfirmation | null, effectiveMessage: string): Promise<OrchestratorResult | null> {
  if (approving) return null;
  const file = parseReadFileRequest(effectiveMessage);
  if (!file) return null;
  const read = await runTool({ name: "read_file", arguments: { path: file } }, { memories: [], knowledge: [] });
  if (!read.ok) return deterministicResult(effectiveMessage, `${read.content}\n\nAsk "list my files" to see what is in your workspace.`, "read");
  const content = read.content.replace(/\s+$/, "");
  if (!content) return deterministicResult(effectiveMessage, `${file} is empty.`, "read");
  const longest = Math.max(2, ...[...content.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return deterministicResult(effectiveMessage, `${file}:\n\n${fence}\n${content}\n${fence}`, "read");
}

/**
 * Whether the request is to clear ALL apps in one go ("delete all my apps",
 * "clear the stopped apps", "clean up the workspace") rather than name one.
 * Kept separate from parseDeleteAppRequest, which needs a specific name.
 */
export function parseClearAppsRequest(message: string): boolean {
  const text = (message ?? "").trim();
  return /^(?:please\s+)?(?:delete|remove|clear|wipe|prune|clean\s*up)\s+(?:all|every|the)\s+(?:of\s+)?(?:my\s+|the\s+)?(?:stopped\s+|built\s+|junk\s+|old\s+|unused\s+)?apps?\b/i.test(text)
    || /^(?:please\s+)?(?:delete|remove|clear|wipe|prune)\s+(?:all\s+)?(?:my\s+|the\s+)?(?:stopped|junk|old|unused|built)\s+apps?\b/i.test(text)
    || /^(?:please\s+)?(?:clean\s*up|prune)\s+(?:my\s+|the\s+)?(?:apps|workspace|app\s+workspace)\b/i.test(text);
}

/**
 * Parse "delete my Recipe Box app" / "remove the app called X" into the app
 * name to delete. Requires both a delete verb and the word "app", so an
 * ordinary sentence can't trigger a destructive folder removal.
 */
export function parseDeleteAppRequest(message: string): string | null {
  const text = (message ?? "").trim();
  const verb = "(?:delete|remove|discard|trash|drop|erase|get\\s+rid\\s+of|uninstall)";
  // "delete the app called/named X"
  let match = new RegExp(
    `^(?:please\\s+)?${verb}\\s+(?:my|the|that)?\\s*(?:built\\s+)?app(?:lication)?\\s+(?:called|named|titled)\\s+["']?(.+?)["']?$`,
    "i"
  ).exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  // "delete my X app"
  match = new RegExp(
    `^(?:please\\s+)?${verb}\\s+(?:my|the|that)?\\s*(.+?)\\s+app(?:lication)?\\b`,
    "i"
  ).exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  return null;
}

type AppNameMatch =
  | { kind: "one"; name: string }
  | { kind: "several"; names: string[] }
  | { kind: "none" };

const appNameStopWords = new Set([
  "app", "the", "a", "an", "my", "application", "tool", "site", "web", "server", "project"
]);

/** Which built app a loose reference names - exact, then single containment, then most-shared-words; a tie is reported rather than guessed. */
function matchAppName(target: string, names: string[]): AppNameMatch {
  const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(target);
  if (!wanted || names.length === 0) return { kind: "none" };

  const exact = names.find((name) => norm(name) === wanted);
  if (exact) return { kind: "one", name: exact };

  const contained = names.filter((name) => {
    const n = norm(name);
    return n.includes(wanted) || wanted.includes(n);
  });
  if (contained.length === 1) return { kind: "one", name: contained[0] };

  const words = wanted.split(/\s+/).filter((word) => word.length > 1 && !appNameStopWords.has(word));
  const scored = names
    .map((name) => ({ name, score: words.filter((word) => norm(name).includes(word)).length }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { kind: "none" };
  if (scored.length === 1 || scored[0].score > scored[1].score) return { kind: "one", name: scored[0].name };
  const top = scored[0].score;
  return { kind: "several", names: scored.filter((entry) => entry.score === top).map((entry) => entry.name) };
}

/**
 * Deleting a built app, with a confirm-then-do flow like forget and
 * delete_document - it removes a folder and its files, which nothing here can
 * undo. Completes the app lifecycle (build, list, run, stop, delete) and lets
 * the junk apps that test builds leave behind be cleared by chat.
 */
function resolveDeleteApp(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId || !input.deleteApp || !input.listApps) return null;

  const reply = (text: string, strategy = "app", pending?: { tool: string; verb: string; target: string }) =>
    deterministicResult(effectiveMessage, text, strategy, pending);
  const apps = input.listApps();

  if (approving?.tool === "delete_app") {
    if (approving.arguments?.clearStopped === true) {
      // Only stopped apps: a running one holds its files locked, and this must
      // never kill something the user is using.
      const stopped = apps.filter((app) => !app.running);
      const removed = stopped.filter((app) => input.deleteApp!(app.name)).length;
      const runningLeft = apps.length - stopped.length;
      if (removed === 0) return reply("No stopped apps were deleted.");
      return reply(`Deleted ${removed} stopped app${removed === 1 ? "" : "s"}.`
        + (runningLeft > 0 ? ` ${runningLeft} running app${runningLeft === 1 ? "" : "s"} kept.` : ""));
    }
    const name = typeof approving.arguments?.name === "string" ? approving.arguments.name : "";
    if (!apps.some((app) => app.name === name)) {
      return reply(`There is no app called "${name}" any more, so nothing was deleted.`);
    }
    // What to do next, not only that it failed: the usual cause is a server
    // stopped a moment ago that has not let go of its files yet.
    return reply(input.deleteApp(name)
      ? `Deleted the app "${name}".`
      : `"${name}" could not be deleted, so nothing was changed. If it was running a moment ago its files `
        + "may still be in use - ask again in a few seconds.");
  }
  if (approving) return null;

  // "no" to a standing offer withdraws it, the same as forget.
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "delete_app") {
    clearPendingConfirmation(sessionId);
    return reply("Kept. Nothing was deleted.");
  }

  // "delete all my apps" / "clear the stopped apps" - a whole-workspace clear,
  // confirmed like forget-everything. Only stopped apps are removed; running
  // ones are kept (their files are locked, and they may be in use).
  if (parseClearAppsRequest(effectiveMessage)) {
    if (apps.length === 0) return reply("You have no built apps, so there is nothing to delete.");
    const stopped = apps.filter((app) => !app.running);
    const runningLeft = apps.length - stopped.length;
    if (stopped.length === 0) {
      return reply(`All ${apps.length} apps are running, so there is nothing to clear - stop the ones you want gone first.`);
    }
    const pending = { tool: "delete_app", arguments: { clearStopped: true, count: stopped.length }, request: effectiveMessage };
    recordPendingConfirmation(sessionId, pending);
    return reply(
      `This would permanently delete all ${stopped.length} stopped app${stopped.length === 1 ? "" : "s"} and their files`
        + `${runningLeft > 0 ? ` (${runningLeft} running app${runningLeft === 1 ? "" : "s"} kept)` : ""}. `
        + "Say yes to delete them, or no to keep them.",
      "confirm",
      { tool: "delete_app", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
    );
  }

  const parsed = parseDeleteAppRequest(effectiveMessage);
  if (!parsed) return null;

  if (apps.length === 0) return reply("You have no built apps, so there is nothing to delete.");

  const match = matchAppName(parsed, apps.map((app) => app.name));
  if (match.kind === "none") {
    const shown = apps.slice(0, listedWhenUnmatched).map((app) => `- ${app.name}`).join("\n");
    return reply(`No app matches "${parsed}", so nothing was deleted. Your apps:\n${shown}`);
  }
  if (match.kind === "several") {
    const listed = match.names.map((name) => `- ${name}`).join("\n");
    return reply(`Several apps match that:\n${listed}\n\nSay which one to delete, by name.`);
  }

  // A running app holds its files locked; stop it before its folder can go.
  const matched = apps.find((app) => app.name === match.name);
  if (matched?.running) {
    return reply(`The app "${match.name}" is running. Say "stop the ${match.name} app" first, then delete it.`);
  }

  const pending = { tool: "delete_app", arguments: { name: match.name }, request: effectiveMessage };
  recordPendingConfirmation(sessionId, pending);
  return reply(
    `This would permanently delete the app "${match.name}" and its files. Say yes to delete it, or no to keep it.`,
    "confirm",
    { tool: "delete_app", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
  );
}

type ScheduleSummary = { id: string; name: string; cadenceLabel: string; actionLabel: string; enabled: boolean };

/** Words too common to tell one schedule from another. */
const scheduleStopWords = new Set([
  "the", "a", "an", "my", "me", "to", "for", "about", "that", "this", "and", "of", "on", "at",
  "every", "day", "daily", "reminder", "schedule", "task", "job", "ask", "check"
]);

/**
 * Collapse "9:00 am" and "9 am" to "9am" so a time named loosely ("the 9am
 * reminder") still meets the cadence text ("Every day at 9:00 AM.").
 */
function normalizeScheduleText(value: string): string {
  return value.toLowerCase()
    .replace(/(\d{1,2}):00\s*([ap]m)/g, "$1$2")
    .replace(/(\d{1,2})\s+([ap]m)/g, "$1$2");
}

type ScheduleMatch =
  | { kind: "one"; schedule: ScheduleSummary }
  | { kind: "several"; candidates: ScheduleSummary[] }
  | { kind: "none" };

/**
 * Which schedule the user meant, matched loosely against its name, its action
 * and its cadence. A single containment wins outright; otherwise the schedule
 * sharing the most words with the request does, and a tie is reported rather
 * than guessed - cancelling the wrong schedule is exactly what confirmation is
 * meant to prevent.
 */
function matchSchedule(target: string, schedules: ScheduleSummary[]): ScheduleMatch {
  const needle = normalizeScheduleText(target).trim();
  if (!needle) return { kind: "none" };

  const hay = (schedule: ScheduleSummary) =>
    normalizeScheduleText(`${schedule.name} ${schedule.actionLabel} ${schedule.cadenceLabel}`);

  const contained = schedules.filter((schedule) =>
    normalizeScheduleText(schedule.name) === needle || hay(schedule).includes(needle));
  if (contained.length === 1) return { kind: "one", schedule: contained[0] };

  const words = needle.split(/\s+/).filter((word) => word.length > 1 && !scheduleStopWords.has(word));
  const scored = schedules
    .map((schedule) => ({ schedule, score: words.filter((word) => hay(schedule).includes(word)).length }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { kind: "none" };
  if (scored.length === 1 || scored[0].score > scored[1].score) return { kind: "one", schedule: scored[0].schedule };
  const top = scored[0].score;
  return { kind: "several", candidates: scored.filter((entry) => entry.score === top).map((entry) => entry.schedule) };
}

/** How schedules are listed back when a name matches none, or several. */
function listSchedulesBrief(schedules: ScheduleSummary[]): string {
  return schedules
    .map((schedule) => `- ${schedule.name}: ${schedule.cadenceLabel}${schedule.enabled ? "" : " (paused)"}`)
    .join("\n");
}

/**
 * Cancelling a schedule, all of it: the request that names one, the answer that
 * declines, and the approval that removes it. A confirm-then-do flow like
 * forget and delete_document, because a cancelled schedule is gone - re-adding
 * it means restating its cadence and action from scratch.
 */
function resolveRemoveSchedule(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId || !input.removeSchedule || !input.listSchedules) return null;

  const reply = (text: string, strategy = "schedule", pending?: { tool: string; verb: string; target: string }) =>
    deterministicResult(effectiveMessage, text, strategy, pending);
  const schedules = input.listSchedules();

  if (approving?.tool === "delete_schedule") {
    if (approving.arguments?.all === true) {
      const removed = schedules.filter((schedule) => input.removeSchedule!(schedule.id)).length;
      return reply(removed > 0
        ? `Cancelled every schedule: ${removed} of them.`
        : "No schedules were set, so nothing was cancelled.");
    }
    const id = typeof approving.arguments?.id === "string" ? approving.arguments.id : "";
    const schedule = schedules.find((entry) => entry.id === id);
    if (!schedule) return reply("That schedule is no longer set, so nothing was cancelled.");
    return reply(input.removeSchedule(schedule.id)
      ? `Cancelled the schedule "${schedule.name}".`
      : "The schedule could not be cancelled, so nothing was changed.");
  }
  if (approving) return null;

  // "no" to a standing offer withdraws it, the same as forget.
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "delete_schedule") {
    clearPendingConfirmation(sessionId);
    return reply("Kept. Nothing was cancelled.");
  }

  const parsed = parseRemoveScheduleRequest(effectiveMessage);
  if (!parsed) return null;

  if (schedules.length === 0) return reply("No schedules are set, so there is nothing to cancel.");

  const offer = (pending: Omit<PendingConfirmation, "askedAt">, text: string) => {
    recordPendingConfirmation(sessionId, pending);
    return reply(text, "confirm", { tool: pending.tool, ...describePendingAction({ ...pending, askedAt: Date.now() }) });
  };

  if (parsed.kind === "all") {
    return offer(
      { tool: "delete_schedule", arguments: { all: true }, request: effectiveMessage },
      `This would cancel every schedule - ${schedules.length} of them. Say yes to cancel them all, or no to keep them.`
    );
  }

  // "cancel my reminder" with nothing to name it: the one schedule if there is
  // only one, otherwise a request to say which.
  if (!parsed.target.trim()) {
    if (schedules.length === 1) {
      const only = schedules[0];
      return offer(
        { tool: "delete_schedule", arguments: { id: only.id, name: only.name }, request: effectiveMessage },
        `This would cancel the schedule "${only.name}" (${only.cadenceLabel}). Say yes to cancel it, or no to keep it.`
      );
    }
    return reply(`Which schedule should I cancel? Your schedules:\n${listSchedulesBrief(schedules)}`);
  }

  const match = matchSchedule(parsed.target, schedules);
  if (match.kind === "one") {
    return offer(
      { tool: "delete_schedule", arguments: { id: match.schedule.id, name: match.schedule.name }, request: effectiveMessage },
      `This would cancel the schedule "${match.schedule.name}" (${match.schedule.cadenceLabel}). Say yes to cancel it, or no to keep it.`
    );
  }
  if (match.kind === "several") {
    return reply(`Several schedules match that:\n${listSchedulesBrief(match.candidates)}\n\nSay which one to cancel, by name.`);
  }
  return reply(`No schedule matches "${parsed.target}", so nothing was cancelled. Your schedules:\n${listSchedulesBrief(schedules)}`);
}

/**
 * Pausing or resuming a schedule. No confirmation: unlike cancelling, a pause
 * is reversible and keeps the schedule, so it is a level 2 change like any
 * other. The model's own answer to "turn off the 9am reminder" was to create a
 * second one, which is why this is decided here.
 */
function resolveToggleSchedule(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.setScheduleEnabled || !input.listSchedules) return null;
  const parsed = parseToggleScheduleRequest(effectiveMessage);
  if (!parsed) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "schedule");
  const schedules = input.listSchedules();
  if (schedules.length === 0) return reply("No schedules are set, so there is nothing to change.");

  const verb = parsed.enabled ? "resume" : "pause";
  const done = parsed.enabled ? "Resumed" : "Paused";

  if (parsed.kind === "all") {
    const changed = schedules.filter((schedule) => input.setScheduleEnabled!(schedule.id, parsed.enabled)).length;
    return reply(`${done} ${changed} schedule${changed === 1 ? "" : "s"}.`);
  }

  if (!parsed.target.trim() && schedules.length > 1) {
    return reply(`Which schedule should I ${verb}? Your schedules:\n${listSchedulesBrief(schedules)}`);
  }
  const target = parsed.target.trim() || schedules[0].name;

  const match = matchSchedule(target, schedules);
  if (match.kind === "one") {
    return reply(input.setScheduleEnabled(match.schedule.id, parsed.enabled)
      ? `${done} the schedule "${match.schedule.name}" (${match.schedule.cadenceLabel}).`
      : "That schedule could not be changed, so nothing happened.");
  }
  if (match.kind === "several") {
    return reply(`Several schedules match that:\n${listSchedulesBrief(match.candidates)}\n\nSay which one to ${verb}, by name.`);
  }
  return reply(`No schedule matches "${target}", so nothing was changed. Your schedules:\n${listSchedulesBrief(schedules)}`);
}

/**
 * Changing a schedule's time, days, words or name. No confirmation, like a
 * pause: nothing is lost, and the reply says what it was and what it is now,
 * so a wrong reading is seen at once and is one sentence to put back.
 */
function resolveChangeSchedule(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.changeSchedule || !input.listSchedules) return null;
  const parsed = parseChangeScheduleRequest(effectiveMessage);
  if (!parsed) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "schedule");
  const schedules = input.listSchedules();
  if (schedules.length === 0) return reply("No schedules are set, so there is nothing to change. Ask me to set one up.");

  let schedule: ScheduleSummary;
  if (!parsed.target.trim()) {
    if (schedules.length > 1) return reply(`Which schedule should I change? Your schedules:\n${listSchedulesBrief(schedules)}`);
    schedule = schedules[0];
  } else {
    const match = matchSchedule(parsed.target, schedules);
    if (match.kind === "several") {
      return reply(`Several schedules match that:\n${listSchedulesBrief(match.candidates)}\n\nSay which one to change, by name.`);
    }
    if (match.kind === "none") {
      return reply(`No schedule matches "${parsed.target}", so nothing was changed. Your schedules:\n${listSchedulesBrief(schedules)}`);
    }
    schedule = match.schedule;
  }

  const outcome = input.changeSchedule(schedule.id, parsed);
  if (!outcome.ok) {
    switch (outcome.reason) {
      case "unchanged": return reply(`"${schedule.name}" is already set that way (${schedule.cadenceLabel}), so nothing was changed.`);
      case "in-the-past": return reply(`That time has already passed, so "${schedule.name}" was left as it is (${schedule.cadenceLabel}). Say a time still ahead.`);
      case "needs-half": return reply(`"${schedule.name}" runs ${schedule.cadenceLabel.toLowerCase()}, so a bare hour could be morning or evening. Say am or pm, and I will move it.`);
      case "needs-time": return reply(`What time should "${schedule.name}" run? Say it with the change, like "move it to 9 am".`);
      case "not-found": return reply("That schedule is no longer set, so nothing was changed.");
      default: return reply("That change could not be made, so the schedule was left as it is.");
    }
  }

  const { before, after } = outcome;
  if (parsed.kind === "name") return reply(`Renamed "${before.name}" to "${after.name}". It still runs ${after.cadenceLabel.toLowerCase()}.`);
  if (parsed.kind === "words") return reply(`"${after.name}" now says "${after.words}" (it said "${before.words}"). It still runs ${after.cadenceLabel.toLowerCase()}.`);
  return reply(`Moved "${after.name}" from ${before.cadenceLabel.toLowerCase()} to ${after.cadenceLabel.toLowerCase()}.`);
}

/**
 * "what did I just ask you?" - answered from the transcript.
 *
 * The composer's recall path matched it against memory and quoted the server
 * room code back; the question was about the previous turn.
 */
function resolveLastAsk(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving) return null;

  const current = effectiveMessage.trim();
  const userTurns = (input.history ?? [])
    .filter((turn) => turn.role === "user" && turn.content.trim().length > 0 && turn.content.trim() !== current)
    .map((turn) => turn.content.trim());

  // "what was the second thing I told you?" - counted from the start of the
  // conversation. The model answered "I don't have any saved memories of
  // things you told me" with the transcript in front of it.
  const nth = parseNthThingRequest(effectiveMessage);
  if (nth !== null) {
    const picked = nth === -1 ? userTurns[userTurns.length - 1] : userTurns[nth - 1];
    if (!picked) {
      return deterministicResult(effectiveMessage, userTurns.length === 0
        ? "You have not told me anything yet in this conversation."
        : `You have said ${userTurns.length} thing${userTurns.length === 1 ? "" : "s"} so far in this conversation, not that many.`, "recap");
    }
    return deterministicResult(effectiveMessage, `You said: "${picked}"`, "recap");
  }

  if (!isLastAskRequest(effectiveMessage)) return null;
  // The client may send the current message as the last turn of the history.
  const previous = [...(input.history ?? [])]
    .reverse()
    .find((turn) => turn.role === "user" && turn.content.trim().length > 0 && turn.content.trim() !== current);

  return deterministicResult(effectiveMessage, previous
    ? `You asked: "${previous.content.trim()}"`
    : "That is the first thing you have asked me in this conversation.", "recap");
}

/** A question about an earlier chat, answered with a quote from the saved chats. */
function resolveChatRecall(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.sessionId) return null;
  const question = parseChatRecall(effectiveMessage);
  if (!question) return null;

  // Less what the user asked to forget, as for search_conversation.
  const conversations = savedConversations(input.sessionId).map((saved) => ({
    title: saved.title, turns: withoutForgotten(saved.turns, input.forgottenFacts ?? [])
  }));
  const text = recallReply(question, conversations, effectiveMessage);
  return text ? deterministicResult(effectiveMessage, text, "recall") : null;
}

/** At most this many saved memories are listed back when a name matches none. */
const listedWhenUnmatched = 8;

/**
 * The forget flow, all of it: the request that names a memory, the answer
 * that declines, and the approval that deletes.
 *
 * Null when this turn is not about forgetting, which is nearly always. The
 * offer is recorded with the memory's stored wording and matched again on
 * approval rather than trusted as an id - the list may have changed between
 * the question and the answer.
 */
/**
 * A memory just saved that says something different from an older one about the
 * same subject. Saved either way - the person said it - and then asked whether it
 * replaces the older one. A yes drops the older; a no keeps both, for a subject
 * that really has two values. Only for a turn that was a statement of fact: a
 * request that also asks for work is not interrupted by a question about memory.
 */
function resolveMemoryConflict(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const reply = (text: string, strategy = "acknowledge", pending?: { tool: string; verb: string; target: string }) =>
    deterministicResult(effectiveMessage, text, strategy, pending);
  const quoted = (bodies: string[]) => bodies.map((body) => `"${body}"`).join(" and ");
  const olderOf = (pending: { arguments?: Record<string, unknown> } | null): Array<{ id: string; body: string }> =>
    Array.isArray(pending?.arguments?.older)
      ? (pending.arguments.older as unknown[]).filter((entry): entry is { id: string; body: string } =>
        typeof (entry as { id?: unknown })?.id === "string" && typeof (entry as { body?: unknown })?.body === "string")
      : [];

  if (approving?.tool === "replace_memory") {
    const fresh = typeof approving.arguments?.fresh === "string" ? approving.arguments.fresh : "";
    const older = olderOf(approving);
    const removed = older.filter((memory) => input.replaceMemory?.(memory.id) ?? false);
    if (removed.length === 0) {
      return reply(`${quoted(older.map((memory) => memory.body))} ${older.length === 1 ? "was" : "were"} already gone, so nothing else changed. Saved: "${fresh}".`);
    }
    return reply(`Replaced. Saved: "${fresh}" - and ${quoted(removed.map((memory) => memory.body))} ${removed.length === 1 ? "is" : "are"} no longer kept.`);
  }
  if (approving) return null;

  const standing = getPendingConfirmation(sessionId);
  if (isDecline(effectiveMessage) && standing?.tool === "replace_memory") {
    clearPendingConfirmation(sessionId);
    const fresh = typeof standing.arguments?.fresh === "string" ? standing.arguments.fresh : "";
    return reply(`Kept both: ${quoted([...olderOf(standing).map((memory) => memory.body), fresh])}.`);
  }

  const write = input.memoryWrite;
  const conflict = write?.conflicts?.[0];
  if (!conflict || write?.persistError) return null;
  const message = input.userMessage.trim();
  const statement = /^(?:please\s+)?(?:remember|note)\b/i.test(message)
    || (looksDeclarative(message) && !classifyIntent(message).action);
  if (!statement) return null;

  const pending = {
    tool: "replace_memory",
    arguments: { fresh: conflict.fresh.body, older: conflict.older },
    request: effectiveMessage
  };
  recordPendingConfirmation(sessionId, pending);
  const older = conflict.older.map((memory) => memory.body);
  return reply(
    `Saved: "${conflict.fresh.body}". I also have ${quoted(older)} from before. `
      + `Should the new one replace ${older.length === 1 ? "it" : "them"}? Say yes to drop the old, or no to keep both.`,
    "confirm",
    { tool: "replace_memory", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
  );
}

function resolveForget(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId) return null;
  const reply = (text: string, strategy = "forget", pending?: { tool: string; verb: string; target: string }) =>
    deterministicResult(effectiveMessage, text, strategy, pending);
  const offer = (pending: Omit<PendingConfirmation, "askedAt">, text: string) => {
    recordPendingConfirmation(sessionId, pending);
    return reply(text, "confirm", { tool: pending.tool, ...describePendingAction({ ...pending, askedAt: Date.now() }) });
  };

  if (approving?.tool === "forget") {
    if (approving.arguments?.all === true) {
      const count = input.forgetAllMemories?.() ?? 0;
      return reply(count > 0
        ? `Deleted every saved memory: ${count} of them. Nothing is saved now.`
        : "Nothing was saved, so nothing was deleted.");
    }
    const fact = typeof approving.arguments?.fact === "string" ? approving.arguments.fact : "";
    const match = matchMemories(fact, allMemories(input));
    if (match.kind !== "one") {
      return reply(`Nothing saved matches "${fact}" any more, so nothing was deleted.`);
    }
    const removed = input.forgetMemory?.(match.memory.id) ?? false;
    return reply(removed
      ? `Deleted from memory: ${match.memory.body}`
      : "The delete did not go through, so nothing was removed.");
  }
  if (approving) return null;

  // "no" to a standing offer withdraws it. Left standing, the offer would
  // wait for the window to expire, and a "yes" meant for something else
  // could land on it in the meantime.
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "forget") {
    clearPendingConfirmation(sessionId);
    return reply("Kept. Nothing was deleted.");
  }

  const parsed = parseForgetRequest(effectiveMessage);
  if (!parsed) return null;

  const memories = allMemories(input);
  if (memories.length === 0) return reply("Nothing is saved, so there is nothing to forget.");

  if (parsed.kind === "all") {
    return offer(
      { tool: "forget", arguments: { all: true }, request: effectiveMessage },
      `This would delete every saved memory - ${memories.length} of them. Say yes to delete them all, or no to keep them.`
    );
  }

  const match = matchMemories(parsed.target, memories);
  if (match.kind === "one") {
    return offer(
      { tool: "forget", arguments: { fact: match.memory.body }, request: effectiveMessage },
      `This would delete the saved memory "${match.memory.body}". Say yes to delete it, or no to keep it.`
    );
  }
  if (match.kind === "several") {
    const listed = match.candidates.map((memory) => `- ${memory.body}`).join("\n");
    return reply(`Several saved memories match "${parsed.target}":\n${listed}\n\nSay which one to forget, in its own words.`);
  }

  const shown = memories.slice(0, listedWhenUnmatched).map((memory) => `- ${memory.body}`).join("\n");
  const more = memories.length > listedWhenUnmatched ? `\n- and ${memories.length - listedWhenUnmatched} more` : "";
  return reply(`Nothing saved matches "${parsed.target}", so nothing was deleted. What is saved:\n${shown}${more}`);
}

/**
 * Marking a memory as important, decided here for the same reason as
 * forgetting - and because it never reached the model at all: "mark the
 * server room code as important" reads as a statement, so the composer
 * answered "Got it." and nothing was marked.
 */
function resolvePin(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.sessionId || !input.pinMemory) return null;
  const parsed = parsePinRequest(effectiveMessage);
  if (!parsed) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "pin");
  const memories = allMemories(input);
  const match = matchMemories(parsed.target, memories);

  if (match.kind === "several") {
    const listed = match.candidates.map((memory) => `- ${memory.body}`).join("\n");
    return reply(`Several saved memories match "${parsed.target}":\n${listed}\n\nSay which one, in its own words.`);
  }
  if (match.kind === "none") {
    // A sentence that merely sounds like a pin request is left to the rest
    // of the pipeline; see PinRequest.explicit.
    if (!parsed.explicit) return null;
    if (memories.length === 0) return reply("Nothing is saved yet, so there is nothing to mark.");
    const shown = memories.slice(0, listedWhenUnmatched).map((memory) => `- ${memory.body}`).join("\n");
    return reply(`Nothing saved matches "${parsed.target}", so nothing was marked. What is saved:\n${shown}`);
  }

  const changed = input.pinMemory(match.memory.id, parsed.pinned);
  if (!changed) return reply("That could not be changed, so nothing was marked.");
  return reply(parsed.pinned
    ? `Marked as important: ${match.memory.body}`
    : `No longer marked as important: ${match.memory.body}`);
}

/**
 * Parse "save a document called X with the text Y" into a title and body.
 *
 * Explicit and shape-bound on purpose: it wants "document" named, a title after
 * called/titled/named, and a body after with/containing/saying or a colon.
 * Anything looser is left to the model rather than risk turning an ordinary
 * sentence into a stored document.
 */
export function parseSaveDocumentRequest(message: string): { title: string; body: string } | null {
  const text = (message ?? "").trim();
  const match = /^(?:please\s+)?(?:save|create|make|store|write|add|start)\s+(?:me\s+)?(?:a|an|the)?\s*(?:new\s+)?(?:knowledge\s+)?document\s+(?:called|titled|named|labell?ed)\s+["']?(.+?)["']?\s*(?:with(?:\s+the)?\s+(?:text|content|body)?|containing|that\s+says|saying|[:,-])\s*:?\s*["']?([\s\S]+?)["']?$/i
    .exec(text);
  if (!match) return null;
  const title = match[1].trim();
  const body = match[2].trim();
  if (!title || !body) return null;
  return { title, body };
}

/**
 * Save a knowledge document deterministically, off the model. Mirrors the
 * memory resolvers: the request carries the title and body, and the only work
 * is storing them. A title that already exists is refused rather than
 * duplicated, the same as write_document does.
 */
function resolveSaveDocument(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.saveDocument) return null;
  const parsed = parseSaveDocumentRequest(effectiveMessage);
  if (!parsed) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "document");
  const exists = (input.documents ?? []).some(
    (document) => document.title.trim().toLowerCase() === parsed.title.toLowerCase()
  );
  if (exists) {
    return reply(`A document called "${parsed.title}" already exists. Ask me to update it, or use a different title.`);
  }

  const saved = input.saveDocument(parsed.title, parsed.body);
  return saved
    ? reply(`Saved the document "${parsed.title}".`)
    : reply("There is nowhere to save documents right now, so nothing was stored.");
}

/** Whether the request asks to see the list of knowledge documents (plural). */
export function isListDocumentsRequest(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (/\bdocuments?\s+(?:called|titled|named)\b/.test(text)) return false;
  return /\b(?:list|show|see|view)\s+(?:me\s+)?(?:my|the|all|any)?\s*documents\b/.test(text)
    || /\bwhat\s+documents\b/.test(text)
    || /\bwhich\s+documents\b/.test(text)
    || /\bhow\s+many\s+documents\b/.test(text)
    || /\b(?:my|the|all)\s+documents\b\s*\??$/.test(text);
}

/** List the knowledge documents deterministically, off the model. */
function resolveListDocuments(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !isListDocumentsRequest(effectiveMessage)) return null;
  const documents = input.documents ?? [];
  if (documents.length === 0) {
    return deterministicResult(effectiveMessage,
      "You have no documents saved yet. Say \"save a document called X with ...\" to add one.", "list");
  }
  const lines = documents.map((document) => `- ${document.title}`).join("\n");
  return deterministicResult(effectiveMessage, `Your documents (${documents.length}):\n${lines}`, "list");
}

/**
 * Parse "plan an app for X" into the description to plan. The leading verb must
 * be plan/outline/sketch - a plan, not a build - and it must name an app-like
 * thing, so "plan my week" or "build an app" do not match.
 */
export function parsePlanAppRequest(message: string): string | null {
  const text = (message ?? "").trim();
  const match = /^(?:please\s+)?(?:plan|outline|sketch)\s+(?:out\s+|me\s+)?(?:a|an|the)?\s*(?:app|application|tool|program|system|tracker|dashboard|feature|api)\b\s*(?:for|to|that|which|about|:|-)?\s*(.+)$/i
    .exec(text);
  if (!match) return null;
  // Strip a trailing "do not build it yet" / "just plan it" clause: left in, it
  // fed planProject junk records ("Not", "Yet" from "do not build it yet").
  const description = match[1]
    .replace(/\s*[,;.-]?\s*(?:but\s+)?(?:do\s+not|don'?t|do\s*nt)\s+build\b[\s\S]*$/i, "")
    .replace(/\s*[,;.-]?\s*(?:without\s+building|just\s+plan(?:ning)?|only\s+plan(?:ning)?|no\s+build|for\s+now|not\s+yet)\b[\s\S]*$/i, "")
    .trim();
  return description.length >= 3 ? description : null;
}

/**
 * Plan an app deterministically, off the model. Mirrors the other resolvers:
 * planProject already turns a description into records and fields, so a plan
 * request needs no model and never turns into a build.
 */
function resolvePlanApp(
  _input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving) return null;
  const description = parsePlanAppRequest(effectiveMessage);
  if (!description) return null;

  const spec = planProject(description);
  // Nothing concrete to store means there is nothing to plan yet; let the rest
  // of the pipeline ask for detail rather than print an empty plan.
  if (spec.entities.length === 0) return null;

  const entities = spec.entities
    .map((entity) => `- ${entity.label}: ${entity.fields.map((field) => `${field.name} (${field.type})`).join(", ")}`)
    .join("\n");
  return deterministicResult(
    effectiveMessage,
    `Here is a plan for "${spec.title}" (nothing built yet):\n${entities}\n\nSay "build it" when you want me to create it.`,
    "plan"
  );
}

/** Parse "add to my Roadmap document: hire two engineers" into a title and addition. */
export function parseAppendDocumentRequest(message: string): { title: string; addition: string } | null {
  const text = (message ?? "").trim();
  let match = /^(?:please\s+)?(?:add|append|put)\s+(?:this\s+)?to\s+(?:my|the)?\s*(.+?)\s+document\s*[:,-]\s*(.+)$/i.exec(text);
  if (match) return { title: match[1].trim(), addition: match[2].trim() };
  match = /^(?:please\s+)?(?:add|append|put)\s+(.+?)\s+(?:to|in|into)\s+(?:my|the)?\s*(.+?)\s+document\b/i.exec(text);
  if (match) return { title: match[2].trim(), addition: match[1].trim() };
  return null;
}

/** Append to a knowledge document deterministically, off the model. */
function resolveAppendDocument(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving || !input.updateDocument) return null;
  const parsed = parseAppendDocumentRequest(effectiveMessage);
  if (!parsed) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "document");
  const wanted = parsed.title.toLowerCase();
  const documents = input.documents ?? [];
  const doc = documents.find((document) => document.title.trim().toLowerCase() === wanted)
    ?? documents.find((document) => document.title.toLowerCase().includes(wanted));
  if (!doc) {
    return reply(`There is no document called "${parsed.title}". Say "save a document called ${parsed.title} with ..." to create it.`);
  }

  const next = doc.body.trimEnd() ? `${doc.body.trimEnd()}\n${parsed.addition}` : parsed.addition;
  return input.updateDocument(doc.id, next)
    ? reply(`Added to "${doc.title}".`)
    : reply(`I couldn't update "${doc.title}", so nothing was changed.`);
}

/** Parse "search my documents for X" / "find X in my documents" into the query. */
export function parseSearchDocumentsRequest(message: string): string | null {
  const text = (message ?? "").trim();
  let match = /^(?:please\s+)?(?:search|find|look)\s+(?:up\s+|through\s+|in\s+)?(?:my|the|all)?\s*documents?\s+(?:for|containing|about|mentioning|with)\s+(.+)$/i.exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  match = /^(?:please\s+)?(?:search|find)\s+(.+?)\s+in\s+(?:my|the|all)?\s*documents?\b/i.exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  return null;
}

/** Search the knowledge documents deterministically, off the model. */
function resolveSearchDocuments(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  if (approving) return null;
  const query = parseSearchDocumentsRequest(effectiveMessage);
  if (!query) return null;

  const reply = (text: string) => deterministicResult(effectiveMessage, text, "list");
  const documents = input.documents ?? [];
  if (documents.length === 0) return reply("You have no documents saved yet.");

  const needle = query.toLowerCase();
  const matches = documents.filter(
    (document) => document.title.toLowerCase().includes(needle) || document.body.toLowerCase().includes(needle)
  );
  if (matches.length === 0) return reply(`Nothing in your documents mentions "${query}".`);
  const lines = matches.map((document) => `- ${document.title}`).join("\n");
  return reply(`Documents mentioning "${query}" (${matches.length}):\n${lines}`);
}

/**
 * Parse "delete my Scratch document" / "remove the document called Notes" into
 * the title to delete. Requires both a delete verb and the word "document", so
 * an ordinary sentence can't trigger a destructive op.
 */
export function parseDeleteDocumentRequest(message: string): string | null {
  const text = (message ?? "").trim();
  const verb = "(?:delete|remove|discard|trash|drop|erase|get\\s+rid\\s+of)";
  // "delete the document called/titled/named X"
  let match = new RegExp(
    `^(?:please\\s+)?${verb}\\s+(?:my|the|that)?\\s*(?:knowledge\\s+)?document\\s+(?:called|titled|named|labell?ed)\\s+["']?(.+?)["']?$`,
    "i"
  ).exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  // "delete my X document"
  match = new RegExp(
    `^(?:please\\s+)?${verb}\\s+(?:my|the|that)?\\s*(.+?)\\s+(?:knowledge\\s+)?document\\b`,
    "i"
  ).exec(text);
  if (match) return match[1].trim().replace(/[?.!]+$/, "");
  return null;
}

/**
 * Delete a knowledge document deterministically, with a confirm-then-do flow.
 *
 * Left to the model, delete_document hit the level-3 permission gate, came back
 * "needs the user's confirmation", and the model retried with placeholder
 * titles across several rounds, invented a confirm_action tool, and returned an
 * empty reply - the document was never removed and no confirmation was ever
 * offered. Mirrors resolveForget: offer, then act on the user's "yes".
 */
function resolveDeleteDocument(
  input: OrchestratorInput,
  approving: PendingConfirmation | null,
  effectiveMessage: string
): OrchestratorResult | null {
  const sessionId = input.sessionId;
  if (!sessionId || !input.deleteDocument) return null;

  const reply = (text: string, strategy = "document", pending?: { tool: string; verb: string; target: string }) =>
    deterministicResult(effectiveMessage, text, strategy, pending);
  const documents = input.documents ?? [];
  const findDoc = (title: string) => {
    const wanted = title.trim().toLowerCase();
    return documents.find((document) => document.title.trim().toLowerCase() === wanted)
      ?? documents.find((document) => document.title.toLowerCase().includes(wanted));
  };

  if (approving?.tool === "delete_document") {
    const title = typeof approving.arguments?.title === "string" ? approving.arguments.title : "";
    const doc = findDoc(title);
    if (!doc) return reply(`There is no document called "${title}" any more, so nothing was deleted.`);
    const removed = input.deleteDocument(doc.id);
    return reply(removed
      ? `Deleted the document "${doc.title}".`
      : "The delete did not go through, so nothing was removed.");
  }
  if (approving) return null;

  // "no" to a standing delete offer withdraws it, the same as forget.
  if (isDecline(effectiveMessage) && getPendingConfirmation(sessionId)?.tool === "delete_document") {
    clearPendingConfirmation(sessionId);
    return reply("Kept. Nothing was deleted.");
  }

  const parsed = parseDeleteDocumentRequest(effectiveMessage);
  if (!parsed) return null;

  if (documents.length === 0) {
    return reply("You have no documents saved, so there is nothing to delete.");
  }

  const doc = findDoc(parsed);
  if (!doc) {
    const shown = documents.slice(0, listedWhenUnmatched).map((document) => `- ${document.title}`).join("\n");
    return reply(`There is no document called "${parsed}", so nothing was deleted. Your documents:\n${shown}`);
  }

  const pending = { tool: "delete_document", arguments: { title: doc.title }, request: effectiveMessage };
  recordPendingConfirmation(sessionId, pending);
  return reply(
    `This would delete the document "${doc.title}". Say yes to delete it, or no to keep it.`,
    "confirm",
    { tool: "delete_document", ...describePendingAction({ ...pending, askedAt: Date.now() }) }
  );
}

function toResult(modelReply: Awaited<ReturnType<ModelRouter["generate"]>>): OrchestratorResult {
  return {
    model: modelReply.model,
    assistantMessage: modelReply.output,
    inputTokens: modelReply.inputTokens,
    outputTokens: modelReply.outputTokens,
    strategy: modelReply.strategy,
    buildRequest: modelReply.buildRequest,
    groundedOn: modelReply.groundedOn,
    groundedOnHistory: modelReply.groundedOnHistory
  };
}

/** Rough token estimate, matching the router's own accounting. */
function estimateTokens(value: string): number {
  return Math.max(1, Math.ceil(value.length / 4));
}

/**
 * What asking the local model came to: an answer, or why there was none.
 *
 * The why used to be thrown away - this returned null whatever happened, and
 * the caller recorded every null as "No local model was available". A model
 * that was installed and loaded and then ran until the timeout was filed
 * under the same words as a machine with no model at all.
 */
type LocalModelAttempt =
  | {
    ok: true;
    text: string;
    model: string;
    toolsUsed: ToolOutcome[];
    /** Why that model: the kind of task the request was read as (modelRouting.ts). */
    routing?: Routing;
    awaitingConfirmation?: { tool: string; arguments: Record<string, unknown> };
    actionAudit?: ActionAudit;
  }
  | {
    ok: false;
    /** What happened, in a sentence. The task keeps it as its error. */
    reason: string;
    /**
     * "unavailable": no model could take the work - none answering, none
     * installed, none that would load. "stopped": the turn was stopped before
     * it finished. "failed": a model took it and came back without an answer.
     */
    kind: "unavailable" | "stopped" | "failed";
    /**
     * True when asking again would end the same way - the request is longer
     * than the model's window - so the reply does not suggest it.
     */
    final?: boolean;
    /** True when the graphics card was too busy for the models tried (another program using it). */
    busyCard?: boolean;
    actionAudit?: ActionAudit;
  };

/**
 * Ask a local model, or say why that could not produce an answer.
 *
 * Availability is checked per request rather than cached. The engine can stop
 * mid-session, or still be starting when the first question arrives, and a
 * cached "unavailable" would keep the feature dark until a restart for no
 * reason the user could see.
 */
async function answerWithLocalModel(
  input: OrchestratorInput,
  /** Facts already retrieved for this question, so the model need not re-find them. */
  known: string[] = [],
  /**
   * What to actually ask, when it differs from input.userMessage — the merged
   * buildRequest for a "plan" turn, which carries an earlier turn's context
   * that the current message alone does not.
   */
  askAs?: string,
  /** Tool names the user authorised this turn; see the permission ladder. */
  confirmedActions?: ReadonlySet<string>,
  /** The held call that was approved; its arguments are the ones that run. */
  approvedCall?: { tool: string; arguments: Record<string, unknown> }
): Promise<LocalModelAttempt> {
  // The conversation's own model when it has one; the usual choice otherwise.
  const base = readLocalModelConfig();
  const config = withChosenModel(base, input.model);
  const availability = await checkAvailability(config);
  if (!availability.available) return { ok: false, kind: "unavailable", reason: availability.reason };

  const { sessionId } = input;
  const onToolStart = sessionId ? (tool: string) => setActivity(sessionId, tool) : undefined;
  const onToolsDone = sessionId ? () => clearRunningTool(sessionId) : undefined;

  // The agent loop rather than a single completion.
  //
  // A one-shot call could only work with whatever context happened to be
  // attached to the request, which meant the model saw at most a handful of
  // memories and never the documents. Here it asks for what it needs and gets
  // the real thing back — and can follow one lookup with another.
  // Stated as fact rather than as a hint, and stated as already saved rather
  // than merely found. Without "do not save it again", a remember-then-ask
  // turn handed the fact over correctly and the model still called remember
  // on it a second time — redundant at best, and confusing when that second,
  // unnecessary write failed and the reply had to explain a failure that
  // never needed to happen.
  const baseQuestion = askAs ?? input.userMessage;

  const question = known.length > 0
    ? `${baseQuestion}\n\nAlready in the user's saved memory — it is stored, do not save it again, `
      + `just use it directly:\n`
      + known.map((fact) => `- ${fact}`).join("\n")
    : baseQuestion;

  // Worked down in order rather than betting on one.
  //
  // A model that is listed is not a model that will load. Asked to answer,
  // the engine returned 500 "cudaMalloc failed: out of memory" for the 8B model
  // and a failed CPU buffer allocation for the 3B one — while the app went on
  // reporting the first as available and silently falling back on every single
  // question, with nothing on screen to say why.
  // Code work goes to the coding model when one is installed.
  //
  // The chat model runs everything by default, and for conversation that is
  // right. For editing a file it is not: asked to use edit_file on a real path,
  // the 1.9GB chat model replied "Got it - I'll keep that in mind for this
  // conversation" and called no tool at all. The tools were fine; the model
  // did not act. The same request to the coding model picks the tool.
  //
  // Put in front of the ordinary candidates rather than replacing them, so if
  // it fails to load the existing fallback still works its way down the list.
  //
  // Widened on 2026-11-23 to every kind of task (modelRouting.ts): a quick question goes to the
  // fast model, a hard one to the model that thinks, code and tools to the coder, writing to the
  // model that writes best. A model the person chose - TRHAI_MODEL, or the conversation's own
  // pick - still goes first; the rest of the order is the fallback if it will not load.
  const routing = taskKindFor(input.userMessage ?? "", { mode: input.mode });
  const candidates = modelOrderFor(routing.kind, availability.installedModels, {
    hardware: knownHardware(),
    loaded: availability.loadedModels ?? [],
    pinned: pinnedModel(config, availability.installedModels),
    // A model stalled on the graphics card a few minutes ago: a small one first until it clears.
    busy: cardRecentlyBusy()
  });
  const attempted: string[] = [];
  // Why the last model that could not be used was not, for when none could.
  let lastUnusable = "";
  // A queue rather than the list itself: a model that stalls on a busy card
  // hands the turn to one small model and no other (see the stalled case below).
  const queue = [...candidates];
  // What the model is asked: the question, and once a model has declined it, the question again
  // with the instruction to do it in full (declines.ts).
  let asked = question;
  // The first reply that only declined, kept: if asking again fails outright, it is still an answer.
  let declined: { text: string; model: string; toolsUsed: ToolOutcome[]; actionAudit?: ActionAudit } | null = null;
  // A piece of writing that was declined is asked for again as a writer, with no tools and none of
  // the rules about brevity (declines.ts). Only writing: a declined question about this machine,
  // asked without its tools, would be answered from nothing.
  let writingOnly = false;
  // The first reply that said plainly the work was not done (the model was told to act, reminded,
  // and called no tool): kept while the next model is given the request, as the answer if that one
  // cannot be used.
  let notDone: { text: string; model: string; toolsUsed: ToolOutcome[]; actionAudit?: ActionAudit } | null = null;

  while (queue.length > 0) {
    const model = queue.shift()!;
    attempted.push(model);
    const result = await runAgent({ ...config, model }, asked, {
    memories: (input.memoryContext ?? []).map((entry, index) => ({
      id: entry.id ?? `memory-${index}`,
      title: entry.title,
      body: entry.body,
      pinned: entry.pinned ?? false,
      createdAt: entry.createdAt ?? new Date(index).toISOString()
    })),
    knowledge: (input.knowledge ?? []).map((entry) => ({
      id: entry.id,
      title: entry.title,
      body: entry.body,
      pinned: entry.pinned ?? false,
      createdAt: entry.createdAt,
      documentTitle: entry.documentTitle
    })),
    saveMemory: input.saveMemory,
    forgetMemory: input.forgetMemory,
    todo: input.todo,
    calendar: input.calendar,
    business: input.business,
    growth: input.growth,
    documents: input.documents,
    saveDocument: input.saveDocument,
    updateDocument: input.updateDocument,
    deleteDocument: input.deleteDocument,
    pinMemory: input.pinMemory,
    launchApp: input.launchApp,
    stopApp: input.stopApp,
    runningApps: input.runningApps,
    listApps: input.listApps,
    authorApp: input.authorApp,
    generateText: input.generateText,
    confirmedActions,
    ...(approvedCall ? { approvedCall } : {}),
    unattended: input.unattended,
    // The turn's Stop, for the tools that ask a model themselves - the loop's
    // own request takes it below.
    cancel: input.cancel,
    sessionId: input.sessionId,
    recallProject: input.recallProject,
    memoriesInCategory: input.memoriesInCategory,
    impliedFile: input.impliedFile,
    agent: input.agent,
    // The same stand-ins the approval uses, so the check before a message is
    // held sees what the send after it will. Without this a test's "a phone is
    // linked" reached only the send, the check read the real machine, and the
    // result depended on whether the PC running the suite had a phone linked.
    ...(input.messaging ? { messaging: input.messaging } : {}),
    // And the same vision model the images route uses, so look_at_image in
    // the loop sees what a test's stand-in sees rather than the real engine.
    ...(input.vision ? { vision: input.vision } : {}),
    // And the same sensors resolveMachineReading reads.
    ...(input.readTelemetry ? { readTelemetry: input.readTelemetry } : {}),
    ...(input.inspectUnreal ? { inspectUnreal: input.inspectUnreal } : {}),
    // And the same web resolveSavePage fetches from: fetch_url reads a page's
    // text out of what that serves.
    ...(input.fetchPageAsServed ? { fetchPage: async (url: string) => readablePage(await input.fetchPageAsServed!(url)) } : {}),
    // The transcript the request already carries, so "what did I just ask you"
    // is answerable without saving every turn to memory first - less what the
    // user has asked to forget (see withoutForgotten). Both the model's
    // history and search_conversation read this.
    conversation: withoutForgotten(input.history ?? [], input.forgottenFacts ?? []),
    // And every saved conversation, this one in full and the earlier ones, for search_conversation to
    // reach back into - less what the user asked to forget, as above.
    ...(sessionId ? {
      pastConversations: () => savedConversations(sessionId).map((saved) => ({
        ...saved, turns: withoutForgotten(saved.turns, input.forgottenFacts ?? [])
      }))
    } : {}),
    // The user's own words, so a built app is named after what they asked for
    // rather than after the model's paraphrase of it.
    //
    // input.userMessage, not baseQuestion: baseQuestion is the constructed
    // prompt, and it carries the instruction telling the model to call
    // build_app. Naming an app from that produced folders called
    // calculator-call-build-app and snake-game-call-build-app - right at the
    // front, wrong from there on.
    request: input.userMessage,
    ...(input.modelNotes ? { notes: input.modelNotes } : {}),
    ...(input.developmentStep ? { developmentStep: true } : {}),
    ...(writingOnly ? { writingOnly: true } : {}),
    ...(routing.kind === "creative" && !input.partOfPlan ? { writeInParts: true } : {})
  }, engineFetch, onToolStart, input.onToken, input.unattended, input.cancel, onToolsDone);

    // Declined rather than done: asked once more, told to do it in full - by the next model for this
    // kind of task when there is one, which may not share this one's reasons, else by the same one.
    // Not a step of a plan (the plan reports a step that was not done), not once a tool has run,
    // and only once: a second decline is the answer.
    const declinedThis = result.ok && result.toolsUsed.length === 0 && declinesTheTask(result.text);
    // Counted against the model however it is handled (modelUsage.ts): a second decline is the answer, and still a decline.
    if (declinedThis) recordModelDecline(model);
    if (declinedThis && !declined && !input.partOfPlan) {
      console.warn(`[assist] ${model} declined the request; asking again, told to do it in full`);
      declined = { text: result.text, model: result.model, toolsUsed: result.toolsUsed, ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };
      asked = `${question}\n\n${insistOnTheTask}`;
      writingOnly = routing.kind === "creative";
      input.onReset?.();
      // The rest of the order stays behind it, as the fallback if the next one will not load.
      if (queue.length === 0) queue.push(model);
      continue;
    }

    // Told to act, reminded once, and still no tool called: what came back is an honest "that did not
    // get done" (agentLoop.ts). Known issue #3 - the 7B coder answers in words instead of calling the
    // tool in about a third of requests - and the owner's rule is that AETHQORIN does what it is told.
    // So the next model for this kind of task is given the request once; it may not share the habit.
    // Not the same model again (it has already been reminded), not once something was changed on the
    // way (doing part of it twice is worse than saying it was not done), and only once.
    if (result.ok && result.notDone && !notDone && queue.length > 0
      && !result.toolsUsed.some((used) => used.ok && changesSomething(used.name))) {
      console.warn(`[assist] ${model} did not act on the request; giving it to ${queue[0]}`);
      notDone = { text: result.text, model: result.model, toolsUsed: result.toolsUsed, ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };
      input.onReset?.();
      continue;
    }

    if (result.ok) {
      return {
        ok: true,
        text: inOwnName(result.text),
        model: `local/${result.model}`,
        toolsUsed: result.toolsUsed,
        routing,
        ...(result.awaitingConfirmation ? { awaitingConfirmation: result.awaitingConfirmation } : {}),
        ...(result.actionAudit ? { actionAudit: result.actionAudit } : {})
      };
    }

    // Stopped on purpose. Nothing failed, and no other model is asked to
    // start it again.
    if (result.stopped) return { ok: false, kind: "stopped", reason: stoppedBeforeFinishing, ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };

    // Asked again after a decline, and that went wrong: the first reply is still an answer.
    if (declined) {
      console.warn(`[assist] asking ${model} again after a decline did not work (${result.reason}); keeping the first reply`);
      return { ok: true, text: inOwnName(declined.text), model: `local/${declined.model}`, toolsUsed: declined.toolsUsed, routing, ...(declined.actionAudit ? { actionAudit: declined.actionAudit } : {}) };
    }

    // Given to the next model after the first did not act, and that one could not be used: the first
    // model's plain "not done" is still the true answer, rather than a failure the user did not cause.
    if (notDone) {
      console.warn(`[assist] giving the request to ${model} did not work (${result.reason}); keeping "not done"`);
      return { ok: true, text: inOwnName(notDone.text), model: `local/${notDone.model}`, toolsUsed: notDone.toolsUsed, routing, ...(notDone.actionAudit ? { actionAudit: notDone.actionAudit } : {}) };
    }

    // Had not written a word long after it should have: the graphics card is
    // busy with another program (modelRouting.ts). One small model is given the
    // turn - it needs less of the card - and no more: a third try on the same
    // busy card is the user waiting again for the same answer. Not once
    // something has changed, for the reason given below.
    if (result.stalled) {
      noteBusyCard();
      console.warn(`[assist] ${model} stalled on a busy graphics card: ${result.reason}`);
      const changed = result.toolsUsed.some((used) => used.ok && changesSomething(used.name));
      const smaller = changed || isBigModel(model) === false
        ? undefined
        : queue.find((name) => !attempted.includes(name) && !isBigModel(name));
      if (!smaller) return { ok: false, kind: "failed", reason: result.reason, busyCard: true, ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };
      queue.splice(0, queue.length, smaller);
      lastUnusable = result.reason;
      continue;
    }

    // Only a model that could not be loaded, or that produced nothing at all,
    // is worth replacing. One that loaded and answered badly will answer
    // badly again, and trying every installed model against it just makes the
    // user wait. A model that timed out or ran past its length limit is one
    // of those: it was asked, and it did not come back with an answer.
    //
    // Logged either way. This used to return null in silence, which meant a
    // model failing mid-conversation was invisible: the caller fell back to a
    // deterministic reply that looks like a deliberate answer, and nothing
    // anywhere said the model had been asked and had failed.
    if (!result.modelUnusable) {
      console.warn(`[assist] ${model} could not answer: ${result.reason}`);
      return { ok: false, kind: "failed", reason: result.reason, ...(result.tooLong ? { final: true } : {}), ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };
    }
    // Never once something has changed. The next model starts the request
    // from the beginning, so it would make the same change a second time -
    // seen live as two schedules for one request, and as an edit about to be
    // repeated after the first model's reply was thrown away. The loop itself
    // answers with what was done in this case; this holds even if it stops.
    if (result.toolsUsed.some((used) => used.ok && changesSomething(used.name))) {
      console.warn(`[assist] ${model} unusable after it changed something, so no other model is tried: ${result.reason}`);
      return { ok: false, kind: "failed", reason: result.reason, ...(result.actionAudit ? { actionAudit: result.actionAudit } : {}) };
    }
    console.warn(`[assist] ${model} unusable: ${result.reason}`);
    lastUnusable = result.reason;
  }

  if (attempted.length === 0) return { ok: false, kind: "unavailable", reason: "No local model is installed." };
  console.error(`[assist] no local model could be loaded; tried ${attempted.join(", ")}`);
  return {
    ok: false,
    kind: "unavailable",
    reason: `None of the installed models could take it (tried ${attempted.join(", ")}). ${lastUnusable}`
  };
}


/**
 * A request asked for as several steps, done one after another.
 *
 * Each step is its own turn through runAssistantOrchestrator, with the steps already done in its
 * conversation, so the tools, the composer, the confirmations and the model see nothing new. A step
 * that did not happen (a failure, a stop, a reply that says it was not done, a file it reported
 * writing that is not on disk) ends the plan there,
 * and the steps left are recorded as the session's resumable task, so "continue" carries on. A step
 * held for a yes ends the plan the same way: the yes answers that step, and "continue" does the rest.
 * The reply is the report: each step, done or not, and how to carry on. Nothing is claimed for a
 * step that did not answer.
 */
async function runPlan(input: OrchestratorInput, steps: string[]): Promise<OrchestratorResult> {
  const outcomes: StepOutcome[] = [];
  const history = [...(input.history ?? [])];
  const toolsUsed: ToolOutcome[] = [];
  let lastModel = "local";
  let routing: Routing | undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let pendingConfirmation: OrchestratorResult["pendingConfirmation"];
  let stoppedAt = steps.length;

  input.onToken?.(`Doing this in ${steps.length} steps.\n`);
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (input.cancel?.aborted) { stoppedAt = index; break; }
    const { result, files, items } = await watchingStep(() => runAssistantOrchestrator({ ...input, userMessage: step, history, partOfPlan: true, onToken: undefined }));
    // The reply is one piece of evidence; the file it says it wrote is another, and it is looked for,
    // and so is each task, event and schedule it says it added, in its list.
    const replied = stepSucceeded(result);
    const missing = replied ? missingAfterStep(files, result.toolsUsed) : [];
    const gone = replied
      ? goneAfterStep(items, result.toolsUsed, {
        task: input.todo ? () => input.todo!.list() : undefined,
        event: input.calendar ? () => input.calendar!.list() : undefined,
        schedule: () => listSchedules()
      })
      : [];
    const found = [missing.length > 0 ? missingFilesNote(missing) : "", gone.length > 0 ? goneItemsNote(gone) : ""].filter(Boolean).join(" ");
    const done = replied && !found;
    const said = found || firstLine(result.assistantMessage);
    const cut = !found && said.endsWith("…");
    outcomes.push({ step, done, said, ...(cut ? { full: result.assistantMessage.trim() } : {}) });
    // The next step reads what this one said, so it is told what was found too.
    const told = found ? [result.assistantMessage, found].join("\n\n") : result.assistantMessage;
    history.push({ role: "user", content: step }, { role: "assistant", content: told });
    toolsUsed.push(...(result.toolsUsed ?? []));
    lastModel = result.model || lastModel;
    routing = result.routing ?? routing;
    inputTokens += result.inputTokens;
    outputTokens += result.outputTokens;
    input.onToken?.(`${index + 1}. ${step} — ${done ? "done" : "not done"}. ${said}\n`);
    if (result.pendingConfirmation) pendingConfirmation = result.pendingConfirmation;
    if (!done) { stoppedAt = index + 1; break; }
  }

  const remaining = steps.slice(stoppedAt);
  if (remaining.length > 0 && input.sessionId) {
    // What is left is the task "continue" resumes; its words are the steps, joined the way they split.
    recordTask(input.sessionId, { request: remaining.join(", then "), taskType: "plan", status: "blocked" });
  }
  const text = planReport(outcomes, remaining, Boolean(pendingConfirmation));
  return {
    model: lastModel,
    assistantMessage: text,
    inputTokens,
    outputTokens,
    strategy: "steps",
    toolsUsed,
    ...(pendingConfirmation ? { pendingConfirmation } : {}),
    ...(routing ? { routing } : {}),
    groundedOn: [],
    groundedOnHistory: 0
  };
}
