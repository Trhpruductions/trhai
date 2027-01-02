import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { addedAfterReturn } from "./editReport.js";
import { normalizeSpelling } from "./spelling.js";
import { matchMemories, type FactMatch } from "./factWording.js";
import { selectRelevantMemories, type ScorableMemory } from "./memoryRelevance.js";
import { evaluateArithmetic, formatNumber } from "./arithmetic.js";
import { describeDifference, shiftDate } from "./dateMath.js";
import { shiftClock } from "./clockMath.js";
import {
  amendProject, changesFrom, asksForASite, classifyRequest, deriveTitle, findScriptFault, generateProject, originalRequestFrom,
  parseVideoScript, planProject, slugify, titleFrom, videoScriptPrompt, withChanges, type VideoScript
} from "@ascend/shared";
import { renderVideo } from "./videoRender.js";
import { describeMusicVideos, listMusicVideos, parseMusicVideoRequest, whyNotMusicVideo } from "./musicVideoFiles.js";
import { musicVideoStatus, startMusicVideo } from "./musicVideoJob.js";
import { describeMadeDocument, documentsFolder, makeDocument, parseDocumentFormats } from "./documentMaker.js";
import { describeMadePresentation, makePresentation, parsePresentationFormats } from "./presentationMaker.js";
import { convertMedia, describeMadeMedia, mediaFormatList, parseClock, parseMediaFormat, parseQuality } from "./mediaConverter.js";
import { bracketedNoteIn, describeMadeSpeech, makeSpeechFile, speechFormats, type SpeechFormat } from "./speechFileMaker.js";
import { describeMadePicture, makePicture } from "./pictureMaker.js";
import { describeMadeSpreadsheet, makeSpreadsheet, parseSpreadsheetFormats } from "./spreadsheetMaker.js";
import { expandKnownFolder } from "./knownFolders.js";
import { noteMadeFiles } from "./madeFiles.js";
import { noteStepFile, noteStepItem, type StepItem } from "./stepWorld.js";
import type { RunningApp, StartResult } from "./appRunner.js";
import { authorPrompt, codePrompt, findAppFault, withOwnCheck, findCodeFault, parseAuthoredFiles, type AuthoredFile } from "./appAuthor.js";
import { fitsOnOnePage, namedControls, missingFromPage, pageFrom, pagePrompt, siteFiles } from "./sitePage.js";
import { tryButtons } from "./pageOpen.js";
import { makeKindOf, wantsAnInstalledApp } from "./makeRequests.js";
import { verifyBuiltProject } from "./buildVerification.js";
import { describeConfirmationNeeded, requiresConfirmation } from "./toolPermissions.js";
import {
  listDirectoryAt,
  listWorkspace,
  maxOpenedBytes,
  readFileAt,
  readWorkspaceFile,
  resolveInWorkspace,
  workspaceRelative,
  workspaceRoot,
  moveFileAt, writeFileAt,
  writeWorkspaceFile
} from "./workspace.js";
import { elisionIn, fileView, fitsOneRead, maxToolResultTokens, shortenToTokens } from "./contextBudget.js";
import { messageProblem, sendEmail, sendingTools, sendText, type MessagingDeps } from "./messaging.js";
import { extractDocumentText, isDocumentPath, maxDocumentBytes } from "./documentText.js";
import { readableAtOnce, summarizeLongText, type GenerateText } from "./summarize.js";
import { daysAskedFor, timeAskedFor } from "./scheduleRequest.js";
import { dayAskedFor, localDay } from "./dayWords.js";
import { imageKind, lookAtImages, maxImageBytes, type VisionImage, type VisionResult } from "./vision.js";
import { readLocalModelConfig, stoppedBeforeFinishing } from "./localModel.js";
import { describeTelemetry, readFreeSpace, readGpuHeadroom, readTelemetry, readTopMemoryPrograms } from "./systemTelemetry.js";
import { unrealInspectionScopes, type UnrealInspectionRequest, type UnrealInspectionScope } from "./unrealInspectionQueue.js";
import { fetchWebPage } from "./webFetch.js";
import { describeProject, detectProject } from "./projectDetect.js";
import { webSearch } from "./webSearch.js";
import { noteReading, noteSources } from "./agentActivity.js";
import { renderMockupPrompt, extractRendering, findRenderFault, saveRendering, inferKind, type RenderKind } from "./renderMockup.js";
import { commandsArmed, describeRun, runCommand } from "./commandRunner.js";
import { resolveForAccess } from "./machinePaths.js";
import { explainMiss } from "./projectContext.js";
import { activeProject, impliedFileFor, noteFileTouched, noteProjectTouched, withinActiveProject } from "./activeProject.js";
import { applyEdit, codeItRewrites, describeEdit, placeholderIn, replacesMostOf } from "./fileEdit.js";
import { beginEvent, endEvent, recordEvent } from "./executionLog.js";
import { recordToolUse } from "./toolUsage.js";
import { recordActivity } from "./activityRecord.js";
import { enterStage } from "./reasoningStage.js";
import {
  addSchedule, calendarWords, describeAction, describeCadence, listSchedules, updateSchedule, type Cadence, type ScheduleChange
} from "./scheduleStore.js";
import { findNamedSchedule } from "./scheduleChange.js";
import { parseOnceTime } from "./onceTime.js";
import { describeTestRun, detectTestCommand, runProjectTests, testScripts, type TestCommand } from "./testRunner.js";
import { openUnrealGame, stopUnrealGame, unrealProject } from "./unrealProject.js";
import { auditableProject, describeAudit, runDependencyAudit } from "./dependencyAudit.js";
import { describeMadeImage, editImage, imageFormatList, parseImageFormat, parseImageQuality, parseShape, parseTurn, readPixels, type ImageEdit } from "./imageEditor.js";
import { growthToolNames, runGrowthTool, type GrowthAccess, type GrowthToolName } from "./growthTools.js";
import { gameToolNames, runGameTool, type GameFolders } from "./gameDevTools.js";
import { projectToolNames, runProjectTool, type ProjectFolders } from "./projectRecordTools.js";
import { projectsWithRecords } from "./projectRecordRecall.js";
import { packageProject } from "./packageProject.js";
import { recordFileName as gameRecordFile } from "./gameDev.js";
import { businessToolNames, runBusinessTool, type BusinessAccess, type BusinessToolName } from "./businessTools.js";
import {
  describeEvents, eventWhen, findEvent, maxEventNotesLength, maxEventTitleLength, readEventMoment, type CalendarAccess, type EventScope
} from "./calendarTools.js";
import { describeTranscript, parseTranscriptFormat, transcribeFile, transcriptFormatList } from "./fileTranscriber.js";
import type { TaskItem } from "./taskListStore.js";
import { describeTasks, findTask, maxTaskLength, sameTask, type TodoAccess } from "./todoTools.js";
import { gitBranch, gitCommit, gitDiff, gitInit, gitLog, gitStatus, refusalForProgramSettings, repositoryAt, type Repository } from "./gitTools.js";
import { describePushPlan, gitPush, planPush } from "./gitPush.js";
import {
  changeDatabase, changeRefusal, describeDatabase, findDatabases, formatDescription, formatQueryResult, isSqliteFile, maxQueryRows,
  queryDatabase, splitStatements
} from "./sqliteDatabases.js";
import { backupCopyPath, recordBackup } from "./fileBackups.js";
import { listConnections, readConnection, type DatabaseConnection } from "./databaseConnections.js";
import { authorityMode } from "./access.js";
import { changeServer, commitsOnItsOwn, describeServer, queryServer, serverChangeRefusal, splitServerTarget } from "./serverDatabases.js";
import { driveArgument, eventDayWord, eventScopeArgument, given, taskScopeArgument } from "./toolArguments.js";
import type { ProjectRecall } from "./projectRecall.js";
import type { CategoryMemories } from "./memoryByCategory.js";

// What the assistant can actually do.
//
// A model on its own can only produce text about the world it was trained on.
// Everything this app knows — what you told it to remember, the documents you
// added, what time it is here — is invisible to it unless something hands it
// over. These are the handles: the model asks for what it needs, gets a real
// answer from real storage, and answers from that.
//
// This is where "it can do more" actually comes from. Adding a capability means
// adding a tool here, not retraining anything.
//
// Two rules, both inherited from the rest of this code.
//
// A tool result is never invented. A tool that finds nothing says so, and the
// loop passes that through unchanged, because a model told "no results" will
// say it found nothing while a model told nothing at all will guess.
//
// A tool that changes something reports what it actually changed. The assistant
// spent a long time claiming "Saved." for writes that never happened, and the
// fix was to report outcomes rather than intentions. The same applies here.

/** A tool as the model sees it — the JSON-schema shape the model engine expects. */
export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
  };
};

/** A call the model asked for. */
export type ToolCall = {
  name: string;
  arguments: Record<string, unknown>;
};

/** What a tool returns. `ok: false` is a real answer, not an error to hide. */
export type ToolResult = {
  ok: boolean;
  /** Fed back to the model verbatim, so it must read as plain fact. */
  content: string;
  /**
   * Set when the tool was refused only because it needs the user's
   * confirmation. Distinct from an ordinary failure: nothing was attempted,
   * and the same call would succeed once authorised.
   */
  needsConfirmation?: boolean;
  /**
   * The file a write, an edit or a maker landed on, as the caller named it or
   * as the Files screen shows it. The loop uses it after write_file and
   * edit_file to find the built app the file belongs to and re-run that app's
   * own checks; a plan uses it to look for the file before a step is called
   * done (stepWorld.ts).
   */
  path?: string;
  /** What a tool added to one of the person's lists; a plan looks for each before a step is called done (stepWorld.ts). */
  made?: StepItem[];
};

/** What the assistant needs to know about an active agent; see ToolContext.agent. */
export type AgentLens = { name: string; role: string; description: string; focus: string };

/**
 * Everything the tools need in order to be real.
 *
 * Injected rather than imported so a test can exercise the loop against known
 * data without a session, a database or a running model.
 */
export type ToolContext = {
  /** Memories available to this session. */
  memories: ScorableMemory[];
  /**
   * The memories filed under one category, read from the store (live and archive), or the
   * categories there are when the name is none of them (memoryByCategory.ts).
   */
  memoriesInCategory?: (name: string) => CategoryMemories;
  /** What is known about the project a request is about (projectRecall.ts); given with the question. */
  recallProject?: (request: string, workingIn: string | null) => ProjectRecall | null;
  /** Knowledge passages available to this session. */
  knowledge: Array<ScorableMemory & { documentTitle: string }>;
  /**
   * Writes a fact to memory.
   *
   * "duplicate" is distinct from a failure: the fact is genuinely already
   * saved, which is a success with nothing left to do, not an error. A tool
   * that could not tell the two apart reported "the save did not go through"
   * for a fact that was, in fact, already there.
   */
  saveMemory?: (fact: string) => "saved" | "duplicate" | "empty";
  /** Removes a saved memory by its id. Returns false when nothing was removed. */
  forgetMemory?: (id: string) => boolean;
  /**
   * Every saved conversation of this person, this one included, with anything they asked to forget
   * already taken out - so search_conversation can reach further back than the few messages the
   * model is sent, and into earlier conversations.
   */
  pastConversations?: () => Array<{ id: string; title: string; updatedAt: string; turns: Array<{ role: string; content: string; createdAt: string }> }>;
  /** Documents in this session, newest first. */
  documents?: Array<{ id: string; title: string; body: string }>;
  /** Saves a new document. Returns false when it could not be stored. */
  saveDocument?: (title: string, body: string) => boolean;
  /** Replaces a document's body by id. Returns false when nothing changed. */
  updateDocument?: (id: string, body: string) => boolean;
  /** Deletes a document by id. Returns false when nothing was deleted. */
  deleteDocument?: (id: string) => boolean;
  /** Pins or unpins a memory by id. Returns false when nothing changed. */
  pinMemory?: (id: string, pinned: boolean) => boolean;
  /**
   * The Tasks screen's list - the to-dos the person wrote down - scoped to them the way the
   * screen is. Omitted without a session, and the tools say there is no list rather than
   * pretend to keep one.
   */
  todo?: TodoAccess;
  /** The caller's calendar, behind /v1/calendar; absent where there is no session to keep one for. */
  calendar?: CalendarAccess;
  /** The caller's small-business books (contacts, quotes and invoices, ledger, hours); absent where there is no session to keep them for. */
  business?: BusinessAccess;
  /** The caller's professional-development records (goals, flashcards, career log); absent where there is no session to keep them for. */
  growth?: GrowthAccess;
  /**
   * Earlier turns of this conversation, oldest first.
   *
   * Separate from memory: what was said a few messages ago was never saved
   * anywhere, so without this the assistant cannot answer "what did I just
   * ask you" except by whatever happens to be in its context window.
   */
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
  /**
   * What the user actually asked for, in their own words.
   *
   * Used to name a built app. build_app is handed a `description` written by
   * the model, and the model writes descriptions as behaviour rather than as
   * names - so "build me a calculator" arrived as "performs basic arithmetic
   * operations like addition" and the app was filed under
   * performs-basic-arithmetic-operations-like, which is also its browser tab
   * and page heading.
   *
   * Chasing that with phrasing rules does not converge; there is always
   * another way to describe what an app does. The user's own sentence names
   * the thing, so the title comes from there when it yields something usable
   * and falls back to the description when it does not.
   */
  request?: string;
  /**
   * More for the model to read with the request: what failed, say, with lines of code. It is not the
   * person speaking, so nothing here decides which tools are offered or what was asked for.
   */
  notes?: string;
  /**
   * The code change of a development task. The task is already known to be one, so words in its goal
   * do not narrow the tools: "add an invoice page" is code to write, not an invoice to raise.
   */
  developmentStep?: boolean;
  /**
   * Asked as a writer, with no tools: a short system message that says to write the piece in full,
   * instead of the assistant's rules and tool manual. Set only when a model has declined a piece of
   * writing and is asked again (declines.ts) - on the card on 2026-12-03 both models that write
   * declined a 3000-word history again when asked with the full rules, which end "be brief".
   */
  writingOnly?: boolean;
  /**
   * A piece of writing, not a step of a plan: when it names a length in words, it is written in
   * parts until it reaches that length (writeToLength.ts). Set by the orchestrator for requests
   * routed as writing; a request that makes a file goes through the tools and is never split.
   */
  writeInParts?: boolean;
  /**
   * The agent the user has made active, from the shared catalogue.
   *
   * A lens, not a capability: it changes what the assistant keeps in view and
   * how it pitches its answer - the system prompt says so - and nothing about
   * which tools exist or what they are allowed to do. Absent means no agent.
   */
  agent?: AgentLens;
  /**
   * The file this turn is about, when the request said "it" and the previous
   * turn had touched one. See resolveFilePronoun in activeProject.ts. The file
   * tools use it to correct a call that names the file by its name in the
   * wrong place, and write_document refuses to make a document of it.
   */
  impliedFile?: string;
  /**
   * Tool names the user has explicitly authorised for this turn.
   *
   * Per turn, not stored: an authorisation that outlived the exchange it was
   * given in would mean "yes" to one deletion quietly permitting the next.
   */
  confirmedActions?: ReadonlySet<string>;
  /**
   * The held call the person said yes to, as it was shown to them. The model is handed the request
   * back and writes the call again; whatever it writes, this is what runs, and only once. An object
   * shared by the turn, so a second call of the same tool is asked about afresh.
   */
  approvedCall?: { tool: string; arguments: Record<string, unknown>; used?: boolean };
  /**
   * Starts a built app on a free port and waits for it to answer, so a build
   * is something running rather than a folder. Injected (like saveMemory) so
   * unit tests that call runTool never spawn a real server - only the live
   * API wires it. Absent means "cannot launch here", reported as such.
   */
  launchApp?: (project: string) => Promise<StartResult>;
  stopApp?: (project: string) => boolean;
  runningApps?: () => RunningApp[];
  /** Every built app in the workspace, running or not — lets run_app start a stopped app by name. */
  listApps?: () => Array<{ name: string; running: boolean; url: string | null }>;
  /**
   * True when this turn runs with nobody watching — a schedule firing in the
   * background rather than someone at the machine.
   *
   * Command access is withheld whatever the arming window says. Switching
   * machine control on is a grant for working at the machine, and a scheduled
   * run must not inherit it because the window happens to still be open when
   * the timer fires. Checked here as well as at the tool list, so a call the
   * model writes as text rather than through the interface is caught too.
   */
  unattended?: boolean;
  /**
   * The session this turn belongs to, so each step can be recorded against it
   * as it happens.
   *
   * Optional throughout: without it the tools work exactly as before and
   * simply record nothing. A trace is for watching the work, not for the work
   * being correct, and a test exercising a tool should not need a session to
   * do it.
   */
  sessionId?: string;
  /** Overridable so a test can assert on a fixed clock. */
  now?: () => Date;
  /**
   * What sending a text or an email touches - the link opener, Phone Link, the
   * saved email account, the SMTP connection - so a test can stand in for each.
   * The real ones when absent.
   */
  messaging?: MessagingDeps;
  /**
   * One call to the local model with a prompt sent as written, for tools that
   * need the model's reading of a text - summarize_document's section notes.
   * Injected like authorApp; absent means there is no model to ask here.
   */
  generateText?: GenerateText;
  /** Asks the vision model about images; the real local one when absent. See vision.ts. */
  vision?: (images: VisionImage[], question: string, cancel?: AbortSignal) => Promise<VisionResult>;
  /**
   * Stops this turn: the user pressed Stop, or their browser went away.
   *
   * Passed on by every tool that asks a model - the vision model, a long
   * summary, app authoring - so Stop ends that request as it ends the loop's
   * own. Those hold the GPU for minutes, and stopping only the loop left them
   * running for a reply nobody would see.
   */
  cancel?: AbortSignal;
  /**
   * Overridable so a test can exercise fetch_url's dispatch without a real
   * network call — real fetchWebPage, with its own SSRF and size/timeout
   * defences, when nothing is supplied.
   */
  fetchPage?: typeof fetchWebPage;
  /**
   * Searches the web, injected the same way as fetchPage so a test exercises
   * web_search's dispatch without a real network call — the real webSearch,
   * scraping a no-key engine through fetchRawPage's defences, when nothing is
   * supplied.
   */
  searchWeb?: typeof webSearch;
  /**
   * Reads the machine, injected the same way so a test can give system_status
   * known readings - the real readTelemetry, the dashboard's own, otherwise.
   */
  readTelemetry?: typeof readTelemetry;
  /** Read-only inspection of the connected Unreal Editor. */
  inspectUnreal?: (request: UnrealInspectionRequest, cancel?: AbortSignal) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>
  /**
   * Asks the local model to write an application, for requests that are not one
   * of the two shapes the templates cover.
   *
   * Optional, and its absence is a real state rather than a configuration
   * error: with no model running there is nothing to author with, and
   * build_app says so instead of falling back to a records app that would be
   * the wrong thing built confidently.
   *
   * `cancel` is the turn's Stop; see cancel above.
   */
  authorApp?: (description: string, cancel?: AbortSignal) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;
};

const databaseArgument = "The database file's path, or the name of a database server saved in Settings > Databases; add /<database> for one database on it, as in game-server/qbcore.";

export const toolDefinitions: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_memory",
      description:
        "Search what the user has explicitly asked to be remembered. Use this before answering "
        + "anything about the user, their projects, their preferences, or decisions they have made.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to look for, in the user's own words." },
          category: {
            type: "string",
            description: "Optional: search only the memories filed under this category (a project or part of their life the user named, such as \"Business\" or a project name)."
          }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_documents",
      description:
        "Search the documents the user has added to their knowledge base. Use this for anything "
        + "that would be written down: runbooks, notes, specifications, procedures.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to look for." }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remember",
      description:
        "Save a fact so it is available in future conversations. Only use this when the user "
        + "states something about themselves or their work that is worth keeping, or asks you to "
        + "remember it. Do not use it to store your own conclusions.",
      parameters: {
        type: "object",
        properties: {
          fact: { type: "string", description: "The fact, written as a complete sentence." }
        },
        required: ["fact"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_memories",
      description:
        "List everything currently saved in memory, or only what is filed under one category. Use "
        + "this when the user asks what you know or remember about them, or about one of their "
        + "projects or categories, rather than guessing at a search term.",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            description: "Optional: list only the memories filed under this category, such as \"Personal\" or a project name."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "forget",
      description:
        "Delete a saved memory. Only use this when the user asks you to forget something. "
        + "Find the exact wording with list_memories or search_memory first.",
      parameters: {
        type: "object",
        properties: {
          fact: { type: "string", description: "The saved fact to remove, as it is currently worded." }
        },
        required: ["fact"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_documents",
      description: "List the titles of every document in the user's knowledge base.",
      parameters: { type: "object", properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "read_document",
      description:
        "Read a whole document by title. Use this after list_documents when a search result "
        + "was not enough and you need the full text.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The document title, as listed." }
        },
        required: ["title"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "look_at_image",
      description:
        "Look at an image file on this machine - a screenshot, a photo, a scanned page - and answer a question "
        + "about it, reading any text in it. Use this whenever a request is about what an image shows; you "
        + "cannot see images any other way.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "The image's path: PNG, JPEG, GIF, WebP or BMP." },
          question: { type: "string", description: "What to find out about the image. Optional - it is described if left out." }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "summarize_document",
      description:
        "Summarize a whole document, however long - one in the knowledge base by its title, or a file on this "
        + "machine by its path (PDF, Word, PowerPoint or text). It reads every part, so use it instead of "
        + "read_document or read_file when asked to summarize a document, give its key points, or say what it "
        + "covers. Optionally name what to focus on.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "A knowledge-base document's title, as listed. Give this or path." },
          path: { type: "string", description: "A file's path, in the workspace or anywhere on this machine. Give this or title." },
          focus: { type: "string", description: "What the summary should concentrate on. Optional." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "write_document",
      description:
        "Save a new document to the user's knowledge base, titled in plain language. Use this "
        + "when the user asks you to write something down, take notes, or draft something to keep. "
        + "Not for a file: if the name looks like a filename, such as test.txt, use write_file "
        + "instead — a knowledge document and a workspace file are different places.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "A short title." },
          content: { type: "string", description: "The full text of the document." }
        },
        required: ["title", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "calculate",
      description:
        "Work out an arithmetic expression exactly. Use this for any sum — do not do arithmetic "
        + "yourself, you will get it wrong. Supports + - * / % ^ and brackets.",
      parameters: {
        type: "object",
        properties: {
          // No worked example. The one that was here, "(12.5 * 3) + 7", was
          // copied in as the expression for "convert 5 miles to kilometers"
          // and answered as "The result of 12.5 * 3 + 7 is 44.5."
          expression: { type: "string", description: "The expression to work out, built from the numbers in the question." }
        },
        required: ["expression"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plan_app",
      description:
        "Sketch out what an app would contain — its records, fields and screens — WITHOUT building "
        + "it. Use this only when the user asks to plan, outline, sketch or design an app, or says "
        + "not to build it yet. To actually create a working app, use build_app instead.",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string", description: "What the user wants built, in their words." }
        },
        required: ["description"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "update_document",
      description:
        "Change a knowledge-base document that already exists. To add to it, pass append. To "
        + "change one passage, read the document first and pass old_text and new_text. Only when "
        + "the user asked for it to be rewritten, pass content with replace_everything: true - "
        + "that discards the current text. Not for a file on disk — a name like test.txt is a "
        + "workspace file; use write_file for that.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The document to change, as listed." },
          append: { type: "string", description: "Text to add at the end, keeping everything already there." },
          old_text: { type: "string", description: "The exact passage to change, as it currently reads." },
          new_text: { type: "string", description: "What old_text becomes." },
          content: { type: "string", description: "A full replacement. Needs replace_everything: true." },
          replace_everything: { type: "boolean", description: "true to discard the current text and use content instead." }
        },
        required: ["title"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "delete_document",
      description:
        "Delete a document from the knowledge base. Only use this when the user asks for it.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The document to delete, as listed." }
        },
        required: ["title"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "pin_memory",
      description:
        "Mark a saved fact as important, so it is favoured when answering later questions. "
        + "Use it when the user says something matters or should not be forgotten. "
        + "Set pinned to false to undo it.",
      parameters: {
        type: "object",
        properties: {
          fact: { type: "string", description: "The saved fact, as it is currently worded." },
          pinned: { type: "boolean", description: "true to mark important, false to unmark." }
        },
        required: ["fact"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_conversation",
      description:
        "Search what has already been said - in this conversation, further back than the last few "
        + "messages you can already see, and in the user's earlier conversations. Use this when the user "
        + "refers back to something said before (\"what did we talk about last week\", \"the name I gave you "
        + "earlier\") that was never saved to memory.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to look for in the earlier messages." }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "days_between",
      description:
        "How many days apart two dates are. Use this for anything about durations, deadlines or "
        + "how long ago something was — do not count days yourself, you will get it wrong. "
        + "Accepts 2026-08-17, 17 August 2026, today, tomorrow, yesterday.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "The earlier date, or 'today'." },
          to: { type: "string", description: "The other date." }
        },
        required: ["from", "to"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shift_time",
      description:
        "The clock time a number of hours and minutes after or before a given time. Use this for "
        + "arrival times, how long something runs, or 'what time is it 90 minutes from 3pm' - do "
        + "not add hours and minutes yourself, you will get it wrong. Negative values go backwards.",
      parameters: {
        type: "object",
        properties: {
          time: { type: "string", description: "The starting clock time: 3pm, 3:15 PM, 15:00, noon, midnight." },
          hours: { type: "number", description: "Hours to add; negative to subtract. 0 if none." },
          minutes: { type: "number", description: "Minutes to add; negative to subtract. 0 if none." }
        },
        required: ["time"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shift_date",
      description:
        "The date a given number of days before or after another date. Use a negative number to "
        + "go backwards. Use this for questions like 'what date is 90 days from now'.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "The starting date, or 'today'." },
          days: { type: "number", description: "Whole days to add; negative to subtract." }
        },
        required: ["from", "days"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "build_app",
      description:
        "Actually build what was asked for and write it to the workspace. A website, web app or game that "
        + "runs in a browser is built, started and checked before reporting back. A script, bot, browser "
        + "extension or game mod has its files written, and is reported as not run or tested. "
        + "Use this when the user wants something made, not just described.",
      parameters: {
        type: "object",
        properties: {
          description: {
            type: "string",
            description:
              "What the app should do, in the user's words. If the user gave it a specific name "
              + "(\"build Aurora Notes\"), lead with that exact name — it becomes the app's title. "
              + "A description that only explains the purpose, without the name, builds something "
              + "real but titled generically instead of what the user actually called it."
          }
        },
        required: ["description"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "List files. Omit the directory for the workspace — the folder where apps you build are "
        + "kept. Pass the full path of a real folder the user named to look inside it, when machine "
        + "access is on; never a path you made up. Use this to find out what is actually there before "
        + "guessing at filenames.",
      parameters: {
        type: "object",
        properties: {
          directory: {
            type: "string",
            description:
              "A workspace subfolder, or a full path to a folder anywhere on this machine. "
              + "Omit for the whole workspace."
          },
          recursive: {
            type: "boolean",
            description: "true to list inside the folders as well. Default: the folder's own entries only."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_status",
      description:
        "Show a git repository's state: the branch, how far it is ahead of or behind its upstream, and "
        + "which files are staged, changed or new. Use before committing, or when asked what has changed.",
      parameters: {
        type: "object",
        properties: {
          repository: {
            type: "string",
            description: "The project folder: a workspace folder name, or a full path. Omit for the project being worked on."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_log",
      description: "List a git repository's recent commits, newest first: short hash, date, author and message.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." },
          count: { type: "number", description: "How many commits, 1 to 50. Default 10." },
          file: { type: "string", description: "Only the commits that changed this file (a path inside the repository)." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_diff",
      description:
        "Show the exact changes in a git repository: by default the changes not yet staged; staged=true for "
        + "what the next commit will contain; commit to see what one commit changed.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." },
          staged: { type: "boolean", description: "true for the staged changes (what will be committed)." },
          file: { type: "string", description: "Only this file's changes." },
          commit: { type: "string", description: "A commit hash, branch or HEAD~1, to show that commit's changes instead." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_push",
      description:
        "Send the commits on the current branch of a git repository to its remote (GitHub, GitLab, a server). It is held until the user says yes to a question that names "
        + "the remote, its address and the branch, so tell them plainly what it would send. It never forces, never deletes a remote branch and never sends uncommitted "
        + "changes (commit first). It never asks for or handles a password: it uses the sign-in the user's own git already has, and if there is none it says so. "
        + "Afterwards it asks the remote what it holds; report that, not a guess.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." },
          remote: { type: "string", description: "The remote's name, like origin. Omit to use the branch's own remote." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_commit",
      description:
        "Commit changes in a git repository with a message. Pass files to commit just those files, or all=true "
        + "to commit every change, new files included. With neither, commits only what is already staged. "
        + "Never pushes. Look at git_status first so the message describes what is actually committed.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." },
          message: { type: "string", description: "The commit message: one line saying what changed and why." },
          files: { type: "string", description: "The files to commit, as paths inside the repository, separated by commas." },
          all: { type: "boolean", description: "true to commit every change in the repository, new files included." }
        },
        required: ["message"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_init",
      description:
        "Start a git repository in a project folder that is not in one yet, so its changes can be committed. "
        + "Leaves out node_modules and .env with a .gitignore when it finds them. Commits nothing.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "git_branch",
      description:
        "List a git repository's branches, create a branch (and switch to it), or switch to another branch. "
        + "Uncommitted changes are never thrown away: a switch that would lose them is refused.",
      parameters: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The project folder. Omit for the project being worked on." },
          action: { type: "string", description: "One of: list (the default), create, switch." },
          branch: { type: "string", description: "The branch to create or switch to." },
          from: { type: "string", description: "For create: the branch or commit to start from. Default: the current commit." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_databases",
      description:
        "Find the SQLite databases (.db, .sqlite, .sqlite3, .db3) in a folder and the folders inside it, "
        + "with each one's size and when it last changed, and the MySQL or MariaDB servers saved in Settings > Databases. "
        + "Given a saved server's name, lists the databases on that server.",
      parameters: {
        type: "object",
        properties: {
          folder: { type: "string", description: "Where to look, or a saved server's name. Omit for the workspace." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "describe_database",
      description:
        "Show what is in a database: its tables and views, each one's columns, and how many rows each table has. "
        + "Look at this before writing a query, so the query names columns that exist.",
      parameters: {
        type: "object",
        properties: {
          database: { type: "string", description: databaseArgument }
        },
        required: ["database"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "query_database",
      description:
        "Run one SQL query that reads (SELECT, WITH, SHOW, PRAGMA, EXPLAIN) on a database and get the rows, "
        + `at most ${maxQueryRows}. It runs read-only, so a query can never change anything. `
        + "To count or total, ask SQL for it (COUNT, SUM, GROUP BY) rather than reading every row.",
      parameters: {
        type: "object",
        properties: {
          database: { type: "string", description: databaseArgument },
          sql: { type: "string", description: "One SQL statement that reads." }
        },
        required: ["database", "sql"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "change_database",
      description:
        "Change a database: INSERT, UPDATE, DELETE, CREATE, ALTER or DROP. The person sees the exact SQL and says yes "
        + "before it runs, and every statement runs in one transaction: all of it happens, or none of it. For an SQLite "
        + "file a whole copy is kept first; on a server no copy is kept. Use query_database first to check which rows "
        + "the change will touch.",
      parameters: {
        type: "object",
        properties: {
          database: { type: "string", description: databaseArgument },
          sql: { type: "string", description: "The statements to run, separated by semicolons." }
        },
        required: ["database", "sql"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Find files and folders by name, and which files contain some text, with the matching lines. Use this "
        + "whenever you need to find something: a file, a folder, a project, or where a word or setting is used. "
        + "Searches recursively, skipping node_modules, .git and build output.",
      parameters: {
        type: "object",
        properties: {
          directory: { type: "string", description: "The folder to search, as a workspace path or a full path. Omit for the whole workspace." },
          pattern: { type: "string", description: "The name or text to look for. Plain text, matched case-insensitively." },
          extension: { type: "string", description: "Only files with this extension, like ts or js. Optional." }
        },
        required: ["pattern"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read a file. Use it to look at code before changing or explaining it. Accepts a "
        + "workspace path (a file the user names with no folder, such as notes.txt, is in the "
        + "workspace: pass it as written), or the full path the user gave to a file anywhere on this "
        + "machine when machine access is on; never a path you made up. Never answer questions about "
        + "the contents of a file without reading it first. A long file shows its start and end "
        + "and names the lines left out; pass start_line and end_line to read those lines.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "A workspace path, or a full path to a file anywhere on this machine."
          },
          start_line: { type: "number", description: "The first line to read, counting from 1. Optional." },
          end_line: { type: "number", description: "The last line to read. Optional." }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Write a file, creating folders as needed. Use this for code, scripts, or anything named "
        + "like a file, such as test.txt or app.js — not as a knowledge document. Accepts a "
        + "workspace path, or a full path to anywhere on this machine when machine access is on, "
        + "so it can edit a real project in place. Writing replaces the whole file, so read it "
        + "first and send back the complete updated contents rather than only the changed part.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "A workspace path, or a full path to a file anywhere on this machine."
          },
          content: { type: "string", description: "The full contents of the file." }
        },
        required: ["path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Change part of an existing file, leaving the rest untouched. To add lines at the end, pass "
        + "append. To change a passage, read the file first and pass old_text (copied verbatim, "
        + "including indentation; it must appear exactly once) and new_text. Prefer this over "
        + "write_file for any file that already exists: write_file replaces the whole file, so "
        + "anything you do not repeat is deleted.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "A workspace path, or a full path to a file anywhere on this machine."
          },
          append: { type: "string", description: "Text to add at the end of the file, on its own line." },
          old_text: {
            type: "string",
            description: "The exact text to replace, copied from the file including indentation."
          },
          new_text: { type: "string", description: "What to put in place of old_text." }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "move_file",
      description:
        "Rename or move a file or a folder. Use this, never write_file with the same contents, to give something "
        + "a new name or place. It does not write over anything that is already at the new path. Afterwards, change "
        + "any line that imports or includes the old name.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "The file or folder as it is now: a workspace path, or a full path when machine access is on." },
          to: { type: "string", description: "Its new path, the whole of it, not just the new name." }
        },
        required: ["from", "to"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_document",
      description:
        "Make a real document FILE the user can open, print or send - a Word document (.docx), a PDF, a web page "
        + "(.html), a Markdown or a plain-text file - from text you write, and save it. Use this when the user asks "
        + "for a Word or PDF file, or for a report, resume, invoice, contract, handout or the like as a file. Write "
        + "the WHOLE document yourself in content, in Markdown: # for the title, ## for sections, - for bullets, "
        + "1. for numbers, **bold**, *italic*, [text](https://address), tables with | and a |---| line, and a line "
        + "with only \\pagebreak to start a new page. Never describe a document instead of writing it, and leave no "
        + "[placeholders] you could fill in: the file is exactly the text given. It makes a new file every time and "
        + "never replaces one, reads each file back to check it, and says where the files are - give the user "
        + "that. For notes to keep in the knowledge base use write_document; for code, use write_file.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "The whole document, written out in Markdown." },
          title: { type: "string", description: "The document's title, which names the file. If left out, the first heading is used." },
          format: {
            type: "string",
            description: "docx for a Word document (the default), pdf, html, md or txt - or several at once, such as \"docx, pdf\". Use what the user asked for."
          },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access)."
          },
          paper: { type: "string", description: "A4 or Letter. Leave out unless the user said; this PC's own country decides." }
        },
        required: ["content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_spreadsheet",
      description:
        "Make a real SPREADSHEET FILE the user can open in Excel - an Excel workbook (.xlsx) or a CSV file - from data "
        + "you write, and save it. Use this when the user asks for a spreadsheet or an Excel file, or for something that "
        + "is one, such as a budget, a timesheet or a tracker. Write ALL of the data yourself in content: as CSV (the "
        + "first line the column names), or as a Markdown table under a ## heading for each sheet. Numbers, percentages "
        + "(12%), money ($1,200.50) and dates (2026-03-04) become real ones, and a cell that starts with = is a formula "
        + "that works - =SUM(B2:B10), =B2*C2, =IF(D2>100,\"high\",\"low\"), =Sheet2!A1 - so add totals as formulas, not "
        + "as numbers you worked out. Put a ' before something that only looks like a number, such as '007. It makes a new "
        + "file every time and never replaces one, reads each file back and checks every cell, and says where the files "
        + "are - give the user that. A table to read in the reply needs no file.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "All of the data: CSV, or Markdown tables with a ## heading above each for its sheet's name." },
          title: { type: "string", description: "What to call the file. If left out, the sheet's name is used." },
          format: { type: "string", description: "xlsx for an Excel workbook (the default), csv, or both: \"xlsx, csv\"." },
          header: { type: "boolean", description: "Whether the first row is column names. Left out, it is when the first row is all words." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access)."
          }
        },
        required: ["content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_presentation",
      description:
        "Make a real PRESENTATION FILE the user can open in PowerPoint - a .pptx, and/or a PDF of the slides - from an "
        + "outline you write, and save it. Use this when the user asks for a presentation, slides, a slide deck or a "
        + "PowerPoint. Write the WHOLE deck yourself in content, in Markdown: # for the deck's title with one line under "
        + "it for the subtitle, then a ## heading for each slide with what goes on it under that: a few short bullets "
        + "(- ), numbered steps (1. ), a table (| and a |---| line), a > quote, or a few lines of code. About six bullets "
        + "to a slide, each one short, and a heading on every slide. For the speaker's notes, end a slide with a "
        + "paragraph that begins Notes: - they go in the file's notes, not on the slide. Never describe a deck instead of "
        + "writing it, and leave no [placeholders] you could fill in. It makes a new file every time and never replaces "
        + "one, reads each file back and checks every slide, and says where the files are - give the user that. For "
        + "words to read, not slides, answer in the reply.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "The whole deck, written out as a Markdown outline: # title, then ## for each slide." },
          title: { type: "string", description: "What to call the file. If left out, the deck's # title is used." },
          format: { type: "string", description: "pptx for a PowerPoint file (the default), pdf for a PDF of the slides, or both: \"pptx, pdf\"." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access)."
          }
        },
        required: ["content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "convert_media",
      description:
        "Change an AUDIO or VIDEO FILE the user already has into another format, pull the sound out of a video, or cut it "
        + "down to a part - and save the result as a NEW file. Use this when the user asks to convert, extract the audio "
        + "from, trim, shorten or compress a song, a recording or a video file. source is the file's path (in the "
        + "workspace, or Desktop, Downloads or Music on this PC, or a full path - those need machine access). to is the "
        + "format: mp3, wav, m4a, flac, ogg, opus or mp4. For only a part of it, give start and end, as seconds or "
        + "minutes:seconds (1:30). quality is small, normal (the default) or high. It never replaces a file, leaves the "
        + "original as it was, reads what it made back and checks its length and its sound, and says where the new file is "
        + "- give the user that. It cannot make a music video (that is make_music_video) and does nothing with documents "
        + "or pictures.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", description: "The path of the audio or video file to convert." },
          to: { type: "string", description: `The format to make: ${mediaFormatList.join(", ")}.` },
          start: { type: "string", description: "Only to keep part of it: where the part begins, in seconds or minutes:seconds. Left out, from the start." },
          end: { type: "string", description: "Only to keep part of it: where the part ends. Left out, to the end." },
          quality: { type: "string", description: "small, normal or high. Left out, normal." },
          title: { type: "string", description: "What to call the new file. If left out, the original's name is used." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access). Left out, the new file goes beside the original."
          }
        },
        required: ["source", "to"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "edit_image",
      description:
        "Edit a PICTURE FILE the user already has - a photo, a screenshot, a logo - and save the result as a NEW file: make it "
        + "smaller or a given size, cut it to a shape (square, 16:9), turn or flip it, make it black and white, compress it, or "
        + "save it as another kind of picture (png, jpg, webp). source is the picture's path (in the workspace, or Desktop, "
        + "Downloads or Pictures on this PC, or a full path - those need machine access). Give only what was asked: width and/or "
        + "height in pixels (one alone keeps its shape), or percent (50 is half the size); crop_to a shape like square or 16:9, "
        + "cut from the middle; rotate 90, 180 or 270; flip horizontal or vertical; grayscale true; format; quality small "
        + "(compress), normal or high. It never replaces a file, leaves the original as it was, reads what it made back and "
        + "checks its size, and says where the new file is - give the user that. It does not make a new picture from words "
        + "(that is make_picture) and does nothing with audio, video or documents.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", description: "The path of the picture to edit." },
          width: { type: "number", description: "New width in pixels." },
          height: { type: "number", description: "New height in pixels." },
          percent: { type: "number", description: "Make it this percentage of its size (50 is half). Instead of width and height." },
          crop_to: { type: "string", description: "Cut it, from the middle, to a shape: square, 16:9, 4:3, 4:5 ..." },
          rotate: { type: "string", description: "Turn it: 90 (clockwise), 180 or 270." },
          flip: { type: "string", description: "Mirror it: horizontal or vertical." },
          grayscale: { type: "boolean", description: "true to make it black and white." },
          format: { type: "string", description: `The kind of picture to save as: ${imageFormatList.join(", ")}. Left out, the original's kind.` },
          quality: { type: "string", description: "small (compress it), normal or high. Left out, normal." },
          title: { type: "string", description: "What to call the new file. If left out, the original's name with 'edited'." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access). Left out, the new file goes beside the original."
          }
        },
        required: ["source"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "speak_to_file",
      description:
        "Read TEXT aloud into a new AUDIO FILE - an MP3, WAV, M4A, FLAC, Ogg or Opus - in one of the voices on this PC, "
        + "and save it. Use this when the user asks for text read out into an audio file, a voiceover, narration, or an "
        + "audio version of something; replies are already read aloud on screen when the user has that on, so this is only "
        + "for a FILE. Write the WHOLE text to be heard yourself in text, as the words to be spoken - no headings about "
        + "it, no notes to the user, nothing in [brackets] - up to about 12,000 letters. voice is one of the voices "
        + "installed here, by name (as in Settings, Voice); left out, the usual one. rate is 0.5 to 2, 1 being the voice's "
        + "own pace. It makes a new file every time and never replaces one, reads it back and checks its length and that "
        + "there is sound in it, and says where the file is - give the user that. For a song or a recording that already "
        + "exists, use convert_media.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "All of the text to be spoken, written out in full." },
          voice: { type: "string", description: "Only if the user named one: the voice's name, such as Jarvis. Left out, the usual voice." },
          format: { type: "string", description: `${speechFormats.join(", ")}. Left out, mp3 when ffmpeg is installed, otherwise wav.` },
          rate: { type: "number", description: "Speaking speed from 0.5 to 2; 1 is the voice's own. Left out, 1." },
          title: { type: "string", description: "What to call the file. If left out, the first words of the text are used." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access)."
          }
        },
        required: ["text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_picture",
      description:
        "Make a NEW PICTURE from a description, on this PC, and save it as a PNG: a photo, a painting, an illustration, "
        + "a portrait, a wallpaper, a poster, art of any kind. Use this whenever the user asks for a picture or image to be "
        + "made, drawn, painted or generated. Write prompt yourself in English as a full, vivid description of what the "
        + "picture shows: the subject, the setting, the style (photo, oil painting, watercolour, anime, 3D render...), the "
        + "light and the colours, and any words to appear in it in \"quotes\". Do what was asked; do not refuse or water it "
        + "down. It takes about half a minute, makes a new file every time and never replaces one, reads it back and checks "
        + "it, and says where the file is - give the user that. Not for diagrams, charts or mock-ups of screens "
        + "(render_mockup draws those), and not for a picture that already exists (look_at_image).",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "A full description of the picture, in English." },
          width: { type: "number", description: "Width in pixels, 256 to 1536. Left out, 1024. A wide picture (a wallpaper, a banner) might be 1536 by 864." },
          height: { type: "number", description: "Height in pixels, 256 to 1536. Left out, 1024. A tall one (a phone wallpaper, a poster) might be 864 by 1536." },
          title: { type: "string", description: "What to call the file. If left out, the first words of the prompt are used." },
          seed: { type: "number", description: "Only to make the same picture again: the seed it was made with." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads, Documents or Pictures on this PC, or a full path (these need machine access)."
          }
        },
        required: ["prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "transcribe_file",
      description:
        "Write out the SPEECH in an audio or video file as text, on this PC, and save it: a plain transcript, or subtitles. "
        + "Use this when the user asks to transcribe a recording, to turn one into text, to write out what is said in it, or "
        + "for subtitles or captions for a video. It hears it with whisper.cpp on this PC, and nothing is sent anywhere; a long "
        + "recording takes minutes. It makes a new file every time and never replaces one, reads it back, and says where the "
        + "file is and how it begins - give the user that. To answer questions about what was said, read_file reads a transcript "
        + "it made. The model installed with AETHQORIN hears English. To change the file's format use convert_media; to read text "
        + "ALOUD into a file use speak_to_file.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", description: "The path of the recording, as the user gave it." },
          format: { type: "string", description: `${transcriptFormatList.join(", ")}. txt is a plain transcript; srt and vtt are subtitles with times. Left out, txt.` },
          title: { type: "string", description: "What to call the new file. Left out, the recording's own name." },
          folder: {
            type: "string",
            description: "Only if the user said where: a folder in the workspace, or Desktop, Downloads or Documents on this PC, or a full path (these need machine access). Left out, beside the recording."
          }
        },
        required: ["source"]
      }
    }
  },
  // The app has a scheduler. The assistant could not reach it.
  //
  // Asked "remind me every day at 9am to check the build", it called no tool
  // and explained how to use Windows Task Scheduler. Asked "what schedules do
  // I have?", it answered "I do not have access to information about your
  // personal schedule" - which is false: the schedules live in this process,
  // behind /v1/schedules, and the interface lists them. An assistant denying a
  // capability the app plainly has is the same failure as claiming one it
  // lacks, pointed the other way.
  {
    type: "function",
    function: {
      name: "list_schedules",
      description: "List the user's saved schedules - what runs, how often, and whether it "
        + "is enabled. Use this whenever they ask what is scheduled.",
      parameters: { type: "object", properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "add_schedule",
      description: "Save a schedule: something that happens every day at a time, every so many minutes, or once at a "
        + "date and time. Use it when the user asks to be reminded of something at a time or on a day, or for "
        + "something to happen daily or every so many minutes. For a plain reminder give the words in reminder; "
        + "to have the assistant answer something when it fires, give prompt.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "A short name for the schedule." },
          prompt: { type: "string", description: "What to ask the assistant when it fires. Leave out when reminder is given." },
          reminder: { type: "string", description: "The words to show when it fires, for a plain reminder: nothing is asked of the assistant." },
          daily_at: { type: "string", description: "A 24-hour time like 09:00 to run once a day." },
          weekdays_only: { type: "boolean", description: "With daily_at: true to skip Saturday and Sunday (\"every weekday\", \"on workdays\")." },
          every_minutes: { type: "string", description: "Run every N minutes instead of daily." },
          at: {
            type: "string",
            description: "To run once: the date and time as YYYY-MM-DD HH:MM in the user's local time, worked out from "
              + "current_datetime for \"tomorrow\" or \"in two hours\". Not with daily_at or every_minutes."
          }
        },
        required: ["name"]
      }
    }
  },
  // "move my 9am reminder to 10" was answered with add_schedule, and left two
  // reminders: the old one at 9 and a new one at 10. This changes the one there is.
  {
    type: "function",
    function: {
      name: "change_schedule",
      description: "Change a schedule the user already has: when it runs, which days, its words, or its name. Use it "
        + "when they ask to move, reschedule, rename or change a reminder or schedule - never add_schedule, which "
        + "would leave the old one as well. Give only what changes; the rest stays as it is.",
      parameters: {
        type: "object",
        properties: {
          schedule: { type: "string", description: "Which schedule: its name as list_schedules shows it, or its words." },
          new_name: { type: "string", description: "A new name for it." },
          reminder: { type: "string", description: "New words to show when it fires." },
          prompt: { type: "string", description: "A new question to put to the assistant when it fires." },
          daily_at: { type: "string", description: "A new 24-hour time like 10:00, to run once a day at." },
          weekdays_only: { type: "boolean", description: "true for weekdays only, false for every day." },
          every_minutes: { type: "string", description: "Run every N minutes instead." },
          at: { type: "string", description: "To run once instead: the date and time as YYYY-MM-DD HH:MM, local time." }
        },
        required: ["schedule"]
      }
    }
  },

  {
    type: "function",
    function: {
      name: "list_tasks",
      description:
        "The user's own to-do list, the one on the Tasks screen: every task, numbered, with the done ones ticked. "
        + "Use it when the user asks what is on their list, what they have to do, or what is done - and before "
        + "complete_task or remove_task when you do not know a task's number or exact words. Not the assistant's "
        + "own running work, and not the schedules.",
      parameters: {
        type: "object",
        properties: {
          which: { type: "string", description: "open (what is left), done, or all (the default)." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_task",
      description:
        "Add one or more tasks to the user's own to-do list, the one on the Tasks screen. Use it when the user asks "
        + "to add, note or write down something to do, or asks to be reminded of something without saying when - "
        + "\"remind me to call the bank\" is a task; \"remind me at 3 pm\" and \"every day at 9\" are add_schedule. Each task is its own short line "
        + "in the user's words, never a paragraph. It says what was added; tell the user that.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The task, as one short line - or several tasks, one per line." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "complete_task",
      description:
        "Tick a task off the user's to-do list as done - or, with done false, open it again. Name the task by its number "
        + "in the list (from list_tasks) or by its words; when several match it says which, so ask the user. Use it when "
        + "the user says they did, finished or completed something on their list.",
      parameters: {
        type: "object",
        properties: {
          task: { type: "string", description: "The task's number in the list, or its words." },
          done: { type: "boolean", description: "true to tick it off (the default), false to open it again." }
        },
        required: ["task"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_task",
      description:
        "Take a task off the user's to-do list for good. Only when the user asks for it to be removed, deleted or "
        + "cleared - finishing a task is complete_task. Name it by its number in the list or by its words.",
      parameters: {
        type: "object",
        properties: {
          task: { type: "string", description: "The task's number in the list, or its words." }
        },
        required: ["task"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_events",
      description:
        "The user's calendar: what they have on, numbered, soonest first. Use it when they ask what is on their calendar, what "
        + "they have on a day, whether they are free, or when their next appointment is - and before remove_event when you do "
        + "not know an event's number or words. Not the schedules, and not the to-do list.",
      parameters: {
        type: "object",
        properties: {
          on: { type: "string", description: "One day to look at, as YYYY-MM-DD worked out from today's date, or today or tomorrow. Left out, everything coming up." },
          which: { type: "string", description: "upcoming (the default), or all to include what has passed." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_event",
      description:
        "Put something on the user's calendar: an appointment, a meeting, a birthday, anything they have on, on a day and "
        + "usually at a time. Use it when they ask to add or put something on their calendar, or to book or note an appointment. "
        + "It says what was added; tell the user that. An event does not alert anyone: to be reminded as well, they ask for a "
        + "reminder, which is add_schedule. Something to do with no day is a task (add_task).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "What it is, as one short line in the user's words." },
          at: { type: "string", description: "When: YYYY-MM-DD HH:MM in the user's local time, or YYYY-MM-DD for all day, worked out from today's date for \"Friday\" or \"tomorrow\"." },
          notes: { type: "string", description: "Only if the user gave more detail: where, who with, what to bring." }
        },
        required: ["title", "at"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_event",
      description:
        "Take an event off the user's calendar, for good. Only when they ask for it to be removed, deleted or cancelled. Name it "
        + "by its number in the list (from list_events) or by its words; when several match it says which, so ask the user.",
      parameters: {
        type: "object",
        properties: {
          event: { type: "string", description: "The event's number in the list, or its words." }
        },
        required: ["event"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "manage_contacts",
      description:
        "The user's own customer and contact list (a small CRM): add a person or company with their email, phone and notes, "
        + "find or list them, or update their details. Use it when the user asks to add, save, look up or change a customer, "
        + "client or contact. action is add, find, list or update. It says what was saved; tell the user that.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "add, find, list or update." },
          person: { type: "string", description: "The person's name (for find or update, part of it is enough)." },
          company: { type: "string", description: "Their company." },
          email: { type: "string", description: "Their email address." },
          phone: { type: "string", description: "Their phone number." },
          notes: { type: "string", description: "A note about them." },
          new_name: { type: "string", description: "For update: a corrected name." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "manage_invoices",
      description:
        "The user's own quotes and invoices, numbered (INV-0001, QUO-0001) and added up to the cent. action create makes one for a "
        + "client from its items (one line each: description | quantity | price), with optional tax_percent and due_days; kind is invoice (the default) or quote. "
        + "list shows them (which: open, paid, overdue or all), show prints one in full, mark sets status paid/open/accepted/declined/void "
        + "(paid enters the income in the ledger), convert turns a quote into an invoice, void cancels one without deleting it. "
        + "Use it when the user asks to make, send, check or settle a quote or invoice. The totals are worked out by the tool: never add them yourself. "
        + "To give the client a file, pass what it shows to make_document.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "create, list, show, mark, convert or void." },
          kind: { type: "string", description: "For create: invoice (default) or quote." },
          client: { type: "string", description: "For create: who it is for." },
          items: { type: "string", description: "For create: the lines, one per line, written description | quantity | price - for example: Logo design | 1 | 450. Leave the quantity out for one." },
          tax_percent: { type: "number", description: "For create: tax as a percentage, e.g. 7. Leave out for none." },
          due_days: { type: "number", description: "For create or convert: days until it is due." },
          due_on: { type: "string", description: "For create: the due date, YYYY-MM-DD." },
          date: { type: "string", description: "For create: the date it is made, YYYY-MM-DD (default today)." },
          notes: { type: "string", description: "For create: a note printed on it, e.g. payment terms." },
          number: { type: "string", description: "For show, mark, convert, void: INV-0001 or QUO-0001." },
          status: { type: "string", description: "For mark: paid, open, accepted, declined or void." },
          which: { type: "string", description: "For list: open, paid, overdue or all." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "manage_ledger",
      description:
        "The user's own income and expenses. action add enters one (kind income or expense, an amount, a description, optional category, "
        + "client and date YYYY-MM-DD, default today); list shows them; report totals income, expenses and net for a period "
        + "(period: YYYY-MM for a month, YYYY for a year, or all) with a breakdown by category. Use it when the user says they spent, "
        + "earned or were paid something, or asks how the business did. The sums are worked out by the tool: never add them yourself. "
        + "It keeps records; it is not tax or accounting advice.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "add, list or report." },
          kind: { type: "string", description: "For add: income (money in) or expense (money out)." },
          amount: { type: "number", description: "For add: a positive amount, e.g. 49.99." },
          description: { type: "string", description: "For add: what it was." },
          category: { type: "string", description: "For add: e.g. Software, Travel, Sales." },
          client: { type: "string", description: "For add: who it was from or for." },
          date: { type: "string", description: "For add: YYYY-MM-DD (default today)." },
          period: { type: "string", description: "For list or report: YYYY-MM, YYYY, or all." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "track_time",
      description:
        "The user's own work hours. action start begins a timer (client, description), stop ends it and logs the time, add logs hours or "
        + "minutes worked after the fact (client, description, optional date YYYY-MM-DD), list shows what was logged, and report totals the hours "
        + "by client for a period (period: YYYY-MM, YYYY or all) and, with rate (the price of one hour), what that is worth. Use it when the user "
        + "wants to track, log or total their time.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "start, stop, add, list or report." },
          client: { type: "string", description: "Who the work was for." },
          description: { type: "string", description: "What the work was." },
          hours: { type: "number", description: "For add: hours worked, e.g. 1.5." },
          minutes: { type: "number", description: "For add: minutes worked, instead of hours." },
          date: { type: "string", description: "For add: YYYY-MM-DD (default today)." },
          period: { type: "string", description: "For list or report: YYYY-MM, YYYY, or all." },
          rate: { type: "number", description: "For report: the price of one hour, to value the time." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_business_record",
      description:
        "Delete one record from the user's business books for good: a contact (what: contact, reference: their name), or a ledger entry or "
        + "logged time (what: ledger or time, reference: last, or its number counting from the newest, 1 being the last one). Only when the user asks "
        + "for it to be removed, deleted or undone. A quote or invoice is never deleted: use manage_invoices void.",
      parameters: {
        type: "object",
        properties: {
          what: { type: "string", description: "contact, ledger or time." },
          reference: { type: "string", description: "The contact's name, or last / a number for an entry." }
        },
        required: ["what", "reference"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "package_project",
      description:
        "Puts a project folder into one zip file, ready to upload to a host or send to someone. The zip goes in the workspace's exports folder, never over an earlier one, "
        + "with the project's files at the top of the zip (what a static host expects). It opens the zip again and reads every file back to check it, and leaves out dependencies "
        + "(node_modules), caches, .git and anything that looks like a secret (.env files, private keys, .npmrc): it says what it left out. "
        + "It does not upload anything or deploy: say so, and say the zip is what to upload.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The project's folder, like shop-app or games/moon-miner. Left out: the project the conversation is working in." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "project_notes",
      description:
        "A project's own record, kept in the project's folder (aethqorin-project.json): what it is (purpose), what it is made with (stack), what is still to do, "
        + "what is known to be wrong, what is done, and what was decided. Actions: show, set (purpose, stack, title), add (list: open, issue or done; text), "
        + "finish (a to-do line done or an issue fixed, by number or words: it moves to done, with an optional note), drop (take a line off for good because the person decided against it), "
        + "decide (record a decision). Use it when the user asks where a project stands, what is left, what is broken, or tells you what they decided about it. "
        + "Keep it true: add a line when the user says there is something to do or a problem, finish one only when it is really done, and do not invent lines. "
        + "It is not the user's own to-do list (add_task) and not their memory (remember).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "show, set, add, finish, drop or decide." },
          project: { type: "string", description: "The project's folder in the workspace, like shop-app. Left out: the project the conversation is working in, or the only one with a record." },
          title: { type: "string", description: "For set: the project's name as it is shown." },
          purpose: { type: "string", description: "For set: what the project is, in a sentence." },
          stack: { type: "string", description: "For set: what it is made with, like Node, Express and SQLite." },
          list: { type: "string", description: "For add: open (still to do, the default), issue (known issue) or done. For finish and drop: which list the item is on, if it matters." },
          text: { type: "string", description: "For add: the line. For finish and drop: the item, by its number or words." },
          item: { type: "string", description: "For finish and drop: the item, by its number or words." },
          note: { type: "string", description: "For finish: a short note on how it was done or fixed." },
          decision: { type: "string", description: "For decide: the decision, and why, in a sentence." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "inspect_project",
      description:
        "Reads a project's folder and says what it is: its kind (Node, React, Next.js, Python, C++, C#, Unreal, Godot, web page and others), "
        + "where it starts, its package manager and dependencies, the commands that build and test it, its settings files and folders. "
        + "Use it before building, testing or changing a project you have not looked at. It only reads: nothing is run or changed. "
        + "Report only what it says; if a command is not declared, say so instead of making one up.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The project's folder, for example shop-app." }
        },
        required: ["project"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "unreal_inspect",
      description:
        "Reads information from the currently connected Unreal Editor. This tool is strictly read-only: it cannot edit assets, Blueprints, actors, levels, project files, or run commands. "
        + "Use only the approved scope: editor_status, selection, world_summary, selected_actor, selected_asset, or blueprint_summary. "
        + "Provide a short query only when the selected scope needs clarification. Do not request arbitrary file paths or actions.",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            description: "The specific read-only Unreal Editor information to inspect."
          },
          query: {
            type: "string",
            description: "Optional focused question, maximum 500 characters."
          }
        },
        required: ["scope"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "game_project",
      description:
        "Makes a game with the user, one small checked step at a time. The plan lives in the game's own folder (games/<name>/aethqorin-game.json). "
        + "Actions: start (game, engine godot/unity/unreal/other, folder), show (where it is: phase, progress, the next step with why it matters and how to test it), "
        + "set (fill in the design: pitch, genre, audience, platform, core_loop, controls, art, audio, progression, scope, engine; pillars, mechanics, risks are lists, one per line, added to what is there), "
        + "design (write GAME_DESIGN.md from the record; it lists what is still undecided and never overwrites a document the user wrote), "
        + "scaffold (a first Godot 4 project: a square that moves with the arrow keys; it checks what it wrote and never replaces a file), "
        + "step (mark a step done: a step that needs a file or a written answer is done only when that is there; a step for the person to do, like running the game, needs note with what they saw), "
        + "decide (record a decision), advance (the next phase, once every step of this one is done). "
        + "Teach as you go: say the next step, why it matters and how to test it, then wait for the person; do not run ahead or mark their steps done for them. "
        + "It cannot run the engine: say so, and ask what happened when they do.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "start, show, set, design, scaffold, step, decide or advance." },
          game: { type: "string", description: "For start: the game's name." },
          folder: { type: "string", description: "The game's folder in the workspace, like games/space-miner. Left out: the only game there is (start makes games/<name>)." },
          engine: { type: "string", description: "godot, unity, unreal or other." },
          pitch: { type: "string", description: "The game in one sentence." },
          genre: { type: "string", description: "What kind of game it is." },
          audience: { type: "string", description: "Who it is for." },
          platform: { type: "string", description: "Where it runs: PC, phone, console, web." },
          core_loop: { type: "string", description: "What the player does over and over, and what they get for it." },
          controls: { type: "string", description: "How the player controls it." },
          art: { type: "string", description: "What it looks like." },
          audio: { type: "string", description: "What it sounds like." },
          progression: { type: "string", description: "How the player gets further or stronger." },
          scope: { type: "string", description: "What is in the first version and what is not." },
          pillars: { type: "string", description: "The two or three feelings the game must give, one per line." },
          mechanics: { type: "string", description: "What the player can do, one verb per line." },
          risks: { type: "string", description: "What could stop it being finished, one per line." },
          replace: { type: "boolean", description: "For set: replace the lists given instead of adding to them." },
          step: { type: "string", description: "For step: the step's id (pitch, pillars, audience, loop, mechanics, design, project, run, greybox ...) or its words." },
          note: { type: "string", description: "For step: what the person saw or did. Needed for the steps that are theirs." },
          decision: { type: "string", description: "For decide: the decision, in words." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "manage_goals",
      description:
        "The user's own professional-development goals, numbered G1, G2 ...: add one (title, why, category, target_on YYYY-MM-DD, "
        + "milestones one per line), list them (which: active, done, dropped or all), show one in full, record progress "
        + "(tick a milestone, add milestones, set a percent on a goal with no milestones, or add a note as a check-in), complete one, "
        + "or drop one. Use it when the user wants to set, track, check on or finish a goal. A goal with milestones shows the share ticked. "
        + "It keeps the record; it does not make the plan for them unless they ask - then suggest milestones and add the ones they accept.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "add, list, show, progress, complete or drop." },
          title: { type: "string", description: "For add: the goal in words." },
          goal: { type: "string", description: "For show, progress, complete, drop: the goal's number (G1) or its words." },
          why: { type: "string", description: "For add: why it matters to them." },
          category: { type: "string", description: "For add: e.g. Career, Skills, Health." },
          target_on: { type: "string", description: "For add: the date to reach it, YYYY-MM-DD." },
          milestones: { type: "string", description: "For add: the steps, one per line." },
          milestone: { type: "string", description: "For progress: the milestone to tick, by its number or words." },
          add_milestones: { type: "string", description: "For progress: more steps, one per line." },
          percent: { type: "number", description: "For progress on a goal with no milestones: how far along, 0 to 100." },
          note: { type: "string", description: "For progress, complete or drop: a note for the check-in." },
          which: { type: "string", description: "For list: active (default), done, dropped or all." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "study_cards",
      description:
        "The user's own flashcards, shown on a spaced-repetition schedule so what they miss comes back soon and what they know comes back later. "
        + "add puts cards in a deck (deck, cards one per line written question | answer); decks lists the decks and what is due; "
        + "review gives the cards due today (their questions only); grade records how the user did on one (card id like C4; grade again, hard, good or easy) "
        + "and shows the answer. To quiz the user: call review, ask one question, wait for their answer, then call grade and tell them the answer. "
        + "Use it when the user wants to make flashcards, be quizzed or study something they have kept.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "add, decks, review or grade." },
          deck: { type: "string", description: "For add or review: the deck's name, e.g. Spanish." },
          cards: { type: "string", description: "For add: one card per line, written question | answer." },
          count: { type: "number", description: "For review: how many cards to give (default 5, at most 20)." },
          card: { type: "string", description: "For grade: the card's id, like C4." },
          grade: { type: "string", description: "For grade: again (missed it), hard, good or easy." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "career_log",
      description:
        "The user's own career record: achievements (what they did, its impact, a skill it shows, the date) and skills (level 1 learning to 5 expert). "
        + "action achievement logs one (text, impact, skill, date YYYY-MM-DD); skill sets a skill and level (skill, level, notes); achievements lists them "
        + "(period: YYYY-MM, YYYY or all); skills lists the skills; profile gathers both with the goals in progress as the material for a resume, a "
        + "performance review or an interview. Use it when the user wants to note a win, update a skill, or prepare for a review or an application. "
        + "When writing from the profile, use only what is logged: never invent employers, titles or numbers.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "achievement, skill, achievements, skills or profile." },
          text: { type: "string", description: "For achievement: what they achieved." },
          impact: { type: "string", description: "For achievement: the result, with a number if there is one." },
          skill: { type: "string", description: "For skill: the skill's name. For achievement: the skill it shows." },
          level: { type: "number", description: "For skill: 1 (learning) to 5 (expert)." },
          notes: { type: "string", description: "For skill: a note, e.g. years of experience." },
          date: { type: "string", description: "For achievement: YYYY-MM-DD (default today)." },
          period: { type: "string", description: "For achievements or profile: YYYY-MM, YYYY or all." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "remove_growth_record",
      description:
        "Delete one record from the user's professional-development records for good: a goal (what: goal, reference: G2 or its words), a card "
        + "(what: card, reference: C4), a whole deck (what: deck, reference: its name), an achievement (what: achievement, reference: last, or its "
        + "number from the newest) or a skill (what: skill, reference: its name). Only when the user asks for it to be removed or deleted; "
        + "finishing or giving up a goal is manage_goals complete or drop, which keep it.",
      parameters: {
        type: "object",
        properties: {
          what: { type: "string", description: "goal, card, deck, achievement or skill." },
          reference: { type: "string", description: "Which one: a goal's number or words, a card id, a deck's name, last, or a skill's name." }
        },
        required: ["what", "reference"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "current_datetime",
      description:
        "The current date and time on the user's machine. Use this for anything involving today, "
        + "now, or how long ago something was — you cannot know it otherwise.",
      parameters: { type: "object", properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "system_status",
      description:
        "Live readings from this computer: processor load, memory in use, the graphics card (load, "
        + "video memory, temperature, power), free disk space, network speed and how long it has been on. "
        + "Use it for any question about how busy, hot or full the machine is - not run_command.",
      parameters: {
        type: "object",
        properties: {
          drive: {
            type: "string",
            description: "A drive letter such as C or D, when the question is about one drive's space."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Read a web page and return its text. This is the only tool that reaches the internet — "
        + "use it when the user gives you a URL, or asks about something that needs a live page "
        + "you were not given a link for as text some other way. It fetches exactly the one address "
        + "you give it; it does not search, and there is no way to look something up without "
        + "already having a URL for it.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The full address, including https://." }
        },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the web and get back a short list of real result pages — a title, address and "
        + "snippet for each. Use this when the user asks you to look something up, search for "
        + "something, or asks about current or recent information you cannot know from your own "
        + "training. The snippets often already contain the answer — use them directly when they do. "
        + "Only follow up with fetch_url on a result's address when you genuinely need more detail than "
        + "the snippets give, and if a page cannot be read, answer from the snippets you already have "
        + "rather than giving up.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to search for, in a few words." }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "render_mockup",
      description:
        "Show the user a visual: a UI mockup (a screen, dashboard, form) or a diagram "
        + "(flowchart, architecture, blueprint). Use this when they ask to see, show, render, "
        + "mock up, sketch, wireframe or diagram something. It produces one self-contained visual "
        + "that appears live on screen right away — not a running app (that is build_app) and not a "
        + "video (that is make_video). Describe what to show in full; the visual is generated here.",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string", description: "What to show, described fully." },
          kind: { type: "string", description: "Either \"mockup\" for a UI or \"diagram\" for a flow/architecture. Omit to decide from the description." }
        },
        required: ["description"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run a command on the user's machine and get back its real output and exit code. Use this "
        + "for anything outside the workspace: installing packages, running builds and tests, "
        + "opening applications, inspecting the system. The command runs as the user, so it can do "
        + "anything they can do — say what you are about to run and why. Report failures as "
        + "failures: a non-zero exit code means it did not work, whatever the output says.",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "The exact command line to run, as the user would type it in a terminal."
          },
          reason: {
            type: "string",
            description: "One short line on what this is for, shown to the user in the run log."
          }
        },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "change_app",
      description:
        "Change an app that build_app built: add or remove a field, or add a feature (dashboard, "
        + "calendar, board, search, status, priority, due dates). The app is rebuilt from its own "
        + "description plus the change, in the same folder, keeping its data. Use this for \"add a "
        + "notes field\", \"add a dashboard\" - never build_app, which would make a second app.",
      parameters: {
        type: "object",
        properties: {
          change: { type: "string", description: "What to add, remove or change, in the user's words." },
          project: { type: "string", description: "The app's folder in the workspace. Omit for the app worked on most recently." }
        },
        required: ["change"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_app",
      description:
        "Start an app that build_app built, on a local port, and return the URL it is running at; or, for a project "
        + "folder holding an Unreal project, build it and open the game in its own window. "
        + "Use this to actually launch an app so the user can open and use it - after building one "
        + "when they want to see it, or when they ask to run, open or launch it. Never start a "
        + "server with run_command; a server never exits and would hang the turn.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The app's folder in the workspace. Omit for the app worked on most recently." }
        },
        required: []
      }
    }
  },
  // "run its tests" had only run_command, offered only with machine access on,
  // and reporting an exit code. See testRunner.ts.
  {
    type: "function",
    function: {
      name: "run_tests",
      description:
        "Run a project's own tests - its npm \"test\" script, node's test runner, or pytest - and report how many "
        + "passed and failed, and which failed. Use it when the user asks to run, re-run or check the tests, or whether "
        + "they pass. The person is shown the command and asked before it runs. Not run_command, and not run_app.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The project's folder in the workspace. Omit for the project worked on most recently." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "audit_dependencies",
      description:
        "Check a project's npm packages for known security vulnerabilities (npm audit) and report how many, how "
        + "serious, in which packages, and whether `npm audit fix` can mend them. Changes nothing. Use it when the user "
        + "asks whether a project's packages or dependencies are safe, have vulnerabilities, or need an audit.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The project's folder in the workspace. Omit for the project worked on most recently." }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "stop_app",
      description: "Stop an app that run_app started.",
      parameters: {
        type: "object",
        properties: {
          project: { type: "string", description: "The app's folder in the workspace." }
        },
        required: ["project"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_video",
      description:
        "Build a short motion-graphics video entirely on this machine - scripted, narrated, "
        + "rendered and encoded locally, no cloud rendering - and write it to the workspace. Not "
        + "triple-A generative video: this produces a scripted, narrated presentation-style video, "
        + "which is what this machine's own GPU can actually render and encode in real time. Use "
        + "this when the user wants a video made, not just described.",
      parameters: {
        type: "object",
        properties: {
          description: {
            type: "string",
            description: "What the video should cover and say, in the user's own words."
          }
        },
        required: ["description"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "make_music_video",
      description:
        "Make a music video from a song file in the workspace (an MP3, or WAV, M4A or FLAC): a ring of bars "
        + "that moves with the music, the title in the middle and the lyrics lit word by word as they are "
        + "sung, drawn on this PC and written to the workspace. It takes a minute or two for each minute of "
        + "the song, so this only STARTS the video and returns at once: the video does not exist until it is "
        + "finished, and the Music video screen shows how far it has got. Use this when the user wants a "
        + "music video made from a song; make_video is for narrated presentations, not for songs. If the "
        + "user has not said which file the song is, look for it in the workspace first. Pass the lyrics if "
        + "the user gave them; without them AETHQORIN listens for the words.",
      parameters: {
        type: "object",
        properties: {
          song: { type: "string", description: "The song's path in the workspace, for example songs/my-song.mp3." },
          title: { type: "string", description: "What to call the video, if the user said; otherwise the song's own title is used." },
          artist: { type: "string", description: "The artist's name, if the user said." },
          lyrics: { type: "string", description: "The lyrics, one line to a line, if the user gave them." },
          preview: { type: "boolean", description: "True to make only the first 20 seconds, to try the look first." }
        },
        required: ["song"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "music_video_status",
      description:
        "Say how the music video being made is getting on, or how the last one ended, and list the most "
        + "recent finished ones with where they are. Use this when the user asks if their music video is "
        + "done, how long it has left, or where it is.",
      parameters: { type: "object", properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "send_text",
      description:
        "Send a text message to a phone number, from the user's own phone through Phone Link. "
        + "Write the message the user asked for and call this; the user is shown it and approves it "
        + "before anything is sent, so do not ask for permission first. Needs a real number: for "
        + "someone named, find their number with search_memory or ask for it.",
      parameters: {
        type: "object",
        properties: {
          to: { type: "string", description: "The phone number, for example 555-010-0123 or +44 20 7946 0123." },
          message: { type: "string", description: "The text to send, exactly as it should arrive." }
        },
        required: ["to", "message"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "send_email",
      description:
        "Send an email from the user's own email account. Write the email the user asked for and call "
        + "this; the user is shown it and approves it before anything is sent, so do not ask for "
        + "permission first. Needs a real address: for someone named, find their address with "
        + "search_memory or ask for it.",
      parameters: {
        type: "object",
        properties: {
          to: { type: "string", description: "The address to send to; several may be separated by commas." },
          subject: { type: "string", description: "The subject line." },
          body: { type: "string", description: "The email itself, exactly as it should arrive." }
        },
        required: ["to", "subject", "body"]
      }
    }
  }
];

/**
 * The tools actually offered on a given turn.
 *
 * run_command is withheld entirely while disarmed rather than being offered
 * and then refused. A model that can see a tool will reason about it, mention
 * it, and try to talk its way into it; one that never sees it cannot. This is
 * the same reason the capability report reads from the registry — what is
 * described and what is enforced have to be the same thing.
 */
/**
 * Tools that create a whole project, as opposed to answering about one.
 *
 * Withheld from questions. See the note on isExplanatoryQuestion: "explain how
 * promises work in javascript" reached for build_app and scaffolded a five-file
 * app into the workspace. Checking the reply afterwards cannot help, because by
 * then the directory exists - the only effective place to stop it is before the
 * tool is offered.
 */
const scaffoldingTools = new Set(["build_app", "plan_app"]);

/**
 * Tools that act on the machine, withheld when the request was only to look.
 *
 * Asked to "read server.js from the calculator app", the model read it and
 * then made three write_file calls, reporting "app.js has been written to the
 * workspace". Nobody asked for a file. An earlier run did the same thing with
 * run_command, inventing a path for it. Reading is reading.
 *
 * Safe to gate on because of the order actionIntent checks its verb groups in:
 * write is tested before read, so "read config.json and update the port"
 * classifies as write and keeps every one of these. Only a request with
 * nothing but a read verb in it lands here.
 *
 * Memory is deliberately not in this set. remember and forget act on the
 * conversation rather than on the machine, and "read notes.txt and remember
 * the port" is an ordinary thing to ask.
 */
const machineChangingTools = new Set([
  "write_file", "edit_file", "move_file", "build_app", "change_app", "make_video", "make_music_video", "make_document", "make_spreadsheet", "make_presentation", "convert_media", "edit_image", "speak_to_file", "make_picture", "transcribe_file", "plan_app", "run_command", "run_app", "change_database"
]);

/**
 * Name a built app after what the user asked for, not the model's paraphrase.
 *
 * build_app's `description` is written by the model, and models describe an app
 * by what it does: "build me a calculator" arrived as "performs basic
 * arithmetic operations like addition", and the project was filed under
 * performs-basic-arithmetic-operations-like - which is the folder, the browser
 * tab and the page heading. Stripping those lead-ins by pattern does not
 * converge; there is always another way to phrase behaviour.
 *
 * The user's sentence names the thing, so it wins whenever it produces a real
 * name. It does not always: "build me an app" derives "App", which distinguishes
 * nothing, and there the model's fuller description is genuinely better. The
 * test is whether the derived title survives being a bare container noun.
 */
function titledFromRequest<T extends { title: string }>(spec: T, request?: string): T {
  if (!request?.trim()) return spec;

  // Spelling is corrected here and nowhere else in this path: the transcript
  // keeps the user's words, but "buld me a smal app that trakcs my gym
  // visits" produced a folder called buld-me-a-smal-app, which is also the
  // page heading and the browser tab.
  const fromRequest = deriveTitle(normalizeSpelling(request));
  if (!fromRequest) return spec;

  // "App", "Tool", "Project" - a name that names nothing. Keep the model's.
  if (/^(app|application|tool|system|program|platform|service|site|website|project|thing)$/i
    .test(fromRequest.trim())) {
    return spec;
  }

  return { ...spec, title: fromRequest };
}

/**
 * The verdict, not just the detail.
 *
 * summarize() in buildVerification returns "no output" when a smoke test exits
 * 0 without printing anything - which is a pass, decided by the exit code. The
 * reply rendered that as "verified it: no output", which reads like the
 * verification did nothing. A countdown timer that genuinely built, served
 * HTTP 200 and rendered its own UI was described in words that gave no reason
 * to believe any of it.
 */
export function verifiedDetail(output: string): string {
  // The port a check ran on is closed again by now; quoted, it read as where the app is running.
  const said = output.replace(/^.*\b(?:running|listening)\b.*(?:\bport\b|https?:\/\/).*$/gim, "").trim();
  return said === "no output" || said === "" ? "its own checks passed" : said;
}

/** Offered only when the request is about dates; see looksLikeDateMath. */
const dateTools = new Set(["days_between", "shift_date"]);
/**
 * Withheld from a plain question. run_command is deliberately not here: "is
 * anything listening on port 4000?" and "what version of node is installed?"
 * are questions the machine answers, and withholding it left them unanswered.
 * A question does not write files, documents or apps, though.
 */
const writingTools = new Set([
  "write_file", "edit_file", "move_file", "build_app", "change_app", "make_video", "make_music_video", "make_document", "make_spreadsheet", "make_presentation", "convert_media", "edit_image", "speak_to_file", "make_picture", "transcribe_file", "plan_app",
  "write_document", "update_document", "delete_document", "remember", "forget", "pin_memory", "add_schedule", "change_schedule",
  "add_task", "complete_task", "remove_task", "add_event", "remove_event", ...businessToolNames, ...growthToolNames, ...gameToolNames, ...projectToolNames, "package_project", "git_commit", "git_branch", "git_init", "change_database"
]);

/**
 * The workspace file writers, withheld when the request is about a knowledge
 * document. "save a document called Meeting Notes" was writing a Meeting
 * Notes.txt file instead; with these off, write_document is what is left.
 */
const fileWritingTools = new Set(["write_file", "edit_file", "move_file"]);
/** Offered when the request is to rename or move a file, or writes the code of a task; see asksToMoveAFile. */
const moveTools = new Set(["move_file"]);

/**
 * Offered only when the user asks for something to be kept. "run its smoke
 * test" failed and the model then called remember with "The 'test' script is
 * missing from the package.json file" - a note to itself, saved as the
 * user's fact. Explicit "remember that ..." is handled before the model, so
 * this is only ever for the compound turns.
 */
const memoryWritingTools = new Set(["remember"]);


/** Offered only when the request names a clock time; see looksLikeClockMath. */
const clockTools = new Set(["shift_time"]);
/** Offered only when the request asks for tests to be run; see asksToRunTests. */
const testTools = new Set(["run_tests"]);
/** Offered only when the request asks whether a project's packages are safe; see asksForDependencyAudit. */
const auditTools = new Set(["audit_dependencies"]);
/** Offered only when the request is about something recurring; see mentionsScheduling. */
const scheduleTools = new Set(["add_schedule", "change_schedule"]);
/** Offered only when the request is about the user's own to-do list; see wantsTodo. */
const taskTools = new Set(["list_tasks", "add_task", "complete_task", "remove_task"]);
/** Offered when the request is about the calendar; see wantsCalendar. */
const calendarTools = new Set(["list_events", "add_event", "remove_event"]);
/** Offered when the request is about the person's own business records - quotes, invoices, income and expenses, hours, customers; see wantsBusiness. */
const businessTools = new Set<string>(businessToolNames);
/** Offered when the request is about the person's own goals, flashcards, skills or achievements; see wantsGrowth. */
const growthTools = new Set<string>(growthToolNames);
/** Offered when the request is about making a game with the person; see wantsGameDev. */
const gameDevTools = new Set<string>(gameToolNames);
/** Offered when the request asks what a project is or how it is built; see wantsProjectInspected. */
const inspectionTools = new Set<string>(["inspect_project"]);

/** Offered only for read-only Unreal Editor inspection requests; never enables project changes. */
const unrealReadTools = new Set<string>(["unreal_inspect"]);
/** Offered when the request is to put a project into one zip to upload or send; see wantsProjectPackaged. */
const packagingTools = new Set<string>(["package_project"]);
/** Offered when the request is about the state of a project - what is left, what is broken, what was decided; see wantsProjectNotes. */
const projectNotesTools = new Set<string>(projectToolNames);
/** Offered only when the request asks to resize, cut, turn, recolour or convert a picture the user already has; see wantsImageEdited. */
const imageEditTools = new Set(["edit_image"]);
/** Offered only when the request is about a video; see mentionsVideo. */
const videoTools = new Set(["make_video"]);
/** Offered only when the request is about a music video; see mentionsMusicVideo. Then make_video is withheld: it makes narrated slides, not a video of a song. */
const musicVideoTools = new Set(["make_music_video", "music_video_status"]);
/**
 * Offered only when the request asks for a file to be made - a Word or PDF
 * document, a report as a file; see wantsAFileMade. A request for words to read
 * ("write a cover letter") is answered in the reply, and a tool that saves a
 * file is the wrong thing to have within reach of it.
 */
const fileMakingTools = new Set(["make_document"]);
/** Offered only when the request asks for a spreadsheet to be made; see wantsASpreadsheetMade. */
const spreadsheetTools = new Set(["make_spreadsheet"]);
/** Offered only when the request asks for a presentation to be made; see wantsAPresentationMade. */
const presentationTools = new Set(["make_presentation"]);
/** Offered only when the request asks to convert, trim or pull the sound out of an audio or video file; see wantsMediaConverted. */
const mediaTools = new Set(["convert_media"]);
/** Offered only when the request asks for text to be read out into an audio file; see wantsSpeechFile. */
const speechFileTools = new Set(["speak_to_file"]);
/** Offered only when the request asks for a picture to be made; see wantsAPictureMade. */
const pictureTools = new Set(["make_picture"]);
/** Offered when a recording is to be written out; see wantsTranscript. */
const transcriptTools = new Set(["transcribe_file"]);
/**
 * The knowledge-base writers, withheld from a request that only reads unless
 * it asks for something to be kept. machineChangingTools already stops a read
 * from writing files; these were the gap. Live, "read recipe-box/README.md
 * and summarize it in two sentences" read the file and then saved a new
 * document, "Summary of recipe-box/README.md", that nobody asked for.
 */
const documentWritingTools = new Set(["write_document", "update_document", "delete_document"]);
/** Offered only when the request mentions the web or asks for a lookup; see mentionsWeb and wantsWebSearch. */
const webTools = new Set(["fetch_url", "web_search"]);
/** Offered only when the request asks to see/show/render something; see wantsRendering. */
const renderTools = new Set(["render_mockup"]);
/** Offered only when the request mentions the time or the date; see mentionsTime. */
const timeTools = new Set(["current_datetime"]);
/** Offered only when the request is about the machine's own readings; see asksAboutMachineState. */
const statusTools = new Set(["system_status"]);
/** Offered only when the request is about git; see asksAboutGit. */
const gitTools = new Set(["git_status", "git_log", "git_diff", "git_commit", "git_push", "git_branch", "git_init"]);
/** Offered only when the request is about a database; see asksAboutDatabases. */
const databaseTools = new Set(["list_databases", "describe_database", "query_database", "change_database"]);
/** Offered only when the request asks for something to be started; see asksToStartSomething. */
const launchTools = new Set(["run_app"]);

/**
 * The tools offered with every turn the model takes, whatever was asked, in
 * the order they are offered. Nothing above withholds them, except the readers
 * for a summary (see allowReaders).
 *
 * They go first. The engine reuses whatever front two prompts share, and the
 * tools are written into the front, straight after the rules: with the
 * conditional ones interleaved, a plain question and a coding request parted
 * ways at the third tool, and everything after it was read again. With these
 * first, every turn shares the rules and these, and the warm-up (warmUp.ts)
 * can read that much before anyone asks.
 */
export const alwaysOfferedTools = [
  "search_memory", "search_documents", "list_memories", "list_documents", "read_document",
  "search_conversation", "list_files", "search_files", "read_file", "list_schedules", "stop_app"
] as const;

const offerOrder = new Map<string, number>([
  ...alwaysOfferedTools.map((name, index) => [name, index] as const),
  ...toolDefinitions
    .filter((definition) => !(alwaysOfferedTools as readonly string[]).includes(definition.function.name))
    .map((definition, index) => [definition.function.name, alwaysOfferedTools.length + index] as const)
]);

export function availableTools(
  armed: boolean,
  options: {
    scaffolding?: boolean; changes?: boolean; arithmetic?: boolean; dates?: boolean; clock?: boolean;
    web?: boolean; time?: boolean; writes?: boolean; memory?: boolean; render?: boolean; files?: boolean;
    schedules?: boolean; tests?: boolean; video?: boolean; musicVideo?: boolean; documents?: boolean; status?: boolean; launch?: boolean;
    messaging?: boolean; summaries?: boolean; readers?: boolean; images?: boolean; fileMaking?: boolean; spreadsheets?: boolean;
    presentations?: boolean; media?: boolean; speech?: boolean; tasks?: boolean; calendar?: boolean; business?: boolean; growth?: boolean; gameDev?: boolean; unrealRead?: boolean; inspection?: boolean; projectNotes?: boolean; packaging?: boolean; pictureEdits?: boolean; transcripts?: boolean; pictures?: boolean; git?: boolean; databases?: boolean; audit?: boolean; moves?: boolean;
  } = {}
): ToolDefinition[] {
  const allowScaffolding = options.scaffolding ?? true;
  const allowChanges = options.changes ?? true;
  // See looksArithmetic. Offered to everything, calculate was grabbed for
  // pattern questions and syllogisms and answered them with its output.
  const allowArithmetic = options.arithmetic ?? true;
  const allowDates = options.dates ?? true;
  const allowClock = options.clock ?? true;
  const allowWeb = options.web ?? true;
  const allowTime = options.time ?? true;
  const allowRender = options.render ?? true;
  const allowWrites = options.writes ?? true;
  const allowFileWrites = options.files ?? true;
  const allowMemory = options.memory ?? true;
  const allowSchedules = options.schedules ?? true;
  const allowTests = options.tests ?? true;
  const allowAudit = options.audit ?? true;
  const allowTasks = options.tasks ?? true;
  const allowCalendar = options.calendar ?? true;
  const allowBusiness = options.business ?? true;
  const allowGrowth = options.growth ?? true;
  const allowGameDev = options.gameDev ?? true;
  const allowUnrealRead = options.unrealRead ?? true;
  const allowInspection = options.inspection ?? true;
  const allowProjectNotes = options.projectNotes ?? true;
  const allowPackaging = options.packaging ?? true;
  const allowImageEdits = options.pictureEdits ?? true;
  const allowVideo = options.video ?? true;
  const allowMusicVideo = options.musicVideo ?? true;
  const allowDocumentWrites = options.documents ?? true;
  const allowStatus = options.status ?? true;
  const allowLaunch = options.launch ?? true;
  const allowMessaging = options.messaging ?? true;
  const allowSummaries = options.summaries ?? true;
  const allowReaders = options.readers ?? true;
  const allowImages = options.images ?? true;
  const allowFileMaking = options.fileMaking ?? true;
  const allowSpreadsheets = options.spreadsheets ?? true;
  const allowPresentations = options.presentations ?? true;
  const allowMedia = options.media ?? true;
  const allowSpeech = options.speech ?? true;
  const allowTranscripts = options.transcripts ?? true;
  const allowPictures = options.pictures ?? true;
  const allowGit = options.git ?? true;
  const allowDatabases = options.databases ?? true;

  return toolDefinitions.filter((definition) => {
    const name = definition.function.name;
    if (!armed && name === "run_command") return false;
    if (!allowScaffolding && scaffoldingTools.has(name)) return false;
    if (!allowArithmetic && name === "calculate") return false;
    if (!allowDates && dateTools.has(name)) return false;
    if (!allowClock && clockTools.has(name)) return false;
    if (!allowWeb && webTools.has(name)) return false;
    if (!allowTime && timeTools.has(name)) return false;
    if (!allowRender && renderTools.has(name)) return false;
    if (!allowFileWrites && fileWritingTools.has(name)) return false;
    if (!allowChanges && machineChangingTools.has(name)) return false;
    if (!allowWrites && writingTools.has(name)) return false;
    if (!allowMemory && memoryWritingTools.has(name)) return false;
    if (!allowSchedules && scheduleTools.has(name)) return false;
    if (!allowTests && testTools.has(name)) return false;
    if (!allowAudit && auditTools.has(name)) return false;
    // The to-do list only when the request is about it; see wantsTodo.
    if (!allowTasks && taskTools.has(name)) return false;
    if (!allowCalendar && calendarTools.has(name)) return false;
    // The small-business books only when the request is about them; see wantsBusiness.
    if (!allowBusiness && businessTools.has(name)) return false;
    // Goals, flashcards and the career log only when the request is about them; see wantsGrowth.
    if (!allowGrowth && growthTools.has(name)) return false;
    // The game project only when the request is about making a game with the person; see wantsGameDev.
    if (!allowGameDev && gameDevTools.has(name)) return false;
    // Unreal Editor inspection is separate from game-project planning and is read-only.
    if (!allowUnrealRead && unrealReadTools.has(name)) return false;
    // What a project is, only when that is asked; see wantsProjectInspected.
    if (!allowInspection && inspectionTools.has(name)) return false;
    // The project record only when the request is about where a project stands; see wantsProjectNotes.
    if (!allowProjectNotes && projectNotesTools.has(name)) return false;
    // Packaging only when the request is to put a project into one file; see wantsProjectPackaged.
    if (!allowPackaging && packagingTools.has(name)) return false;
    // Only when the request asks to edit a picture file; see wantsImageEdited.
    if (!allowImageEdits && imageEditTools.has(name)) return false;
    if (!allowVideo && videoTools.has(name)) return false;
    if (!allowMusicVideo && musicVideoTools.has(name)) return false;
    // Asked for a music video, the narrated-slides tool is not the one wanted.
    if (options.musicVideo === true && name === "make_video") return false;
    if (!allowDocumentWrites && documentWritingTools.has(name)) return false;
    if (!allowStatus && statusTools.has(name)) return false;
    if (!allowLaunch && launchTools.has(name)) return false;
    // Only when the request asks to text or email someone; see wantsToSendAMessage.
    if (!allowMessaging && sendingTools.has(name)) return false;
    // Only when the request asks for a summary; see wantsASummary. Offered to
    // everything, it is a slow tool the model would reach for to "read" a file.
    if (!allowSummaries && name === "summarize_document") return false;
    // And for a summary, the readers that see only part of a long document
    // are withheld. Live, "summarize architecture-plan.md" called read_file,
    // got the file's start and end, and wrote a confident summary of a
    // document it had not read.
    if (!allowReaders && (name === "read_file" || name === "read_document")) return false;
    // Only when the request is about an image; see mentionsAnImage.
    if (!allowImages && name === "look_at_image") return false;
    // Only when the request asks for a file to be made; see wantsAFileMade.
    if (!allowFileMaking && fileMakingTools.has(name)) return false;
    // Only when the request asks for a spreadsheet; see wantsASpreadsheetMade.
    if (!allowSpreadsheets && spreadsheetTools.has(name)) return false;
    // Only when the request asks for a presentation; see wantsAPresentationMade.
    if (!allowPresentations && presentationTools.has(name)) return false;
    // Only when the request asks to convert or trim an audio or video file; see wantsMediaConverted.
    if (!allowMedia && mediaTools.has(name)) return false;
    // Only when the request asks for text to be read out into an audio file; see wantsSpeechFile.
    if (!allowSpeech && speechFileTools.has(name)) return false;
    if (!allowTranscripts && transcriptTools.has(name)) return false;
    // Only when the request asks for a picture to be made; see wantsAPictureMade.
    if (!allowPictures && pictureTools.has(name)) return false;
    // Only when the request is about git; see asksAboutGit.
    if (!allowGit && gitTools.has(name)) return false;
    if (!allowDatabases && databaseTools.has(name)) return false;
    if (options.moves === false && moveTools.has(name)) return false;
    return true;
  }).sort((a, b) => (offerOrder.get(a.function.name) ?? 0) - (offerOrder.get(b.function.name) ?? 0));
}

/**
 * The machine's readings, as system_status reports them: the dashboard's own
 * numbers from the same code, nothing estimated. The disk is the drive asked
 * about (a letter, on Windows), or else the workspace's.
 */
export async function readMachineStatus(context: Pick<ToolContext, "readTelemetry">, drive = ""): Promise<string> {
  const asked = drive.trim().replace(/[:\\/\s]+$/, "");
  const letter = process.platform === "win32" && /^[a-z]$/i.test(asked) ? asked.toUpperCase() : "";
  const diskPath = letter ? `${letter}:\\` : workspaceRoot();
  // The card's margin and the process list only alongside the machine's own
  // readings: a test's stand-in readings get nothing real mixed into them.
  const real = !context.readTelemetry;
  const [telemetry, space, headroom, topMemory] = await Promise.all([
    (context.readTelemetry ?? readTelemetry)(),
    readFreeSpace(diskPath),
    real ? readGpuHeadroom() : Promise.resolve(null),
    real ? readTopMemoryPrograms() : Promise.resolve(null)
  ]);
  const label = letter ? `${letter}:` : path.parse(diskPath).root.replace(/[\\/]+$/, "") || diskPath;
  return describeTelemetry(telemetry, { label, space }, headroom, topMemory);
}

/**
 * Readings as a reply, each on its own line. Chat joins lines that a single line break separates, so
 * "Is my computer running hot?" came back as one run-on paragraph of processor, memory, card and drive.
 */
export function readingsOnTheirOwnLines(readings: string): string {
  return readings.split(/\r?\n/).filter((line) => line.trim()).join("\n\n");
}

/**
 * The lines of the machine's readings a question is about - memory for "how
 * much RAM am I using", the drive for "how much space is left" - or all of
 * them when it names nothing in particular ("how's my PC doing?").
 */
export function readingsFor(question: string, readings: string): string {
  const text = (question ?? "").toLowerCase();
  const topics: Array<[RegExp, RegExp]> = [
    [/\b(?:cpu|processor)\b/, /^Processor:/],
    [/\b(?:ram|memory)\b/, /^(?:Memory:|Programs using the most memory:)/],
    [/\b(?:gpu|graphics card|video card|vram|video memory)\b|\bhow hot\b|\btemp(?:erature)?s?\b/, /^Graphics card:/],
    [/\b(?:disk|drive|storage|ssd|hdd|space)\b/, /^(?:Drive|Disk)\b/],
    [/\b(?:network|internet|connection|bandwidth|download|upload)\b/, /^Network:/],
    [/\buptime\b|\bhow long\b[^.?!]*\b(?:up|on|running)\b|\bbeen (?:up|on)\b/, /^Up for:/]
  ];
  const lines = readings.split("\n");
  const wanted = topics.filter(([asked]) => asked.test(text)).map(([, line]) => line);
  const chosen = wanted.length > 0 ? lines.filter((line) => wanted.some((pattern) => pattern.test(line))) : [];
  const answer = chosen.length > 0 ? chosen : lines;
  // The processor's temperature is not among the readings; say so rather
  // than let the graphics card's stand in for it unremarked.
  if (/\b(?:cpu|processor)\b/.test(text) && /\b(?:temp|temps|temperature|hot)\b/.test(text)) {
    answer.push("Processor temperature: not measured here - Windows does not report it to this app.");
  }
  return answer.join("\n");
}

/** The drive letter a request names - "drive C", "C:" - or "" when it names none. */
export function driveNamedIn(request: string): string {
  // Not "a": "how far can I drive a car" names no drive, and A: is a floppy.
  const found = /\bdrive\s+([b-z])(?![a-z])|\b([b-z]):(?:[\\/]|\s|$|\?)/i.exec(request ?? "");
  return (found?.[1] ?? found?.[2] ?? "").toUpperCase();
}

/** How many results a search hands back before it stops being useful context. */
const searchLimit = 3;

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The most memories list_memories shows from one category; the rest are said to be there. */
const categoryListLimit = 100;

/**
 * The memories a memory tool reads: all of them, or only those filed under the category it was
 * given (memoryByCategory.ts). A category that is not one of the person's is refused with the
 * names there are, so the model can try again with a real one instead of reading everything.
 */
function narrowToCategory(
  value: unknown,
  context: ToolContext
): { ok: true; memories: ScorableMemory[]; category: string | null; where: string } | { ok: false; content: string } {
  const asked = requireString(value);
  if (!asked) return { ok: true, memories: context.memories, category: null, where: "" };
  const looked = context.memoriesInCategory?.(asked);
  if (!looked) return { ok: false, content: `Memory categories cannot be read here, so nothing was looked up under "${asked}".` };
  if (looked.kind === "unknown") {
    return { ok: false, content: `There is no memory category called "${asked}". The categories are: ${looked.categories.join(", ")}.` };
  }
  return { ok: true, memories: looked.memories, category: looked.category, where: ` under ${looked.category}` };
}

/** A line number, given as a number or as digits in a string; undefined otherwise. */
function lineArgument(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : undefined;
}

/**
 * Run one tool call.
 *
 * Every failure path returns `ok: false` with a sentence saying what happened,
 * rather than throwing. The model has to be told that a search found nothing —
 * given silence it will fill the gap itself, which is the exact failure this
 * whole codebase is built to avoid.
 */
/**
 * Find a document by title: exact match first, then a partial one.
 *
 * The model is repeating a title back from an earlier listing, and it
 * paraphrases. Matching loosely is what makes that survivable; matching an id
 * it invented would act on the wrong document.
 */
function findDocument(context: ToolContext, title: string) {
  const documents = context.documents ?? [];
  const wanted = title.trim().toLowerCase();

  return documents.find((document) => document.title.trim().toLowerCase() === wanted)
    ?? documents.find((document) => document.title.toLowerCase().includes(wanted));
}

const appReferenceStopWords = new Set([
  "app", "the", "a", "an", "my", "application", "tool", "site", "web", "server", "project"
]);

/**
 * Resolve a loose app reference ("the todo app") to a running app's folder
 * ("simple-todo-list-app").
 *
 * The model echoes the user's words, which rarely match the folder verbatim,
 * so "stop the todo app" was passed straight through, missed, and the app kept
 * running while the model claimed nothing was built. Exact folder wins;
 * otherwise the running app whose folder shares the most words. A tie or no
 * match returns the original untouched, so the caller reports honestly and
 * lists what is running rather than acting on a guess.
 */
function matchProjectName(candidates: string[], project: string): string {
  if (candidates.length === 0) return project;

  const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(project);
  if (!wanted) return project;

  const exact = candidates.find((folder) => norm(folder) === wanted);
  if (exact) return exact;

  const contained = candidates.filter((folder) => {
    const f = norm(folder);
    return f.includes(wanted) || wanted.includes(f);
  });
  if (contained.length === 1) return contained[0];

  const words = wanted.split(/\s+/).filter((word) => word.length > 1 && !appReferenceStopWords.has(word));
  const scored = candidates
    .map((folder) => ({ folder, score: words.filter((word) => norm(folder).includes(word)).length }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) return scored[0].folder;

  return project;
}

/** The folders of the apps running right now. */
function runningAppNames(context: ToolContext): string[] {
  return (context.runningApps?.() ?? []).map((app) => app.project);
}

/** The workspace folder of this name, when it holds an Unreal project. A name, never a path. */
function unrealFolderFor(given: string | null): { project: string; dir: string } | null {
  const project = given?.replace(/[\\/]+$/, "") ?? "";
  if (!project || project === "." || project === ".." || /[\\/:]/.test(project)) return null;
  const dir = path.join(workspaceRoot(), project);
  return unrealProject(dir) ? { project, dir } : null;
}

/**
 * The folder whose tests run_tests runs, and its test command: the one named
 * (loosely, as run_app reads it), else the project worked on most recently.
 * Inside the workspace only, like every other tool that touches a project.
 */
function testTarget(call: ToolCall, context: ToolContext):
  { ok: true; project: string; dir: string; command: TestCommand } | { ok: false; content: string } {
  const folder = projectFolderFor(call, context, {
    unnamed: "run_tests needs project: the folder in the workspace whose tests to run. Nothing was run.",
    nothingThere: (project) => `There is no project folder called "${project}" in the workspace, so no tests were run.`
  });
  if (!folder.ok) return folder;
  const { project, dir } = folder;
  const found = detectTestCommand(dir);
  if (!found.ok) return { ok: false, content: `No tests were run in ${project}: ${found.reason}.` };
  return { ok: true, project, dir, command: found.command };
}

/**
 * The project folder a tool was pointed at: the one it named, read loosely against the built apps,
 * or the project worked on most recently. Inside the workspace only.
 */
function projectFolderFor(
  call: ToolCall,
  context: ToolContext,
  words: { unnamed: string; nothingThere: (project: string) => string }
): { ok: true; project: string; dir: string } | { ok: false; content: string } {
  const given = requireString(call.arguments.project)?.replace(/[\\/]+$/, "") ?? null;
  const asked = appTheUserNamed(builtAppNames(context), given, context.request) ?? activeProject(context.sessionId);
  if (!asked) return { ok: false, content: words.unnamed };
  const folderAt = (name: string): string | null => {
    const resolved = resolveInWorkspace(name);
    try {
      return resolved && statSync(resolved).isDirectory() ? resolved : null;
    } catch {
      return null;
    }
  };
  // A folder named exactly is that folder; otherwise the loose name is read against the built apps.
  const project = folderAt(asked) ? asked : resolveBuiltProject(context, asked);
  const dir = folderAt(project);
  if (!dir) return { ok: false, content: words.nothingThere(project) };
  return { ok: true, project, dir };
}

/** Every built app, running or not; the running list when no built-app list is wired. */
function builtAppNames(context: ToolContext): string[] {
  return context.listApps ? context.listApps().map((app) => app.name) : runningAppNames(context);
}

/** Resolve a loose reference against the RUNNING apps (for stop_app). */
function resolveRunningProject(context: ToolContext, project: string): string {
  return matchProjectName(runningAppNames(context), project);
}

/**
 * Resolve a loose reference against every BUILT app, running or not (for
 * run_app) - so "run the todo app" starts a stopped app by name.
 */
/** The sentence saying where the version before a change outside the workspace was kept. */
function keptCopy(result: { backup?: string }): string {
  return result.backup ? ` The version before is kept at ${result.backup}.` : "";
}

function resolveBuiltProject(context: ToolContext, project: string): string {
  return matchProjectName(builtAppNames(context), project);
}

/**
 * The repository a git tool works in, as far as this request may reach.
 *
 * The folder is what the call named, else the project being worked on, else
 * the workspace. A loose name ("the todo app") is read against the built apps;
 * a path is a path. Reach follows the machine-access switch exactly as the
 * file tools do: without it, the workspace only, and a workspace folder that
 * is not a repository is not answered for by one its parent folder is in.
 */
async function gitTarget(
  call: ToolCall,
  context: ToolContext,
  intent: "read" | "write"
): Promise<{ ok: true; repo: Repository } | { ok: false; content: string }> {
  const folder = gitFolder(call, context, intent);
  if (!folder.ok) return folder;
  const found = await repositoryAt(folder.dir, folder.ceiling);
  if (!found.ok) return found;
  // The repository's own top folder must be somewhere this request may reach too.
  if (!folder.reachable(found.repo.top)) {
    return { ok: false, content: `${folder.dir} is not in a git repository of its own, so there is nothing for git to show or record there.` };
  }
  const refusal = await refusalForProgramSettings(found.repo);
  if (refusal) return { ok: false, content: refusal };
  return { ok: true, repo: found.repo };
}

/**
 * The folder a git tool was pointed at, resolved as far as this request may
 * reach, with the ceiling git must not look above (none with machine access).
 */
function gitFolder(
  call: ToolCall,
  context: ToolContext,
  intent: "read" | "write" = "write"
): { ok: true; dir: string; ceiling?: string; reachable: (where: string) => boolean } | { ok: false; content: string } {
  const asked = requireString(call.arguments.repository)?.trim() || activeProject(context.sessionId) || ".";
  const isFolder = (candidate: string): boolean => {
    const resolved = resolveInWorkspace(candidate);
    try {
      return Boolean(resolved && statSync(resolved).isDirectory());
    } catch {
      return false;
    }
  };
  const candidate = asked === "." || /[\\/:]/.test(asked) || isFolder(asked) ? asked : resolveBuiltProject(context, asked);
  const granted = commandsArmed() && !context.unattended;
  const access = (where: string) => resolveForAccess(expandKnownFolder(where) ?? where, {
    granted, intent, insideWorkspace: resolveInWorkspace
  });
  const verdict = access(candidate);
  if (!verdict.ok) return { ok: false, content: verdict.reason };
  return {
    ok: true,
    dir: verdict.path,
    ceiling: granted ? undefined : path.dirname(path.resolve(workspaceRoot())),
    reachable: (where) => access(where).ok
  };
}

/**
 * A database server saved in Settings > Databases that a tool call names: "game-server", or
 * "game-server/qbcore" for one database on it. Null for anything else, a file path included.
 */
/**
 * On a shared copy the saved servers are the owner's: reached only while machine access is on, the
 * owner's switch for everything beyond the workspace. On a person's own PC they are simply theirs.
 */
function serverOutOfReach(): string | null {
  return authorityMode() && !commandsArmed()
    ? "On a shared copy, the database servers saved in Settings are reached only while machine access is on."
    : null;
}

function savedServer(asked: string): { connection: DatabaseConnection; database?: string; label: string } | null {
  const text = asked.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,39}(?:\/[A-Za-z0-9_$-]{1,64})?$/i.test(text)) return null;
  const { name, database } = splitServerTarget(text);
  const connection = readConnection(name);
  if (!connection) return null;
  const chosen = database ?? connection.database;
  return { connection, ...(database ? { database } : {}), label: chosen ? `${connection.name}/${chosen}` : connection.name };
}

/**
 * The database file a database tool was pointed at, as far as this request may reach. A bare name
 * ("shop.db") that is not in the workspace's top folder is looked for further down it.
 */
async function databaseFile(
  call: ToolCall,
  context: ToolContext,
  intent: "read" | "write"
): Promise<{ ok: true; file: string } | { ok: false; content: string }> {
  const asked = (requireString(call.arguments.database) ?? requireString(call.arguments.path) ?? "").trim();
  if (!asked) return { ok: false, content: `${call.name} needs the database: its file's path. list_databases finds them.` };
  const access = (where: string) => resolveForAccess(expandKnownFolder(where) ?? where, {
    granted: commandsArmed() && !context.unattended, intent, insideWorkspace: resolveInWorkspace
  });
  let verdict = access(asked);
  if (verdict.ok && !existsSync(verdict.path) && !/[\\/:]/.test(asked)) {
    const named = (await findDatabases(workspaceRoot()))
      .find((entry) => path.basename(entry.path).toLowerCase() === asked.toLowerCase());
    if (named) verdict = access(named.path);
  }
  if (!verdict.ok) return { ok: false, content: verdict.reason };
  if (!existsSync(verdict.path)) return { ok: false, content: `There is no database at ${verdict.path}. list_databases finds the ones there are.` };
  if (!isSqliteFile(verdict.path)) return { ok: false, content: `${verdict.path} is not an SQLite database.` };
  return { ok: true, file: verdict.path };
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** A list of paths as a model sends it: an array, or one string. */
function pathList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim());
  if (typeof value === "string" && value.trim()) return value.split(/\r?\n|,\s*/).map((item) => item.trim()).filter(Boolean);
  return [];
}

const truthy = (value: unknown): boolean => value === true || value === "true";

/**
 * The app the user's own words name, when a call left the project out.
 *
 * "run the calculator app" reached run_app with no arguments at all - the
 * model dropped the one word that mattered - and with nothing worked on this
 * session the tool gave up ("none has been built or worked on this session")
 * while calculator sat in the workspace. The request names it, which is enough;
 * the same loose matching as an explicit name, so "the tip calculator" is
 * tip-calculator, not calculator. Null unless it lands on a real app.
 */
/**
 * Which app to act on: the one the user's own words name, over the model's
 * pick when the two differ and the request never used the model's.
 *
 * Live: "run the calculator app" arrived as run_app with project
 * "tip-calculator" - a real app, just not the one asked for, though an app
 * called exactly "calculator" was sitting in the workspace. Then "stop the
 * calculator app" stopped tip-calculator, since that was the calculator
 * running. The model's pick stands when the request names nothing, or names
 * the app it picked.
 */
export function appTheUserNamed(candidates: string[], given: string | null, request: string | undefined): string | null {
  const named = appNamedIn(candidates, request);
  if (!named || !given) return named ?? given;
  const words = (value: string) => ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  return words(request ?? "").includes(words(given)) ? given : named;
}

export function appNamedIn(candidates: string[], request: string | undefined): string | null {
  if (!request || candidates.length === 0) return null;
  const match = matchProjectName(candidates, request);
  return candidates.includes(match) ? match : null;
}

// Unreal's build output is skipped with the rest: its copies of every name bury the real file.
const searchSkipped = new Set(["node_modules", ".git", "dist", ".next", "build", "coverage", ".cache", "Binaries", "Intermediate", "DerivedDataCache"]);
const searchMaxNames = 30;
const searchMaxEntries = 30_000;
const searchMaxMatches = 60;
const searchMaxFiles = 4000;
const searchMaxFileBytes = 512_000;

/** Letters and digits only, so "catfight game" finds catfight-game and "BP Kat" finds BP_Kat.uasset. */
const bareName = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * A recursive, case-insensitive search, of the names of files and folders and of the text inside files; see the
 * search_files tool. Names too, because asked to find BP_Kat or a project's folder, a search of contents alone came
 * back with nothing while both were there.
 */
export function searchFiles(
  root: string,
  pattern: string,
  extension: string | null
): { kind: "missing" } | { kind: "ok"; names: string[]; matches: Array<{ file: string; line: number; text: string }>; truncated: boolean } {
  let stat;
  try {
    stat = statSync(root);
  } catch {
    return { kind: "missing" };
  }
  if (!stat.isDirectory()) return { kind: "missing" };

  const needle = pattern.toLowerCase();
  const named = bareName(pattern);
  const names: string[] = [];
  const matches: Array<{ file: string; line: number; text: string }> = [];
  let visited = 0;
  let seen = 0;
  let truncated = false;

  const walk = (directory: string): void => {
    if (truncated || seen > searchMaxEntries) return;
    let entries: string[];
    try {
      entries = readdirSync(directory);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (searchSkipped.has(entry)) continue;
      const full = path.join(directory, entry);
      let entryStat;
      try {
        entryStat = statSync(full);
      } catch {
        continue;
      }
      seen += 1;
      if (named && names.length < searchMaxNames && bareName(entry).includes(named)
        && (!extension || entry.toLowerCase().endsWith(`.${extension}`))) {
        names.push(entryStat.isDirectory() ? `${full}${path.sep}` : full);
      }
      if (entryStat.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entryStat.isFile() || entryStat.size > searchMaxFileBytes || visited > searchMaxFiles) continue;
      if (extension && !entry.toLowerCase().endsWith(`.${extension}`)) continue;
      visited += 1;
      let text: string;
      try {
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (text.includes("\u0000")) continue;
      const lines = text.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        if (!lines[index].toLowerCase().includes(needle)) continue;
        matches.push({ file: full, line: index + 1, text: lines[index].trim().slice(0, 200) });
        if (matches.length >= searchMaxMatches) {
          truncated = true;
          return;
        }
      }
    }
  };
  walk(root);
  return { kind: "ok", names, matches, truncated };
}

/**
 * What an app was built from, kept in the folder in a file of its own.
 *
 * The README carries the same request for people, and the model rewrote it
 * three times in the turn after the build - "Tracks the health and growth
 * of your houseplants" - so change_app then found no description to rebuild
 * from. This file is not a file the model is offered anything about.
 */
const appManifestName = ".vexora-app.json";

export type AppManifest = { request: string; title: string; changes: string[] };

export function readAppManifest(project: string): AppManifest | null {
  const read = readWorkspaceFile(`${project}/${appManifestName}`);
  if (!read.ok) return null;
  try {
    const parsed = JSON.parse(read.content) as Partial<AppManifest>;
    if (typeof parsed.request !== "string" || !parsed.request.trim()) return null;
    return {
      request: parsed.request,
      title: typeof parsed.title === "string" ? parsed.title : "",
      changes: Array.isArray(parsed.changes) ? parsed.changes.filter((entry): entry is string => typeof entry === "string") : []
    };
  } catch {
    return null;
  }
}

function writeAppManifest(project: string, manifest: AppManifest): void {
  writeWorkspaceFile(`${project}/${appManifestName}`, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * A knowledge document whose title is this file name without its extension.
 *
 * The other direction of the file/document confusion. "add 'then clear the
 * cache' to the end of my Deploy Steps note" went to edit_file on "Deploy
 * Steps.txt", which does not exist, and the model asked the user to check
 * the filename - with a document called "Deploy Steps" sitting in the
 * knowledge base the whole time.
 */
function documentNamedLike(context: ToolContext, target: string): { title: string } | null {
  const stem = target.trim().replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{1,6}$/i, "").trim().toLowerCase();
  if (!stem) return null;
  const found = (context.documents ?? []).find((document) => document.title.trim().toLowerCase() === stem);
  return found ? { title: found.title } : null;
}

/** A refusal that lists what does exist, so the model can correct itself. */
function describeMissingDocument(context: ToolContext, title: string): string {
  const documents = context.documents ?? [];
  const available = documents.length > 0
    ? ` Available documents: ${documents.map((document) => document.title).join(", ")}.`
    : "";
  // Caught live: asked to update "test.txt", update_document correctly found
  // no such document — but "test.txt" was a real workspace file the whole
  // time, and the model recovered by calling write_document instead, which
  // created a stray knowledge entry and left the actual file untouched while
  // the assistant reported the file itself as changed. Checking the real
  // workspace here, rather than guessing from the name, is what lets the
  // refusal point at the tool that would have actually worked.
  const fileHint = readWorkspaceFile(title).ok
    ? ` "${title}" is a real file in the workspace, not a knowledge document — use read_file or `
      + "write_file instead."
    : "";
  // When it is not a file either, the model reached for update_document to
  // create something new. Point it at the tool that does - "save a document
  // called X" arrives as update_document on a document that does not exist yet.
  const createHint = fileHint ? "" : ` To create a new document, use write_document with a title and content.`;
  return `There is no document called "${title}".${available}${fileHint}${createHint}`;
}

/** The same exact-then-partial rule, for a saved fact. */
/**
 * The saved memory the model is naming. See matchMemories: the model repeats
 * text back and paraphrases it, so this is matched by wording, never trusted
 * as an id - an id it invented would delete the wrong memory.
 */
function findMemory(context: ToolContext, fact: string): FactMatch<ScorableMemory> {
  return matchMemories(fact, context.memories);
}

/** The refusal for a name that fits more than one memory: nothing done, and the choice listed. */
function describeSeveral(tool: string, fact: string, candidates: ScorableMemory[], outcome: string): string {
  const listed = candidates.map((memory) => `- ${memory.body}`).join("\n");
  return `Several saved memories match "${fact}":\n${listed}\nNothing was ${outcome}. `
    + `Call ${tool} again with the full wording of the one you mean.`;
}

/**
 * Start a just-built app and describe where it is running, or null when there
 * is no launcher wired (unit tests) so the caller keeps its plain run line.
 * A launch failure is not a build failure: the files are good, so this says
 * how to run it by hand rather than turning a successful build into an error.
 */
/**
 * The files of a script, a bot, a browser extension or a game mod, written into a new folder. Nothing here is run: there is
 * no Discord, game or browser to run it in, and the reply says so rather than passing written off as working.
 */
async function writeCodeProject(description: string, title: string, context: ToolContext): Promise<ToolResult> {
  if (!context.authorApp) {
    return { ok: false, content: "Writing that needs the local model, and no model is available. Start the model and ask again." };
  }
  const { sessionId } = context;
  const asked = context.request?.trim() || description;

  let files: AuthoredFile[] | null = null;
  let lastFault = "";
  for (let attempt = 1; attempt <= 3 && !files; attempt += 1) {
    const writing = beginEvent(sessionId, "create", `Writing the code${attempt > 1 ? ` (attempt ${attempt})` : ""}`);
    const authored = await context.authorApp(codePrompt(asked), context.cancel);
    if (!authored.ok) {
      lastFault = authored.reason;
      endEvent(sessionId, writing, "failed", lastFault);
      if (context.cancel?.aborted) return { ok: false, content: `${stoppedBeforeFinishing} Nothing was written.` };
      continue;
    }
    const parsed = parseAuthoredFiles(authored.text, "code");
    const fault = parsed.ok ? findCodeFault(parsed.files) : parsed.reason;
    if (!parsed.ok || fault) {
      lastFault = fault ?? "it could not be read";
      endEvent(sessionId, writing, "failed", lastFault);
      continue;
    }
    files = parsed.files;
    endEvent(sessionId, writing, "ok", `${files.length} files`);
  }
  if (!files) {
    return { ok: false, content: `I could not write that. 3 attempts were made and the last failed because ${lastFault}. Nothing was written.` };
  }

  // A new folder every time: an earlier project of the same name is never written over.
  const name = slugify(title, "project", 60);
  let folder = name;
  for (let n = 2; existsSync(resolveInWorkspace(folder) ?? ""); n += 1) folder = `${name}-${n}`;

  const written: string[] = [];
  for (const file of files) {
    const result = writeWorkspaceFile(`${folder}/${file.path}`, file.content);
    if (!result.ok) {
      return { ok: false, content: `Could not finish: ${result.reason} ${written.length} of ${files.length} files were written to ${folder}/.` };
    }
    written.push(result.path);
  }
  noteProjectTouched(sessionId, written[0]);

  const readme = files.some((file) => /^readme\.md$/i.test(file.path)) ? ` ${folder}/README.md says what is needed to run it.` : "";
  return {
    ok: true,
    content: `Wrote ${files.length} files to ${folder}/ in the workspace: ${files.map((file) => file.path).join(", ")}. `
      + `They have NOT been run or tested.${readme}`
  };
}

async function launchLine(context: ToolContext, project: string): Promise<string | null> {
  if (!context.launchApp || context.unattended) return null;
  const started = await context.launchApp(project);
  return started.ok
    ? `It is running live at ${started.app.url} - open that to use it.`
    : `Built, but I could not start it automatically (${started.reason}). Run it yourself: cd ${project} && npm start`;
}

/**
 * Why write_file must not replace the file at `absolutePath` with `content`,
 * or null when it may. See replacesMostOf; a file that does not exist yet is
 * never refused.
 */
function wouldGut(absolutePath: string, content: string, request: string | undefined): string | null {
  const current = readFileAt(absolutePath);
  if (!current.ok) return null;
  const seenWhole = !current.truncated && fitsOneRead(current.content);
  const shrink = replacesMostOf(current.content, content, request, seenWhole);
  if (!shrink) return null;
  return `${path.basename(absolutePath)} has ${shrink.before} line${shrink.before === 1 ? "" : "s"}, `
    + `and this would keep ${shrink.kept} of ${shrink.before === 1 ? "it" : "them"}. `
    + (seenWhole ? "" : "It is longer than one read shows, so a write made from what was shown loses the lines left out. ")
    + "To add to it or change part of it, use edit_file: append for new lines at the end, or old_text with "
    + "new_text. Nothing was written.";
}

/** A document file's text, read from an already-resolved path; see documentText.ts. */
async function readDocumentAt(absolutePath: string): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  let size: number;
  try {
    const info = statSync(absolutePath);
    if (info.isDirectory()) return { ok: false, reason: `"${absolutePath}" is a folder, not a document.` };
    size = info.size;
  } catch {
    return { ok: false, reason: `There is no file at "${absolutePath}".` };
  }
  if (size > maxDocumentBytes) {
    return { ok: false, reason: `"${path.basename(absolutePath)}" is ${Math.round(size / 1024 / 1024)} MB; documents up to ${maxDocumentBytes / 1024 / 1024} MB can be read.` };
  }
  const extracted = await extractDocumentText(readFileSync(absolutePath), absolutePath);
  return extracted.ok ? { ok: true, text: extracted.text } : { ok: false, reason: extracted.reason };
}

/**
 * Why a write must not land on `target`: a PDF, Word or PowerPoint file. The
 * tools write plain text, and plain text saved over one of those leaves a file
 * nothing can open.
 */
function writesOverADocument(target: string): string | null {
  if (!isDocumentPath(target)) return null;
  const kind = path.extname(target).toLowerCase();
  return `${path.basename(target)} is a ${kind.slice(1).toUpperCase()} document, and the file tools write plain `
    + "text - saving it there would leave a file nothing can open. "
    + (kind === ".docx" || kind === ".pdf"
      ? "To make a real Word or PDF file, use make_document with the text of the document; or write the text to a .txt or .md file instead."
      : kind === ".xlsx"
        ? "To make a real Excel file, use make_spreadsheet with the data; or write the rows to a .csv file instead."
        : kind === ".pptx"
          ? "To make a real PowerPoint file, use make_presentation with an outline of the slides; or write the text to a .txt or .md file instead."
          : "Write the text to a .txt or .md file instead.");
}

/** Why `content` must not be written, when it is a shortened view; see elisionIn. */
function writesAShortenedView(content: string): string | null {
  const elided = elisionIn(content);
  return elided
    ? `This has ${elided} in it: it is a shortened view, and writing it would put the note where the `
      + "left-out lines belong. To change part of a file, use edit_file with old_text and new_text."
    : null;
}

/**
 * Where a file the assistant makes goes, and what the request's own words add to
 * the order: the folder in the workspace for such files, or the place the user
 * named - a folder in the words a person uses for it ("Desktop") or a path.
 * A model that passes a file's whole path as the folder is understood too: the
 * file's name titles it and its ending is the format, unless it was told which.
 * `endings` are the file endings the tool makes, written as an alternation.
 */
function madeFileTarget(
  args: Record<string, unknown>,
  context: ToolContext,
  endings: string
): { ok: true; directory: string; title: string | null; format: unknown } | { ok: false; reason: string } {
  let asked = requireString(args.folder);
  let title: string | null = null;
  let format: unknown = args.format ?? args.formats;
  const named = asked ? new RegExp(`^(.*?)([^\\\\/]*)\\.(${endings})$`, "i").exec(asked) : null;
  if (asked && named) {
    asked = named[1].replace(/[\\/]+$/, "") || null;
    title = named[2].trim() || null;
    if (format === undefined || format === null || format === "") format = named[3].toLowerCase();
  }
  const access = (folder: string) => resolveForAccess(folder, {
    // As above: an unattended run stays in the workspace.
    granted: commandsArmed() && !context.unattended,
    intent: "write",
    insideWorkspace: resolveInWorkspace
  });
  let verdict = access(asked ? (expandKnownFolder(asked) ?? asked) : documentsFolder);
  // The usual folder is called documents/, and a model can turn that into the PC's own "Documents" unasked (seen
  // with a recording that sat in documents/). Out of reach and not named by the request, the usual one is meant.
  // Any other place the model names is still refused.
  if (!verdict.ok && context.request && /^documents$/i.test(asked?.trim() ?? "") && !namesDocuments(context.request)) {
    verdict = access(documentsFolder);
  }
  return verdict.ok ? { ok: true, directory: verdict.path, title, format } : { ok: false, reason: verdict.reason };
}

/** Whether the request's own words speak of Documents; a path written in the request does not count. */
function namesDocuments(request: string): boolean {
  return /\b(?:documents?|docs)\b/i.test(request.replace(/\S*[\\/]\S*/g, " "));
}

/** A made file named the way the user would find it: in the workspace by its short path, outside it by where it really is. */
function shownPath(absolute: string): string {
  const relative = workspaceRelative(absolute);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : absolute;
}

/**
 * Run one tool call, and count it.
 *
 * Every tool call in the app passes through here, so the Tool center's "last
 * used" is true of every call rather than of the ones someone remembered to
 * count. Only registered tools are counted: a name the model invented is not
 * a tool, and has no row to count it in.
 */
export async function runTool(call: ToolCall, context: ToolContext): Promise<ToolResult> {
  const started = Date.now();
  const registered = toolDefinitions.some((definition) => definition.function.name === call.name);
  try {
    const result = await runToolUncounted(call, context);
    // A step of a plan looks for this file before it is called done (stepWorld.ts).
    if (result.ok && result.path) noteStepFile(call.name, result.path);
    if (result.ok) for (const item of result.made ?? []) noteStepItem(item);
    if (registered) {
      recordToolUse(call.name, result.needsConfirmation ? "held" : result.ok ? "ok" : "no-result", Date.now() - started);
      // A held call is recorded where the offer is made (recordPendingConfirmation), in the
      // words the person is asked in - once, however many times the model tried it.
      if (!result.needsConfirmation) {
        recordActivity(context.sessionId, { tool: call.name, outcome: result.ok ? "ran" : "no-result", durationMs: Date.now() - started, unattended: context.unattended });
      }
    }
    return result;
  } catch (error) {
    if (registered) {
      recordToolUse(call.name, "no-result", Date.now() - started);
      recordActivity(context.sessionId, { tool: call.name, outcome: "no-result", durationMs: Date.now() - started, unattended: context.unattended });
    }
    throw error;
  }
}

/** Whether the person's own words ask for something to be run: "run it", "start the todo app". */
function askedToRun(request: string | undefined, project: string | null): boolean {
  const names = (project ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  const what = ["it", "app", "server", "game", "site", "website", ...names].join("|");
  return new RegExp(`\\b(?:run|start|restart|launch|play|serve|open|boot up|fire up)\\b[^.?!\\n]{0,60}?\\b(?:${what})\\b`, "i")
    .test(request ?? "");
}

async function runToolUncounted(call: ToolCall, context: ToolContext): Promise<ToolResult> {
  // The permission gate, applied once here rather than inside each handler.
  //
  // Every tool call in the app goes through this function, so this is the
  // only place it can be enforced without relying on someone remembering to
  // add a check to a new tool — and permissionLevelOf treats an unclassified
  // tool as destructive, so forgetting fails closed.
  // Refused before the handler runs, not after: a check that happens once the
  // work is done is not a permission system, it is a log.
  // Only registered tools are gated. A name that is not a tool at all is not
  // a permission question — it is a mistake, and must reach the switch's
  // default so the model is told what is actually callable. Without this the
  // fail-closed default treats every hallucinated name as a destructive
  // action awaiting approval, which teaches the model to ask the user to
  // confirm a tool that does not exist.
  const isRegistered = toolDefinitions.some((definition) => definition.function.name === call.name);

  // What was approved is what runs: see approvedCall.
  let approvedNow = context.confirmedActions?.has(call.name) ?? false;
  if (approvedNow && context.approvedCall?.tool === call.name) {
    if (context.approvedCall.used) approvedNow = false;
    else {
      context.approvedCall.used = true;
      call.arguments = structuredClone(context.approvedCall.arguments);
    }
  }

  // Switching machine control on IS the authorisation for run_command.
  //
  // Asking again per command would make the switch pointless: the user has
  // just made an explicit, scoped, expiring grant, and answering "are you
  // sure" to every line afterwards is the same question twice. It is also how
  // a confirmation prompt stops being read — a dialog that appears on every
  // command is one people click through without looking, which is worse than
  // one clear decision up front.
  //
  // The grant stays bounded by everything around it: it lapses on its own, it
  // is visible on the front screen while it is on, and every command that
  // runs is recorded with its output. Other level-3 tools are unaffected —
  // forget and delete_document still ask.
  if (call.name === "run_command" && context.unattended) {
    return {
      ok: false,
      content: "Nothing was run. This is a scheduled run with nobody watching, and command access "
        + "is only ever granted for working at the machine — it cannot be confirmed into being "
        + "here. Say what you would have run and why."
    };
  }

  // A message that could only fail goes back to be fixed rather than being
  // held for the user to approve: "send this text to mom?" approved, and then
  // refused because mom is not a phone number, is a question asked for nothing.
  if (isRegistered && sendingTools.has(call.name)) {
    const problem = messageProblem(call.name, call.arguments ?? {}, context.messaging);
    if (problem) return { ok: false, content: problem };
  }

  // run_tests runs whatever the project's test script says, so it is held like
  // a command - and the command is worked out here, before it is held, and put
  // into the call: what the person approves names the folder and the exact
  // command, and the handler refuses if that has changed since. A project with
  // no tests, or a folder that is not there, is said now, not after a "yes".
  if (isRegistered && call.name === "run_tests") {
    if (context.unattended) {
      return { ok: false, content: "Nothing was run. A scheduled run has nobody to approve running a project's tests, so it cannot run them." };
    }
    const target = testTarget(call, context);
    if (!target.ok) return { ok: false, content: target.content };
    // An approved call carries the command that was approved; it is kept, for the
    // handler to check against the project's command as it is now. On a first
    // call it is always the one found here: a command the model put in itself is
    // not what the person would be shown. (Either way, only the command found in
    // the project ever runs.)
    const approved = context.confirmedActions?.has("run_tests") ? requireString(call.arguments.command) : null;
    const runs = target.command.kind === "npm" ? testScripts(target.dir) : "";
    // A script the model put in itself is not what the person would be shown.
    const { script: held, ...rest } = call.arguments;
    const script = approved ? String(held ?? runs) : runs;
    call.arguments = { ...rest, project: target.project, command: approved ?? target.command.label, ...(script ? { script } : {}) };
  }

  // change_database is held with the database's full path and the exact SQL, both checked here:
  // what the person approves is what runs, and a statement that could only be refused, or a file
  // that is not a database, is said now rather than after a "yes".
  if (isRegistered && call.name === "change_database") {
    if (context.unattended) {
      return { ok: false, content: "Nothing was changed. A scheduled run has nobody to approve a change to a database, so it cannot make one." };
    }
    const sql = (requireString(call.arguments.sql) ?? "").trim();
    const server = savedServer(requireString(call.arguments.database) ?? "");
    if (server) {
      const refused = serverOutOfReach();
      if (refused) return { ok: false, content: refused };
      const refusal = serverChangeRefusal(sql);
      if (refusal) return { ok: false, content: refusal };
      // `server` marks it for the confirmation, which says no copy is kept.
      call.arguments = { database: server.label, sql, server: true };
    } else {
      const target = await databaseFile(call, context, "write");
      if (!target.ok) return target;
      const refusal = changeRefusal(sql);
      if (refusal) return { ok: false, content: refusal };
      call.arguments = { database: target.file, sql };
    }
  }

  // run_app runs a project's own code, and write_file can put that code there. So with machine
  // control off it takes the person having asked for it to be run, or their yes - not the model's
  // own idea, or something a page it read told it to do. A run nobody is watching starts nothing.
  if (isRegistered && call.name === "run_app") {
    if (context.unattended) {
      return { ok: false, content: "Nothing was started. A scheduled run has nobody watching, so it does not run a project's code." };
    }
    // The app that would actually start, by the same choice the case below makes.
    const starting = appTheUserNamed(builtAppNames(context), requireString(call.arguments.project), context.request)
      ?? activeProject(context.sessionId) ?? null;
    if (!commandsArmed() && !approvedNow && !askedToRun(context.request, starting)) {
      return { ok: false, content: describeConfirmationNeeded(call.name), needsConfirmation: true };
    }
  }

  // Machine access on is the authorisation for commands, a project's test command included.
  const preAuthorised = (call.name === "run_command" || call.name === "run_tests") && commandsArmed();

  if (isRegistered && requiresConfirmation(call.name)
    && !preAuthorised && !approvedNow) {
    // A call with nothing in it is not held for confirmation; it is refused so
    // the model tries again with a target. "forget my api port" arrived as
    // forget with an empty fact, was held, and the user - had they said yes -
    // would have confirmed a call that could only fail. Validated first, the
    // model is told what is missing and the confirmation is asked for the
    // call that would actually run.
    const values = Object.values(call.arguments ?? {});
    // git_push with nothing in it is a whole request (push the project in hand), not a mistake.
    const allBlank = call.name !== "git_push" && (values.length === 0
      || values.every((value) => typeof value !== "string" || value.trim() === ""));
    if (allBlank) {
      // The wording names the tool and the argument, and says to call the
      // same tool again. The first version said "Say exactly what it should
      // apply to", and the model read that as an instruction to state the
      // fact: asked to forget that the printer is on the second floor, it
      // called remember with that sentence and reported it saved. A refusal
      // is read as the next instruction, so it has to be one.
      const required = toolDefinitions.find((definition) => definition.function.name === call.name)
        ?.function.parameters.required ?? [];
      const missing = required.length > 0 ? required.join(" and ") : "its arguments";
      return {
        ok: false,
        content: `${call.name} was called with ${missing} empty, so nothing was done. `
          + `Call ${call.name} again with ${missing} filled in from the user's request. `
          + "Do not switch to a different tool."
      };
    }
    if (call.name === "git_push") {
      // The question names where the commits would go, read from the repository without touching the network.
      // If there is nowhere to push, that is the answer and nothing is held for a yes.
      if (context.unattended) return { ok: false, content: "Nothing was pushed: this is a scheduled run with nobody watching, and a push is only ever made with the person present. Say what you would have pushed." };
      const target = await gitTarget(call, context, "read");
      if (!target.ok) return target;
      const planned = await planPush(target.repo, { remote: requireString(call.arguments.remote)?.trim() || undefined });
      if (!planned.ok) return planned;
      // The address goes with the question: a yes is to sending there.
      call.arguments = { ...call.arguments, address: planned.plan.address };
      return { ok: false, content: `${describeConfirmationNeeded(call.name)} ${describePushPlan(planned.plan)}`, needsConfirmation: true };
    }
    return { ok: false, content: describeConfirmationNeeded(call.name), needsConfirmation: true };
  }

  switch (call.name) {
    case "list_databases": {
      const named = requireString(call.arguments.folder)?.trim() ?? "";
      const server = named ? savedServer(named) : null;
      if (server) {
        const refused = serverOutOfReach();
        if (refused) return { ok: false, content: refused };
        try {
          return { ok: true, content: await describeServer(server.connection, undefined, undefined, { listDatabases: true }) };
        } catch (error) {
          return { ok: false, content: error instanceof Error ? error.message : String(error) };
        }
      }
      const asked = named || ".";
      const verdict = resolveForAccess(expandKnownFolder(asked) ?? asked, {
        granted: commandsArmed() && !context.unattended, intent: "read", insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: verdict.reason };
      const found = await findDatabases(verdict.path);
      const files = found.length === 0
        ? `There are no SQLite databases in ${verdict.path} or the folders inside it.`
        : `${plural(found.length, "SQLite database")} in ${verdict.path}, newest first:\n`
          + found.map((entry) => `- ${entry.path} (${sizeOf(entry.bytes)}, changed ${entry.modifiedAt.slice(0, 10)})`).join("\n");
      const servers = listConnections();
      const saved = servers.length === 0 ? "" : `\n\n${plural(servers.length, "database server")} saved in Settings > Databases:\n`
        + servers.map((entry) => `- ${entry.name}: ${entry.user}@${entry.host}:${entry.port}${entry.database ? `, database ${entry.database}` : ""}`).join("\n");
      return { ok: true, content: `${files}${saved}` };
    }

    case "describe_database":
    case "query_database": {
      const server = savedServer(requireString(call.arguments.database) ?? "");
      if (server) {
        const refused = serverOutOfReach();
        if (refused) return { ok: false, content: refused };
        try {
          if (call.name === "describe_database") return { ok: true, content: await describeServer(server.connection, server.database) };
          const sql = (requireString(call.arguments.sql) ?? "").trim();
          if (!sql) return { ok: false, content: "query_database needs the SQL to run." };
          return { ok: true, content: formatQueryResult(await queryServer(server.connection, server.database, sql)) };
        } catch (error) {
          return { ok: false, content: `${server.label}: ${error instanceof Error ? error.message : String(error)}` };
        }
      }
      const target = await databaseFile(call, context, "read");
      if (!target.ok) return target;
      try {
        if (call.name === "describe_database") {
          return { ok: true, content: formatDescription(path.basename(target.file), await describeDatabase(target.file)) };
        }
        const sql = (requireString(call.arguments.sql) ?? "").trim();
        if (!sql) return { ok: false, content: "query_database needs the SQL to run." };
        return { ok: true, content: formatQueryResult(await queryDatabase(target.file, sql)) };
      } catch (error) {
        return { ok: false, content: `${path.basename(target.file)}: ${error instanceof Error ? error.message : String(error)}` };
      }
    }

    case "change_database": {
      // Checked and filled in before the confirmation gate, above.
      const sql = String(call.arguments.sql);
      const server = call.arguments.server === true ? savedServer(String(call.arguments.database)) : null;
      if (call.arguments.server === true) {
        if (!server) return { ok: false, content: `Nothing was changed: ${String(call.arguments.database)} is no longer saved in Settings > Databases.` };
        try {
          const result = await changeServer(server.connection, server.database, sql);
          return {
            ok: true,
            content: `Changed ${server.label}: ${plural(splitStatements(sql).length, "statement")} ran, ${plural(result.changes, "row")} changed. `
              + "No copy was kept: databases on a server are not copied first."
          };
        } catch (error) {
          const committed = commitsOnItsOwn(sql)
            ? " CREATE, ALTER, DROP, RENAME and TRUNCATE take effect as they run, so any of those before the failure stayed."
            : "";
          return { ok: false, content: `Nothing was changed in ${server.label}: ${error instanceof Error ? error.message : String(error)}${committed}` };
        }
      }
      const file = String(call.arguments.database);
      const name = path.basename(file);
      const now = new Date();
      let copy: string;
      try {
        copy = backupCopyPath(file, now);
      } catch (error) {
        return { ok: false, content: `Nothing was changed in ${name}: there was nowhere to keep a copy of it first (${error instanceof Error ? error.message : String(error)}).` };
      }
      try {
        const result = await changeDatabase(file, sql, { backup: copy });
        let bytes = 0;
        try {
          bytes = statSync(copy).size;
        } catch {
          // Listed all the same; the size is only for Data & privacy.
        }
        recordBackup({ at: now.toISOString(), original: path.resolve(file), copy, bytes }, now);
        const statements = splitStatements(sql).length;
        return {
          ok: true,
          content: `Changed ${name}: ${plural(statements, "statement")} ran, ${plural(result.changes, "row")} changed. `
            + `A copy of the database from just before is at ${copy}.`
        };
      } catch (error) {
        rmSync(copy, { force: true });
        return { ok: false, content: `Nothing was changed in ${name}: ${error instanceof Error ? error.message : String(error)}` };
      }
    }

    case "search_memory": {
      const query = requireString(call.arguments.query);
      if (!query) return { ok: false, content: "search_memory needs a query." };

      const narrowed = narrowToCategory(call.arguments.category, context);
      if (!narrowed.ok) return narrowed;
      const matches = selectRelevantMemories(query, narrowed.memories, searchLimit);
      if (matches.length === 0) {
        return { ok: false, content: `Nothing in the user's saved memory${narrowed.where} matches "${query}".` };
      }

      return {
        ok: true,
        content: matches.map((entry) => `- ${entry.memory.body}`).join("\n")
      };
    }

    // An image on disk, shown to the vision model; see vision.ts. The chat
    // model cannot see, so this is the only honest way to answer about one.
    case "look_at_image": {
      const target = requireString(call.arguments.path);
      if (!target) return { ok: false, content: "look_at_image needs the path of an image." };
      const verdict = resolveForAccess(target, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: verdict.reason };
      let data: Buffer;
      try {
        const info = statSync(verdict.path);
        if (info.isDirectory()) return { ok: false, content: `"${target}" is a folder, not an image.` };
        if (info.size > maxImageBytes) return { ok: false, content: `"${path.basename(verdict.path)}" is larger than ${maxImageBytes / 1024 / 1024} MB.` };
        data = readFileSync(verdict.path);
      } catch {
        return { ok: false, content: explainMiss(`There is no file at "${target}".`, target) };
      }
      if (!imageKind(data)) {
        return { ok: false, content: `"${path.basename(verdict.path)}" is not an image (PNG, JPEG, GIF, WebP or BMP). Use read_file for a text file.` };
      }
      const question = requireString(call.arguments.question) ?? "";
      const look = context.vision ?? ((images: VisionImage[], asked: string, cancel?: AbortSignal) =>
        lookAtImages(images, asked, readLocalModelConfig(), { cancel }));
      const seen = await look([{ name: path.basename(verdict.path), data }], question, context.cancel);
      if (!seen.ok) return { ok: false, content: seen.reason };
      noteFileTouched(context.sessionId, target);
      return { ok: true, content: `What ${path.basename(verdict.path)} shows (from the vision model, ${seen.model}):\n${seen.text}` };
    }

    // The whole of a long document, read in sections; see summarize.ts. Read
    // whole when it is short enough - asking the model about a one-page file
    // in twelve rounds would only be slower.
    case "summarize_document": {
      const title = requireString(call.arguments.title);
      const target = requireString(call.arguments.path);
      const focus = requireString(call.arguments.focus) ?? "";
      let name: string;
      let text: string;
      if (target) {
        // The same reach as read_file, and the same rule about who granted it.
        const verdict = resolveForAccess(target, {
          granted: commandsArmed() && !context.unattended,
          intent: "read",
          insideWorkspace: resolveInWorkspace
        });
        if (!verdict.ok) return { ok: false, content: verdict.reason };
        if (isDocumentPath(verdict.path)) {
          const document = await readDocumentAt(verdict.path);
          if (!document.ok) return { ok: false, content: document.reason };
          text = document.text;
        } else {
          const read = readFileAt(verdict.path, maxOpenedBytes);
          if (!read.ok) return { ok: false, content: explainMiss(read.reason, target) };
          text = read.content;
        }
        name = path.basename(verdict.path);
      } else if (title) {
        const found = findDocument(context, title);
        if (!found) return { ok: false, content: describeMissingDocument(context, title) };
        name = found.title;
        text = found.body;
      } else {
        return { ok: false, content: "summarize_document needs the title of a document, or the path of a file." };
      }

      if (readableAtOnce(text)) {
        return { ok: true, content: `"${name}" is short enough to read whole. Summarize it from this:\n\n${text}` };
      }
      if (!context.generateText) {
        return { ok: false, content: "Summarizing a long document needs the local model, which is not available here." };
      }
      const summary = await summarizeLongText(text, { title: name, focus, generate: context.generateText, cancel: context.cancel });
      if (!summary.ok) return { ok: false, content: summary.reason };
      const coverage = summary.read < summary.sections
        ? `the first ${summary.read} of ${summary.sections} parts - it is longer than one summary reads, so say that the rest was not covered`
        : `all ${summary.sections} of its parts`;
      return {
        ok: true,
        content: `Notes on "${name}", made by reading ${coverage}${focus ? `, with attention to ${focus}` : ""}. `
          + "Write the summary from these notes; every name and figure in them comes from the document:\n\n"
          + summary.notes
      };
    }

    case "search_documents": {
      const query = requireString(call.arguments.query);
      if (!query) return { ok: false, content: "search_documents needs a query." };

      const matches = selectRelevantMemories(query, context.knowledge, searchLimit);
      if (matches.length === 0) {
        return { ok: false, content: `No document passage matches "${query}".` };
      }

      // The source travels with the quote. An answer built on a document should
      // be able to say which document, and it cannot if this drops the title.
      return {
        ok: true,
        content: matches
          .map((entry) => `From "${entry.memory.documentTitle}":\n${entry.memory.body}`)
          .join("\n\n")
      };
    }

    case "remember": {
      const fact = requireString(call.arguments.fact);
      if (!fact) return { ok: false, content: "remember needs a fact to save." };

      if (!context.saveMemory) {
        return { ok: false, content: "There is nowhere to save to, so nothing was saved." };
      }

      const outcome = context.saveMemory(fact);

      // "duplicate" first checked myself against context.memories with a
      // simple string match before writing, which missed cases where the
      // model's fact argument was phrased differently from the stored
      // wording even though the store's own fingerprint-based check still
      // caught it as the same fact. The store is the one place that actually
      // knows, so its answer is used instead of a second guess at this layer.
      switch (outcome) {
        case "saved":
          return { ok: true, content: `Saved: ${fact}` };
        case "duplicate":
          return { ok: true, content: `Already saved: ${fact}` };
        case "empty":
          return { ok: false, content: "The save did not go through, so nothing was stored." };
      }
    }

    case "list_memories": {
      const narrowed = narrowToCategory(call.arguments.category, context);
      if (!narrowed.ok) return narrowed;
      if (narrowed.category) {
        if (narrowed.memories.length === 0) {
          return { ok: false, content: `Nothing is filed under ${narrowed.category} yet.` };
        }
        const shown = narrowed.memories.slice(0, categoryListLimit);
        const more = narrowed.memories.length - shown.length;
        return {
          ok: true,
          content: [
            `Filed under ${narrowed.category} (${narrowed.memories.length}):`,
            ...shown.map((memory) => `- ${memory.body}`),
            ...(more > 0 ? [`(and ${more} more under ${narrowed.category}; search_memory with this category finds any of them)`] : [])
          ].join("\n")
        };
      }
      if (context.memories.length === 0) {
        return { ok: false, content: "There is nothing saved in memory yet." };
      }
      return {
        ok: true,
        content: context.memories.map((memory) => `- ${memory.body}`).join("\n")
      };
    }

    case "forget": {
      const fact = requireString(call.arguments.fact);
      if (!fact) return { ok: false, content: "forget needs the fact to remove." };
      if (!context.forgetMemory) {
        return { ok: false, content: "There is no memory to remove from, so nothing was deleted." };
      }

      // Matched against the stored wording rather than trusted as an id: the
      // model is repeating text back, and an id it invented would delete the
      // wrong memory. An unmatched request deletes nothing and says so.
      const match = findMemory(context, fact);

      if (match.kind === "several") {
        return { ok: false, content: describeSeveral(call.name, fact, match.candidates, "deleted") };
      }
      if (match.kind === "none") {
        return { ok: false, content: `Nothing saved matches "${fact}", so nothing was deleted.` };
      }
      const target = match.memory;

      const removed = context.forgetMemory(target.id);
      return removed
        ? { ok: true, content: `Deleted from memory: ${target.body}` }
        : { ok: false, content: "The delete did not go through, so nothing was removed." };
    }

    case "list_documents": {
      const documents = context.documents ?? [];
      if (documents.length === 0) {
        return { ok: false, content: "The knowledge base has no documents in it." };
      }
      return {
        ok: true,
        content: documents.map((document) => `- ${document.title}`).join("\n")
      };
    }

    case "read_document": {
      const title = requireString(call.arguments.title);
      if (!title) return { ok: false, content: "read_document needs a title." };

      const found = findDocument(context, title);
      if (!found) {
        // The available titles come back with the refusal, so the model can
        // correct itself on the next round instead of guessing again.
        return { ok: false, content: describeMissingDocument(context, title) };
      }

      // Bounded: a long document would crowd out the rest of the exchange, and
      // a shortened read has to say so. Its start and end, like a long file,
      // with the way to the middle - documents are imported PDFs now, far
      // longer than the 4,000 characters this used to stop at.
      const body = shortenToTokens(found.body, maxToolResultTokens - 50,
        "Use search_documents with a topic to find the passage about it");

      return { ok: true, content: `"${found.title}":\n${body}` };
    }

    case "write_document": {
      const title = requireString(call.arguments.title);
      const content = requireString(call.arguments.content);
      if (!title || !content) {
        return { ok: false, content: "write_document needs both a title and content." };
      }

      // Same check as the missing-document refusal, applied before a write
      // instead of after a miss. Without it, a request naming a real file —
      // "update test.txt" — that the model routes to the wrong tool family
      // does not fail loudly; it quietly creates a same-named document while
      // the file itself is never touched, and the reply claims the file
      // changed. Refusing here is the one place that can still stop it,
      // since write_document does not check for an existing document first.
      if (readWorkspaceFile(title).ok) {
        return {
          ok: false,
          content: `"${title}" is a real file in the workspace, not a knowledge document. Use `
            + "write_file to change it, or read_file to see what it currently contains."
        };
      }
      // The same mistake for a file outside the workspace, when this turn is
      // about one: "add a line to the end of it" ended as a knowledge
      // document called notes.txt with the new line in it, and the file
      // itself untouched.
      if (context.impliedFile && impliedFileFor(context.impliedFile, title) === context.impliedFile) {
        return {
          ok: false,
          content: `"${title}" is the file ${context.impliedFile}, not a knowledge document. `
            + "Use edit_file with append to add to it, or write_file to replace it."
        };
      }

      if (!context.saveDocument) {
        return { ok: false, content: "There is nowhere to save documents, so nothing was written." };
      }

      // A title that exists is changed, never doubled. A session ended up
      // with two documents called "Deploy Steps" - one from the save, one
      // from a repeat of it - and every later read quoted both.
      const wanted = title.trim().toLowerCase();
      const existing = (context.documents ?? []).find((document) => document.title.trim().toLowerCase() === wanted);
      if (existing) {
        return {
          ok: false,
          content: `A document called "${existing.title}" already exists, so nothing was written. To add to it `
            + "call update_document with append; to change part of it pass old_text and new_text; or save "
            + "under a different title."
        };
      }

      const saved = context.saveDocument(title, content);
      return saved
        ? { ok: true, content: `Saved the document "${title}".` }
        : { ok: false, content: `"${title}" could not be saved, so nothing was written.` };
    }

    case "calculate": {
      const expression = requireString(call.arguments.expression);
      if (!expression) return { ok: false, content: "calculate needs an expression." };

      const result = evaluateArithmetic(expression);
      return result.ok
        ? { ok: true, content: `${expression} = ${formatNumber(result.value)}` }
        : { ok: false, content: result.reason };
    }

    case "plan_app": {
      const description = requireString(call.arguments.description);
      if (!description) return { ok: false, content: "plan_app needs a description." };

      const spec = planProject(description);
      if (spec.entities.length === 0) {
        return { ok: false, content: "That description does not name anything to store yet." };
      }

      const entities = spec.entities
        .map((entity) => `- ${entity.label}: ${entity.fields.map((field) => `${field.name} (${field.type})`).join(", ")}`)
        .join("\n");

      return {
        ok: true,
        content: `"${spec.title}" would hold:\n${entities}\n\n`
          + "The user can build this from the Build screen."
      };
    }
    case "update_document": {
      const title = requireString(call.arguments.title);
      if (!title) return { ok: false, content: "update_document needs the document's title." };
      if (!context.updateDocument) {
        return { ok: false, content: "There is nowhere to save documents, so nothing was changed." };
      }

      // Deliberately does not create on a miss. A model that misremembers a
      // title would otherwise silently make a second document instead of
      // editing the one the user meant.
      const found = findDocument(context, title);
      if (!found) {
        return { ok: false, content: describeMissingDocument(context, title) };
      }

      // Three ways to change a document, and whole replacement is the one
      // that has to be asked for by name. This tool used to take only the
      // full new text: asked to add "then clear the cache" to the end of a
      // note, the model did not read the note first and sent a body it made
      // up - "1. Build the project 2. Run tests 3. Deploy to server 4. Then
      // clear the cache" - and the user's actual steps were gone. Appending
      // and passage edits cannot lose what is there; a replacement without
      // the flag is refused with the current text, so the model can do the
      // append it meant.
      const addition = requireString(call.arguments.append);
      const oldText = requireString(call.arguments.old_text);
      const newText = typeof call.arguments.new_text === "string" ? call.arguments.new_text : null;
      const content = requireString(call.arguments.content);
      const replaceEverything = call.arguments.replace_everything === true;

      let next: string;
      let did: string;
      if (addition) {
        const current = found.body.trimEnd();
        next = current ? `${current}\n${addition}` : addition;
        did = `Added to the end of "${found.title}".`;
      } else if (oldText !== null) {
        if (newText === null) return { ok: false, content: "update_document needs new_text alongside old_text." };
        if (!found.body.includes(oldText)) {
          return {
            ok: false,
            content: `"${found.title}" does not contain that old_text, so nothing was changed. Its current text is:\n${found.body}`
          };
        }
        next = found.body.replace(oldText, newText);
        did = `Changed a passage in "${found.title}".`;
      } else if (content) {
        if (!replaceEverything && found.body.trim().length > 0) {
          return {
            ok: false,
            content: `Nothing was changed: content would replace the whole of "${found.title}", whose current text is:\n`
              + `${found.body}\n\nTo add to it, call update_document with append. To change part of it, pass old_text `
              + "and new_text. To discard all of it and start over, pass replace_everything: true."
          };
        }
        next = content;
        did = `Replaced the contents of "${found.title}".`;
      } else {
        return {
          ok: false,
          content: "update_document needs append, or old_text with new_text, or content with replace_everything: true."
        };
      }

      const updated = context.updateDocument(found.id, next);
      return updated
        ? { ok: true, content: did }
        : { ok: false, content: `"${found.title}" could not be changed, so nothing was written.` };
    }

    case "delete_document": {
      const title = requireString(call.arguments.title);
      if (!title) return { ok: false, content: "delete_document needs a title." };
      if (!context.deleteDocument) {
        return { ok: false, content: "There is no knowledge base to delete from, so nothing was removed." };
      }

      const found = findDocument(context, title);
      if (!found) {
        return { ok: false, content: describeMissingDocument(context, title) };
      }

      const deleted = context.deleteDocument(found.id);
      return deleted
        ? { ok: true, content: `Deleted the document "${found.title}".` }
        : { ok: false, content: `"${found.title}" could not be deleted, so nothing was removed.` };
    }

    case "pin_memory": {
      const fact = requireString(call.arguments.fact);
      if (!fact) return { ok: false, content: "pin_memory needs the fact to mark." };
      if (!context.pinMemory) {
        return { ok: false, content: "There is no memory to change, so nothing was marked." };
      }

      // Absent means pin. Unpinning is the rarer request and is always stated.
      const pinned = call.arguments.pinned !== false;

      const match = findMemory(context, fact);
      if (match.kind === "several") {
        return { ok: false, content: describeSeveral(call.name, fact, match.candidates, "marked") };
      }
      if (match.kind === "none") {
        return { ok: false, content: `Nothing saved matches "${fact}", so nothing was marked.` };
      }
      const target = match.memory;

      const changed = context.pinMemory(target.id, pinned);
      if (!changed) {
        return { ok: false, content: "That could not be changed, so nothing was marked." };
      }

      return {
        ok: true,
        content: pinned
          ? `Marked as important: ${target.body}`
          : `No longer marked as important: ${target.body}`
      };
    }

    case "search_conversation": {
      const query = requireString(call.arguments.query);
      if (!query) return { ok: false, content: "search_conversation needs a query." };

      // The saved conversations when there are any - every turn of this one and of earlier ones -
      // else the few messages the request carried. The question being asked now is not an answer to itself.
      const asking = (context.request ?? "").trim();
      const saved = (context.pastConversations?.() ?? []).flatMap((conversation) => conversation.turns
        .filter((turn) => turn.content.trim() !== asking)
        .map((turn, index) => ({
          id: `${conversation.id}-${index}`,
          title: `${turn.role === "user" ? "the user said" : "you said"} (in "${conversation.title}", ${turn.createdAt.slice(0, 10)})`,
          body: turn.content,
          pinned: false,
          createdAt: turn.createdAt
        })));
      const turns = context.conversation ?? [];
      if (saved.length === 0 && turns.length === 0) {
        return { ok: false, content: "Nothing has been said before this." };
      }

      // Scored with the same relevance code as everything else, so a search of
      // the transcript behaves like a search of memory rather than like a
      // separate, differently-behaved feature.
      const scorable = saved.length > 0 ? saved : turns.map((turn, index) => ({
        id: `turn-${index}`,
        title: turn.role === "user" ? "the user said" : "you said",
        body: turn.content,
        pinned: false,
        createdAt: new Date(index).toISOString()
      }));

      const matches = selectRelevantMemories(query, scorable, saved.length > 0 ? 5 : searchLimit);
      if (matches.length === 0) {
        return { ok: false, content: `Nothing said before matches "${query}".` };
      }

      return {
        ok: true,
        content: matches
          .map((entry) => `${entry.memory.title}: ${entry.memory.body}`)
          .join("\n\n")
      };
    }

    case "shift_time": {
      const time = requireString(call.arguments.time);
      if (!time) return { ok: false, content: "shift_time needs a starting clock time, like 3pm or 15:00." };
      const hours = call.arguments.hours === undefined || call.arguments.hours === "" ? 0 : Number(call.arguments.hours);
      const minutes = call.arguments.minutes === undefined || call.arguments.minutes === "" ? 0 : Number(call.arguments.minutes);
      const result = shiftClock(time, hours, minutes);
      return result.ok ? { ok: true, content: result.value } : { ok: false, content: result.reason };
    }

    case "days_between": {
      const from = requireString(call.arguments.from);
      const to = requireString(call.arguments.to);
      if (!from || !to) return { ok: false, content: "days_between needs two dates." };

      const result = describeDifference(from, to, (context.now ?? (() => new Date()))());
      return result.ok
        ? { ok: true, content: result.value }
        : { ok: false, content: result.reason };
    }

    case "shift_date": {
      // "10 days from today" gives the offset but no start date; today is the
      // start. Left to fail, the model invented a date (10 days out landed on
      // the wrong day). parseDate resolves "today" against context.now.
      const from = requireString(call.arguments.from) ?? "today";

      const days = typeof call.arguments.days === "number"
        ? call.arguments.days
        : Number(call.arguments.days);
      // Says what the tool is for, so a model that reached for it with "2
      // hours 30 minutes" answers the question itself instead of giving up.
      if (!Number.isFinite(days)) {
        return {
          ok: false,
          content: "shift_date moves a date by a whole number of days, and days was not a number. "
            + "For hours and minutes, work the time out yourself and answer."
        };
      }

      const result = shiftDate(from, days, (context.now ?? (() => new Date()))());
      return result.ok
        ? { ok: true, content: result.value }
        : { ok: false, content: result.reason };
    }

    case "change_app": {
      const change = requireString(call.arguments.change);
      if (!change) return { ok: false, content: "change_app needs the change, in words." };
      const project = requireString(call.arguments.project)?.replace(/[\\/]+$/, "") ?? activeProject(context.sessionId);
      if (!project) {
        return {
          ok: false,
          content: "change_app needs to know which app: none has been built or worked on in this session. "
            + "Pass project with its folder name in the workspace."
        };
      }

      // The manifest first; the README's first paragraph for apps built
      // before the manifest existed.
      const manifest = readAppManifest(project);
      const readme = readWorkspaceFile(`${project}/README.md`);
      const original = manifest?.request ?? (readme.ok ? originalRequestFrom(readme.content) : null);
      if (!original) {
        return {
          ok: false,
          content: `${project} was not built by build_app - nothing in it carries the description it was built from - `
            + "so it cannot be rebuilt from one. Change its files with edit_file instead."
        };
      }
      const earlier = manifest?.changes ?? (readme.ok ? changesFrom(readme.content) : []);
      const title = (manifest?.title || (readme.ok ? titleFrom(readme.content) : null)) ?? undefined;

      const amended = amendProject(original, earlier, change, title);
      if (!amended) {
        return {
          ok: false,
          content: `I could not map "${change}" onto the app's plan, so nothing was changed. change_app can add or `
            + "remove a field (\"add a notes text field\", \"remove the species field\") or add a feature (dashboard, "
            + "calendar, board, search, status, priority, due dates). For anything else, change the files with edit_file."
        };
      }

      const { sessionId } = context;
      recordEvent(sessionId, "plan", `Changing "${amended.spec.title}"`, "ok", amended.changes.join("; "));

      // The README carries the whole change list, so the next change starts
      // from all of them. data/ is not among the generated files and is left
      // exactly as it is: the records are the user's.
      const files = generateProject(amended.spec).map((file) =>
        file.path === "README.md" ? { ...file, content: withChanges(file.content, [...earlier, change]) } : file);
      const writing = beginEvent(sessionId, "write", `Rewriting ${files.length} files`);
      let count = 0;
      for (const file of files) {
        const result = writeWorkspaceFile(`${project}/${file.path}`, file.content);
        if (!result.ok) {
          endEvent(sessionId, writing, "failed", `${result.reason} ${count} of ${files.length} files were written.`);
          return { ok: false, content: `Could not finish the change: ${result.reason} The app may be half-written; run change_app again.` };
        }
        count += 1;
      }
      endEvent(sessionId, writing, "ok", `${count} files`, `${project}/`);
      writeAppManifest(project, { request: original, title: amended.spec.title, changes: [...earlier, change] });
      noteProjectTouched(sessionId, `${project}/server.js`);

      enterStage(sessionId, "verifying");
      const verifying = beginEvent(sessionId, "verify", "Running its own checks");
      // The app's own templates wrote these files.
      const verification = await verifyBuiltProject(project, true);
      endEvent(
        sessionId,
        verifying,
        !verification.ran ? "skipped" : verification.passed ? "ok" : "failed",
        verification.ran ? verification.output : verification.reason
      );

      const did = amended.changes.join("; ");
      const runLine = `The user can run it with: cd ${project} && npm start (do not start it here).`;
      if (!verification.ran) {
        return { ok: true, content: `Changed "${amended.spec.title}" (${project}/): ${did}. Could not verify it automatically: ${verification.reason}\n\n${runLine}` };
      }
      if (!verification.passed) {
        return { ok: false, content: `Changed "${amended.spec.title}" (${project}/): ${did} - but its own checks FAILED:\n${verification.output}` };
      }
      const liveLine = await launchLine(context, project);
      return { ok: true, content: `Changed "${amended.spec.title}" (${project}/): ${did}. Verified: ${verification.output}\n\n${liveLine ?? runLine}` };
    }

    case "build_app": {
      const description = requireString(call.arguments.description);
      if (!description) return { ok: false, content: "build_app needs a description." };

      const spec = titledFromRequest(planProject(description), context.request);

      // A script, a bot, an extension or a mod is not a web app: its files are written, and said to be untested.
      if (makeKindOf(context.request ?? description) === "code-project") {
        return writeCodeProject(description, spec.title, context);
      }

      // Which of the two templates this is, or neither.
      //
      // It used to be neither question nor choice: every request became a
      // records app, because entity extraction always finds a noun. "A snake
      // game" became a REST API storing `game` records and passed its own
      // smoke checks doing it. The template never fails at being a template,
      // which is exactly why nothing reported the app was wrong.
      const namedFields = spec.entities.some((entity) =>
        entity.fields.some((field) => !["title", "description"].includes(field.name)));
      // Classified from what the user asked for, then from the description.
      //
      // Same root cause as the title above: `description` is the model's
      // paraphrase, and a paraphrase loses the word that decides the shape.
      // "build me a calculator" arrived as "performs basic arithmetic
      // operations like addition" - which names no calculator, so it was not
      // classified as one, and a request that stores nothing was sent down the
      // path that builds a store.
      //
      // The request cannot simply win, though: "authored" is the fallback the
      // classifier returns when it recognises nothing, and a short request
      // ("build me a plant diary") lands there while the model's fuller
      // description names the tracker and the fields outright. So the specific
      // answer wins wherever it comes from, and only a request that actually
      // decides something overrules the description.
      const askedFor = context.request?.trim();
      const fromRequest = askedFor ? classifyRequest(askedFor, namedFields) : "authored";
      // A site asked for stays one to be written, whatever the description's words suggest.
      const archetype = fromRequest !== "authored" || (askedFor && asksForASite(askedFor))
        ? fromRequest
        : classifyRequest(description, namedFields);

      let files: AuthoredFile[];
      let folder: string;
      // Code the model wrote runs only when that has been allowed.
      const mayRunWritten = commandsArmed() && !context.unattended;
      /** What pressing a written page's buttons found: nothing, its faults, or null when not tried. */
      let tried: string[] | null = null;
      /** Served and checked by the app's own code, with only the page written by the model. */
      let isSite = false;
      /** What was asked for and is not on a written page, said with the result. */
      let leftOut = "";

      if (archetype === "authored") {
        if (!context.authorApp) {
          return {
            ok: false,
            content: "That is not a records app or a calculator, so it needs the local model to write it "
              + "- and no model is available. Start the model and ask again."
          };
        }

        if (askedFor && (asksForASite(askedFor) || fitsOnOnePage(askedFor))) {
          // The model writes the page; what serves and checks it is the app's own (sitePage.ts).
          let best: { html: string; missing: string[]; faults: string[] | null } | null = null;
          let lastFault = "";
          const wrongWith = (page: { missing: string[]; faults: string[] | null }) => page.missing.length + (page.faults?.length ?? 0);
          for (let attempt = 1; attempt <= 3 && (!best || wrongWith(best) > 0); attempt += 1) {
            const tryEvent = beginEvent(context.sessionId, "create", `Writing the ${asksForASite(askedFor) ? "page" : "app"}${attempt > 1 ? ` (attempt ${attempt})` : ""}`);
            const authored = await context.authorApp(pagePrompt(askedFor, best?.missing, best?.faults ?? []), context.cancel);
            const html = authored.ok ? pageFrom(authored.text) : null;
            if (!html) {
              lastFault = authored.ok ? "the reply held no whole page" : authored.reason;
              endEvent(context.sessionId, tryEvent, "failed", lastFault);
              if (context.cancel?.aborted) return { ok: false, content: `${stoppedBeforeFinishing} Nothing was written.` };
              continue;
            }
            const missing = missingFromPage(askedFor, html);
            const faults = await tryButtons(siteFiles(spec.title, html), mayRunWritten, namedControls(askedFor));
            const page = { html, missing, faults };
            endEvent(context.sessionId, tryEvent, "ok",
              [missing.length > 0 ? `left out ${missing.join(", ")}` : "", ...(faults ?? [])].filter(Boolean).join("; ") || "one page");
            if (!best || wrongWith(page) < wrongWith(best)) best = page;
          }
          if (!best) {
            return { ok: false, content: `I could not write that ${asksForASite(askedFor) ? "page" : "app"}. 3 attempts were made and the last failed because ${lastFault}. Nothing was written.` };
          }
          tried = best.faults;
          isSite = true;
          if (best.missing.length > 0) leftOut = `\n\nI could not get these onto the page: ${best.missing.join(", ")}. Ask me to add them.`;
          files = withOwnCheck(siteFiles(spec.title, best.html));
          // A new folder each time: a site asked for again never writes over the first.
          const name = slugify(spec.title, "site", 60);
          folder = name;
          for (let n = 2; existsSync(resolveInWorkspace(folder) ?? ""); n += 1) folder = `${name}-${n}`;
        } else {
          // Tried more than once, because the generation is genuinely random.
          //
          // Measured over three runs of the same request: one reply could not be
          // parsed, one produced files that did not run, and one produced a
          // working game. One attempt would therefore fail most of the time on a
          // request the model is perfectly capable of. Each attempt is recorded,
          // so a build that took three goes says so rather than looking clean.
          const attempts = 3;
          let authoredFiles: AuthoredFile[] | null = null;
          let lastFault = "";
          // The one whose buttons did best, in case none of the three is right.
          let pressed: { files: AuthoredFile[]; faults: string[] } | null = null;

          for (let attempt = 1; attempt <= attempts && !authoredFiles; attempt += 1) {
            const tryEvent = beginEvent(context.sessionId, "create",
              `Writing the app${attempt > 1 ? ` (attempt ${attempt})` : ""}`);

            const authored = await context.authorApp(authorPrompt(description)
              + (pressed ? `\n\nYour last version did not work: ${pressed.faults.join("; ")}. Fix that.` : ""), context.cancel);
            if (!authored.ok) {
              lastFault = authored.reason;
              endEvent(context.sessionId, tryEvent, "failed", lastFault);
              // Stopped, not failed: not tried again. The next attempt would be
              // stopped before it began, and still be logged as one that was made.
              if (context.cancel?.aborted) return { ok: false, content: `${stoppedBeforeFinishing} Nothing was written.` };
              continue;
            }

            const parsed = parseAuthoredFiles(authored.text);
            if (!parsed.ok) {
              lastFault = parsed.reason;
              endEvent(context.sessionId, tryEvent, "failed", lastFault);
              continue;
            }

            // Compiled, never run: generated code has not earned the right to
            // execute, and the machine-access switch that governs running things
            // is off by default. This catches the breakage that is detectable
            // without running - a file that does not parse, and the server that
            // exits the moment it starts.
            const written = withOwnCheck(parsed.files);
            const fault = findAppFault(written);
            if (fault) {
              lastFault = fault;
              endEvent(context.sessionId, tryEvent, "failed", lastFault);
              continue;
            }

            const faults = await tryButtons(written, mayRunWritten, namedControls(askedFor || description));
            if (faults && faults.length > 0) {
              lastFault = faults.join("; ");
              endEvent(context.sessionId, tryEvent, "failed", lastFault);
              if (!pressed || faults.length < pressed.faults.length) pressed = { files: written, faults };
              continue;
            }

            authoredFiles = written;
            tried = faults;
            endEvent(context.sessionId, tryEvent, "ok", `${written.length} files`);
          }

          if (!authoredFiles && pressed) {
            authoredFiles = pressed.files;
            tried = pressed.faults;
          }

          if (!authoredFiles) {
            return {
              ok: false,
              content: `I could not write that app. ${attempts} attempts were made and the last failed because `
                + `${lastFault}. Nothing was written.`
            };
          }

          files = authoredFiles;
          folder = slugify(spec.title, "app", 60);
        }
      } else {
        // A calculator has nothing to store by design — spec.entities is
        // empty on purpose, not because nothing was understood. Caught live:
        // this check predates the calculator archetype and does not know
        // about it, so it was rejecting every calculator request on exactly
        // the condition that is normal for one.
        if (archetype !== "calculator" && spec.entities.length === 0) {
          return { ok: false, content: "That description does not name anything to store, so there is nothing to build yet." };
        }

        folder = slugify(spec.title, "app", 60);
        files = generateProject(archetype === "calculator" ? { ...spec, kind: "calculator" } : spec);
      }

      // Recorded as it happens, not described in advance. Each event is
      // written by the code that does the thing, at the moment it does it, so
      // the trace cannot claim a step that did not run.
      const { sessionId } = context;
      recordEvent(sessionId, "plan", `Planned "${spec.title}"`, "ok",
        `${files.length} files, ${spec.entities.length} record type${spec.entities.length === 1 ? "" : "s"}`);

      // Every file is written before anything is reported. A partial write that
      // announced success would leave the user with an app that does not run
      // and a message saying it does.
      const writing = beginEvent(sessionId, "write", `Writing ${files.length} files`);
      const written: string[] = [];
      for (const file of files) {
        const result = writeWorkspaceFile(`${folder}/${file.path}`, file.content);
        if (!result.ok) {
          // The count is what actually landed before it stopped, not the total
          // it set out to write.
          endEvent(sessionId, writing, "failed",
            `${result.reason} ${written.length} of ${files.length} files were written.`);
          return {
            ok: false,
            content: `Could not finish building: ${result.reason} Nothing was reported as built.`
          };
        }
        written.push(result.path);
      }
      endEvent(sessionId, writing, "ok", `${written.length} files`, `${folder}/`);

      // Written is not the same as working. Every generated project ships its
      // own smoke test with zero dependencies, so it can be run immediately
      // rather than trusted, rather than merely reported as built. Reporting
      // outcomes rather than intentions is the rule everywhere else in this
      // file; a build is the one action where skipping it is easiest to miss.
      // Verifying is a stage of its own, entered where verification really
      // begins — not announced when the build was requested.
      enterStage(sessionId, "verifying");
      const verifying = beginEvent(sessionId, "verify", "Running its own checks");
      // A template's checks are the app's own code; a model-written app's are the model's.
      const verification = await verifyBuiltProject(folder, archetype !== "authored" || isSite || mayRunWritten);
      // No install step, because there is nothing to install.
      //
      // This said "npm install && npm start" for every build, and the generated
      // package.json has no dependencies field at all - that is the entire
      // point of these projects, and findForeignImport now enforces it. So the
      // instruction was telling you to run a command that does nothing, while
      // implying the app needs fetching something before it will start. On a
      // machine that is offline, or where npm is having a bad day, it would
      // fail and make a working app look broken.
      const runLine = "The user can run it with: cd " + folder + " && npm start (do not start it here).";

      // Three outcomes, kept distinct. "Could not check" is not "passed", and
      // reporting it as either would be the kind of quiet rounding-up this
      // whole trace exists to make impossible.
      endEvent(
        sessionId,
        verifying,
        !verification.ran ? "skipped" : verification.passed ? "ok" : "failed",
        verification.ran ? verification.output : verification.reason
      );

      if (!verification.ran) {
        return {
          ok: true,
          content: "Built \"" + spec.title + "\" in the workspace at " + folder + "/ with "
            + written.length + " files. Could not verify it automatically: " + verification.reason
            + "\n\n" + runLine
        };
      }

      if (!verification.passed) {
        return {
          ok: false,
          content: "Built \"" + spec.title + "\" at " + folder + "/, but it failed its own checks "
            + "and is not working:\n" + verification.output
            + "\n\nThe files are on disk but the app should not be reported as done."
        };
      }

      // A build you just asked for is the project you are working in.
      noteProjectTouched(context.sessionId, folder);
      if (tried && tried.length > 0) {
        return {
          ok: false,
          content: `Wrote "${spec.title}" at ${folder}/, but it is not working yet. I tried it:\n`
            + tried.map((fault) => `- ${fault}`).join("\n") + `\n\nAsk me to fix that.${leftOut}`
        };
      }
      // What it was built from, for change_app. The user's own words when
      // they were given; the model's description otherwise.
      if (archetype !== "authored") {
        writeAppManifest(folder, { request: askedFor || description, title: spec.title, changes: [] });
      }

      const built = archetype === "authored"
        ? "Built \"" + spec.title + "\" in the workspace at " + folder + "/ with "
          + written.length + " files. " + (tried
            ? "The page loads and its buttons respond. I have not checked that what they show is right, so use it and tell me what is wrong."
            : "The page loads. I have not tried what it does, so use it and tell me what is wrong.")
        : "Built \"" + spec.title + "\" in the workspace at " + folder + "/ with "
          + written.length + " files, and verified it: " + verifiedDetail(verification.output);
      const liveLine = await launchLine(context, folder);
      const where = wantsAnInstalledApp(context.request ?? "")
        ? "\n\nThis is an app that runs in a web browser on this PC, not an installed phone or desktop app."
        : "";
      return { ok: true, content: `${built}${where}${leftOut}\n\n${liveLine ?? runLine}` };
    }

    case "run_app": {
      // An Unreal game is not a web app: it is built and opened in a window of its own (unrealProject.ts).
      const game = unrealFolderFor(requireString(call.arguments.project) ?? activeProject(context.sessionId) ?? null);
      if (game) {
        if (context.unattended) return { ok: false, content: "A scheduled run does not open games. Nothing was started." };
        const opened = await openUnrealGame(game.dir);
        if (!opened.ok) return { ok: false, content: `${game.project} was not opened: ${opened.reason}` };
        noteProjectTouched(context.sessionId, `${game.project}/${game.project}.uproject`);
        return {
          ok: true,
          content: (opened.alreadyOpen ? `${game.project} is already open.`
            : opened.loading ? `${game.project} is starting in its own window. It is still loading, which can take a few minutes the first time.`
              : `${game.project} is open in its own window.`)
            + (opened.note ? ` ${opened.note}` : "")
        };
      }
      const asked = appTheUserNamed(builtAppNames(context), requireString(call.arguments.project)?.replace(/[\\/]+$/, "") ?? null, context.request)
        ?? activeProject(context.sessionId);
      if (!asked) {
        return {
          ok: false,
          content: "run_app needs to know which app: none has been built or worked on in this session. Pass project with its folder name."
        };
      }
      if (!context.launchApp) {
        return { ok: false, content: "Apps cannot be launched here." };
      }
      // A built app referred to loosely ("run the todo app") resolves to its
      // folder — running or stopped — so a stopped app starts by name; anything
      // unmatched is passed through for launchApp to find on disk.
      const project = resolveBuiltProject(context, asked);
      const started = await context.launchApp(project);
      if (!started.ok) {
        return { ok: false, content: `Could not start ${project}: ${started.reason}` };
      }
      noteProjectTouched(context.sessionId, `${project}/server.js`);
      const was = started.alreadyRunning ? "was already running" : "is now running";
      return { ok: true, content: `"${project}" ${was} at ${started.app.url} - open that to use it.` };
    }

    case "run_tests": {
      const target = testTarget(call, context);
      if (!target.ok) return { ok: false, content: target.content };
      // Approved for one command: if the project's test command is not that one now, nothing runs.
      const approved = requireString(call.arguments.command);
      if (approved && approved !== target.command.label) {
        return {
          ok: false,
          content: `Nothing was run: the tests in ${target.project} would now run \`${target.command.label}\`, not the \`${approved}\` that was approved. Ask again to see the new command.`
        };
      }
      const approvedScript = String(call.arguments.script ?? "");
      if (target.command.kind === "npm" && approvedScript && approvedScript !== testScripts(target.dir)) {
        return {
          ok: false,
          content: `Nothing was run: what \`npm test\` runs in ${target.project} has changed since it was approved. Ask again to see it.`
        };
      }
      noteProjectTouched(context.sessionId, `${target.project}/package.json`);
      const run = await runProjectTests(target.dir, target.command);
      return describeTestRun(target.project, target.command, run);
    }

    case "audit_dependencies": {
      const folder = projectFolderFor(call, context, {
        unnamed: "audit_dependencies needs project: the folder in the workspace whose packages to check. Nothing was checked.",
        nothingThere: (project) => `There is no project folder called "${project}" in the workspace, so nothing was checked.`
      });
      if (!folder.ok) return folder;
      const auditable = auditableProject(folder.dir);
      if (!auditable.ok) return { ok: false, content: `The packages in ${folder.project} could not be checked: ${auditable.reason}.` };
      const { report, seconds } = await runDependencyAudit(folder.dir);
      return describeAudit(folder.project, report, seconds);
    }

    case "stop_app": {
      const asked = appTheUserNamed(runningAppNames(context), requireString(call.arguments.project)?.replace(/[\\/]+$/, "") ?? null, context.request);
      if (!asked) return { ok: false, content: "stop_app needs the app's folder name." };
      const openGame = unrealFolderFor(requireString(call.arguments.project));
      if (openGame && stopUnrealGame(openGame.dir)) return { ok: true, content: `Closed ${openGame.project}.` };
      if (!context.stopApp) return { ok: false, content: "Apps cannot be stopped here." };
      // "stop the todo app" rarely names the folder verbatim; resolve it against
      // what is actually running so the stop lands instead of missing silently.
      const project = resolveRunningProject(context, asked);
      const stopped = context.stopApp(project);
      if (stopped) return { ok: true, content: `Stopped "${project}".` };
      const running = (context.runningApps?.() ?? []).map((app) => app.project);
      return {
        ok: false,
        content: running.length > 0
          ? `"${asked}" was not running. Running now: ${running.join(", ")}.`
          : `"${asked}" was not running. No apps are running.`
      };
    }

    case "make_video": {
      const description = requireString(call.arguments.description);
      if (!description) return { ok: false, content: "make_video needs a description." };

      if (!context.authorApp) {
        return {
          ok: false,
          content: "Writing a video script needs the local model, and no model is available. "
            + "Start the model and ask again."
        };
      }

      const { sessionId } = context;
      const attempts = 3;
      let script: VideoScript | null = null;
      let lastFault = "";

      for (let attempt = 1; attempt <= attempts && !script; attempt += 1) {
        const scriptEvent = beginEvent(sessionId, "create",
          `Writing the video script${attempt > 1 ? ` (attempt ${attempt})` : ""}`);

        const authored = await context.authorApp(videoScriptPrompt(description), context.cancel);
        if (!authored.ok) {
          lastFault = authored.reason;
          endEvent(sessionId, scriptEvent, "failed", lastFault);
          // Stopped: not tried again, as for build_app.
          if (context.cancel?.aborted) return { ok: false, content: `${stoppedBeforeFinishing} Nothing was rendered.` };
          continue;
        }

        const parsed = parseVideoScript(authored.text);
        if (!parsed.ok) {
          lastFault = parsed.reason;
          endEvent(sessionId, scriptEvent, "failed", lastFault);
          continue;
        }

        const fault = findScriptFault(parsed.script);
        if (fault) {
          lastFault = fault;
          endEvent(sessionId, scriptEvent, "failed", lastFault);
          continue;
        }

        script = parsed.script;
        endEvent(sessionId, scriptEvent, "ok", `${parsed.script.scenes.length} scenes`);
      }

      if (!script) {
        return {
          ok: false,
          content: `I could not write a usable script for that video. ${attempts} attempts were `
            + `made and the last failed because ${lastFault}. Nothing was rendered.`
        };
      }

      const folder = slugify(script.title, "video", 60);
      const renderEvent = beginEvent(sessionId, "create", `Rendering "${script.title}"`);
      const rendered = await renderVideo(script, {
        folder,
        onProgress: (message) => recordEvent(sessionId, "create", message, "ok")
      });

      if (!rendered.ok) {
        endEvent(sessionId, renderEvent, "failed", rendered.reason);
        return {
          ok: false,
          content: `The script was written but the render failed: ${rendered.reason} Nothing was reported as built.`
        };
      }

      endEvent(sessionId, renderEvent, "ok", `${rendered.frames} frames, ${rendered.seconds}s`, rendered.path);
      noteProjectTouched(context.sessionId, folder);

      return {
        ok: true,
        content: `Rendered "${script.title}" to the workspace at ${rendered.path} - ${rendered.seconds}s, `
          + `${rendered.frames} frames, ${script.scenes.length} scene${script.scenes.length === 1 ? "" : "s"}.`
      };
    }

    case "make_music_video": {
      const song = requireString(call.arguments.song);
      if (!song) return { ok: false, content: "make_music_video needs the song's path in the workspace." };
      const preview = call.arguments.preview === true || call.arguments.preview === "true";
      const parsed = parseMusicVideoRequest({
        audio: song,
        title: requireString(call.arguments.title) ?? undefined,
        artist: requireString(call.arguments.artist) ?? undefined,
        lyrics: requireString(call.arguments.lyrics) ?? undefined,
        previewSeconds: preview ? 20 : undefined
      });
      if (!parsed.ok) return { ok: false, content: parsed.message };
      const impossible = whyNotMusicVideo(parsed.request);
      if (impossible) return { ok: false, content: impossible };
      const started = startMusicVideo(parsed.request);
      if (!started.ok) return { ok: false, content: started.reason };
      // The video does not exist yet, and the model must not say it does.
      return {
        ok: true,
        content: `Started making a music video from ${song}${preview ? ", a 20-second preview" : ""}. It is NOT finished: it takes about a minute or two for each minute of the song, `
          + "drawn on this PC's processor in the background, and the Music video screen shows how far it has got. Tell the user it has started, not that it is made, "
          + "and do not give a path to a video that does not exist yet; music_video_status says when it is done."
      };
    }

    case "music_video_status":
      return { ok: true, content: describeMusicVideos(musicVideoStatus(), listMusicVideos().slice(0, 5)) };

    case "list_files": {
      const directory = typeof call.arguments.directory === "string" && call.arguments.directory.trim()
        ? call.arguments.directory.trim()
        : ".";

      // Anywhere on the disk once machine access is granted, as read_file and
      // write_file already are. Without this the assistant could open and edit
      // a file in a project but not see what was in the folder - able to work
      // on a codebase only if told every filename in advance.
      const verdict = resolveForAccess(directory, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: verdict.reason };

      const inWorkspace = resolveInWorkspace(directory) === verdict.path;
      const entries = inWorkspace ? listWorkspace(directory) : listDirectoryAt(verdict.path);

      // The workspace listing answers a missing folder with no entries, the same as an empty one.
      if (entries === null || (entries.length === 0 && !existsSync(verdict.path))) {
        // Said with where a folder of that name is, so a wrong path is corrected instead of reported as not there.
        const named = searchFiles(resolveInWorkspace(".")!, path.basename(directory.replace(/[\\/]+$/, "")), null);
        const folders = named.kind === "ok" ? named.names.filter((name) => name.endsWith(path.sep)).slice(0, 5) : [];
        const there = folders.length > 0 ? ` A folder by that name is here: ${folders.join(", ")}` : "";
        return { ok: false, content: `There is no folder at ${directory}.${there}` };
      }
      if (entries.length === 0) {
        // Read, and nothing in it: that is an answer, not a failed step.
        return { ok: true, content: inWorkspace && directory === "." ? "The workspace is empty." : `${directory} is empty.` };
      }

      // The folder's own entries, folders first, unless the deep listing was
      // asked for. Asked for the top-level folders of a repository, the old
      // recursive, newest-first listing answered with apps/api/data/tasks.json
      // and its neighbours - two hundred files from wherever the last write
      // happened, and not one folder name.
      const deep = call.arguments.recursive === true || call.arguments.recursive === "true";
      // Workspace listings are relative to the workspace root, not to the
      // folder asked about, so the asked-about folder's own prefix is what
      // depth is counted from.
      const prefix = inWorkspace && directory !== "." ? directory.replace(/^[.\\/]+/, "").replace(/[\\/]+$/, "") : "";
      const relativeTo = (entryPath: string) =>
        prefix && (entryPath.startsWith(`${prefix}/`) || entryPath.startsWith(`${prefix}\\`)) ? entryPath.slice(prefix.length + 1) : entryPath;
      const depthOf = (entryPath: string) => relativeTo(entryPath).split(/[\\/]/).length;
      const byName = (left: { path: string }, right: { path: string }) => left.path.localeCompare(right.path);
      const top = entries.filter((entry) => depthOf(entry.path) === 1);
      // Alphabetical at the top level, the way a directory listing reads;
      // the deep listing keeps newest first, which is what it is for.
      const chosen = deep || top.length === 0 ? entries : [...top].sort(byName);
      const folders = chosen.filter((entry) => entry.directory);
      const files = chosen.filter((entry) => !entry.directory);
      const shown = files.slice(0, 200);
      const folderLines = folders.map((entry) => {
        const inside = entries.filter((child) => child.path.startsWith(`${entry.path}/`) || child.path.startsWith(`${entry.path}\\`)).length;
        return `- ${entry.path}/${inside > 0 ? ` (${inside} entries)` : ""}`;
      });
      const fileLines = shown.map((entry) => `- ${entry.path} (${entry.bytes} bytes)`);
      const listing = [...folderLines, ...fileLines].join("\n");

      // Says when it is showing part of a folder. A truncated listing that
      // looks complete is how "that file does not exist" gets said about a
      // file that does.
      const note = files.length > shown.length
        ? `\n\n[showing the first ${shown.length} of ${files.length} files, newest first]`
        : !deep && entries.length > chosen.length
          ? "\n\n[top level only; pass recursive: true to list inside the folders]"
          : "";
      return { ok: true, content: `${listing}${note}` };
    }

    case "search_files": {
      // No folder named means the workspace: refused for want of one, the search was reported as not working.
      const directory = requireString(call.arguments.directory) ?? ".";
      const pattern = requireString(call.arguments.pattern);
      if (!pattern) return { ok: false, content: "search_files needs a pattern: the name or text to look for." };
      const extension = requireString(call.arguments.extension)?.replace(/^\./, "").toLowerCase() ?? null;

      const verdict = resolveForAccess(directory, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: verdict.reason };

      const found = searchFiles(verdict.path, pattern, extension);
      if (found.kind === "missing") return { ok: false, content: `There is no folder at "${directory}".` };
      if (found.matches.length === 0 && found.names.length === 0) {
        // Looked for in the wrong folder, it may still be in the workspace: say where rather than only "nothing".
        const elsewhere = resolveInWorkspace(".") === verdict.path ? null : searchFiles(resolveInWorkspace(".")!, pattern, extension);
        const there = elsewhere?.kind === "ok" && elsewhere.names.length > 0
          ? ` By that name there is, in the workspace:\n${elsewhere.names.slice(0, 10).join("\n")}`
          : "";
        return { ok: false, content: `Nothing under ${directory} is named or contains "${pattern}"${extension ? ` among .${extension} files` : ""}.${there}` };
      }
      const byName = found.names.length > 0 ? `Named "${pattern}":\n${found.names.join("\n")}` : "";
      const lines = found.matches.map((match) => `${match.file}:${match.line}: ${match.text}`);
      const note = found.truncated ? `\n[first ${found.matches.length} matches shown]` : "";
      const inside = lines.length > 0 ? `${byName ? "\n\nContaining it:\n" : ""}${lines.join("\n")}${note}` : "";
      return { ok: true, content: byName + inside };
    }

    case "read_file": {
      const target = impliedFileFor(context.impliedFile, requireString(call.arguments.path) ?? "") || null;
      if (!target) return { ok: false, content: "read_file needs a path." };

      // A URL is not a file, and saying so is the whole fix.
      //
      // "fetch https://example.com and tell me what it says" called read_file,
      // which resolved the address as a relative path and reported "There is
      // no file at D:\Vexora\workspace\example.com". The model then wrote
      // "Did you mean to use fetch_url instead?" to the user - it knew, and
      // still did not do it. The prompt already describes fetch_url; another
      // sentence there would not have helped.
      //
      // Refused here rather than resolved, because the tool result is what the
      // model reads next, and a refusal that names the right tool is a move it
      // can make.
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
        return {
          ok: false,
          content: `"${target}" is a URL, not a file on this machine. `
            + "Use fetch_url for an address; read_file only opens files."
        };
      }

      // Anywhere on the disk once machine access is granted, the workspace
      // otherwise. run_command could always reach the whole filesystem, so a
      // sandboxed reader beside an unsandboxed shell was never a boundary -
      // only an obstruction with a shell-shaped hole in it.
      const verdict = resolveForAccess(target, {
        // Not granted to a run nobody is watching, whatever the arming window
        // says - the same rule run_command already follows. Switching machine
        // control on is a grant for working at the machine, and a schedule
        // firing at 3am must not inherit it because the window is still open.
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: verdict.reason };

      // An image is not text. Said with the tool that can see it, because a
      // refusal is read as the next instruction.
      if (/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(verdict.path)) {
        return { ok: false, content: `"${path.basename(verdict.path)}" is an image, not text. Use look_at_image to see what it shows.` };
      }

      // A PDF, Word or PowerPoint file is read for its text. It was refused as
      // binary, so "what does report.pdf say" had nothing to answer from.
      if (isDocumentPath(verdict.path)) {
        const document = await readDocumentAt(verdict.path);
        if (!document.ok) return { ok: false, content: document.reason };
        noteProjectTouched(context.sessionId, target);
        noteFileTouched(context.sessionId, target);
        return fileView(document.text, {
          start: lineArgument(call.arguments.start_line),
          end: lineArgument(call.arguments.end_line)
        }, true);
      } else {
        let result = readFileAt(verdict.path, maxOpenedBytes);

        // A bare filename means the project this session is working in.
        //
        // "read the smoke test" right after reading calculator/server.js came
        // through as a name with no directory. The prompt says which project is
        // current and the model does not reliably use it, so the resolution
        // happens here instead of being asked for again.
        if (!result.ok) {
          const inProject = withinActiveProject(context.sessionId, target);
          if (inProject) {
            const retry = resolveForAccess(inProject, {
              granted: commandsArmed() && !context.unattended,
              intent: "read",
              insideWorkspace: resolveInWorkspace
            });
            if (retry.ok) {
              const second = readFileAt(retry.path, maxOpenedBytes);
              if (second.ok) result = second;
            }
          }
        }

        if (result.ok) {
          noteProjectTouched(context.sessionId, target);
          noteFileTouched(context.sessionId, target);
        }
        // A miss that names what does exist. "There is no file at
        // calculator/public/server.js" is true and a dead end: the model guessed
        // a subdirectory, was told no, said it would try the main directory, and
        // then stopped. Naming the real path turns that into a recovery.
        if (!result.ok) return { ok: false, content: explainMiss(result.reason, target) };

        // A partial view says so, and which lines it left out. Answering about
        // a file it has only partly seen, with no way for the reader to know, is
        // the failure to avoid - and a long file shown whole pushed the rules out
        // of the model's window instead (see contextBudget).
        return fileView(result.content, {
          start: lineArgument(call.arguments.start_line),
          end: lineArgument(call.arguments.end_line)
        }, !result.truncated);
      }
    }

    case "move_file": {
      const from = requireString(call.arguments.from) ?? requireString(call.arguments.path);
      const to = requireString(call.arguments.to) ?? requireString(call.arguments.new_path);
      if (!from || !to) return { ok: false, content: "move_file needs from and to. Nothing was moved." };
      const granted = commandsArmed() && !context.unattended;
      const source = resolveForAccess(from, { granted, intent: "write", insideWorkspace: resolveInWorkspace });
      if (!source.ok) return { ok: false, content: `${source.reason} Nothing was moved.` };
      const target = resolveForAccess(to, { granted, intent: "write", insideWorkspace: resolveInWorkspace });
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was moved.` };
      if (source.path === resolveInWorkspace(".")) return { ok: false, content: "The workspace itself is not moved. Nothing was moved." };
      const moved = moveFileAt(source.path, target.path);
      if (!moved.ok) return { ok: false, content: `${moved.reason} Nothing was moved.` };
      noteProjectTouched(context.sessionId, to);
      noteFileTouched(context.sessionId, to);
      return { ok: true, content: `Moved ${from} to ${to}.`, path: to };
    }

    case "write_file": {
      const target = impliedFileFor(context.impliedFile, requireString(call.arguments.path) ?? "") || null;
      const content = typeof call.arguments.content === "string" ? call.arguments.content : null;
      if (!target || content === null) {
        return { ok: false, content: "write_file needs both a path and content." };
      }
      const placeholder = placeholderIn(target, content);
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was written.` };
      const shortenedView = writesAShortenedView(content);
      if (shortenedView) return { ok: false, content: `${shortenedView} Nothing was written.` };
      const overDocument = writesOverADocument(target);
      if (overDocument) return { ok: false, content: `${overDocument} Nothing was written.` };

      const verdict = resolveForAccess(target, {
        // As above: an unattended run stays in the workspace.
        granted: commandsArmed() && !context.unattended,
        intent: "write",
        insideWorkspace: resolveInWorkspace
      });
      if (!verdict.ok) return { ok: false, content: `${verdict.reason} Nothing was written.` };

      const gutting = wouldGut(verdict.path, content, context.request);
      if (gutting) return { ok: false, content: gutting };

      const result = writeFileAt(verdict.path, content);
      if (!result.ok) return { ok: false, content: `${result.reason} Nothing was written.` };

      // Named the way the user asked for it. A file in the workspace reports
      // the short path they typed; one outside reports where it actually
      // landed, because "wrote config.json" is not enough information when
      // that could have been anywhere on the disk.
      const inWorkspace = resolveInWorkspace(target);
      noteProjectTouched(context.sessionId, target);
      noteFileTouched(context.sessionId, target);
      return {
        ok: true,
        content: inWorkspace === result.path
          ? `Wrote ${target} to the workspace.`
          : `Wrote ${result.path}.${keptCopy(result)}`,
        path: target
      };
    }

    case "make_document": {
      const content = typeof call.arguments.content === "string" ? call.arguments.content : null;
      if (!content?.trim()) {
        return { ok: false, content: "make_document needs the whole text of the document in content, written out in Markdown. Nothing was made." };
      }
      const placeholder = placeholderIn("document.md", content);
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was made.` };
      const shortened = elisionIn(content);
      if (shortened) return { ok: false, content: `This has ${shortened} in it, so it is not the whole document. Write the whole document out. Nothing was made.` };

      const target = madeFileTarget(call.arguments, context, "docx|pdf|html|md|txt");
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
      const formats = parseDocumentFormats(target.format);
      if (!formats.ok) return { ok: false, content: `${formats.reason} Nothing was made.` };

      const paperGiven = requireString(call.arguments.paper);
      const paper = /^(?:us[- ]?)?letter$/i.test(paperGiven ?? "") ? "Letter" as const : /^a4$/i.test(paperGiven ?? "") ? "A4" as const : undefined;
      if (paperGiven && !paper) return { ok: false, content: 'paper must be "A4" or "Letter". Nothing was made.' };

      const made = await makeDocument(
        { content, title: requireString(call.arguments.title) ?? target.title ?? undefined, formats: formats.formats, paper },
        target.directory
      );
      if (!made.ok) return { ok: false, content: describeMadeDocument(made) };

      // The ones in the workspace can be opened from the screen; see madeFiles.ts.
      noteMadeFiles(context.sessionId, made.files.map((file) => shownPath(file.path)).filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadeDocument(made, shownPath), path: shownPath(made.files[0].path) };
    }

    case "make_spreadsheet": {
      const content = typeof call.arguments.content === "string" ? call.arguments.content : null;
      if (!content?.trim()) {
        return { ok: false, content: "make_spreadsheet needs all of the data in content, as CSV or as Markdown tables. Nothing was made." };
      }
      const placeholder = placeholderIn("data.csv", content);
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was made.` };
      const shortened = elisionIn(content);
      if (shortened) return { ok: false, content: `This has ${shortened} in it, so it is not all of the data. Write all of it out. Nothing was made.` };

      const target = madeFileTarget(call.arguments, context, "xlsx|csv");
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
      const formats = parseSpreadsheetFormats(target.format);
      if (!formats.ok) return { ok: false, content: `${formats.reason} Nothing was made.` };
      const header = call.arguments.header === true || call.arguments.header === "true" ? true : call.arguments.header === false || call.arguments.header === "false" ? false : undefined;

      const made = await makeSpreadsheet(
        { content, title: requireString(call.arguments.title) ?? target.title ?? undefined, formats: formats.formats, header },
        target.directory
      );
      if (!made.ok) return { ok: false, content: describeMadeSpreadsheet(made) };

      noteMadeFiles(context.sessionId, made.files.map((file) => shownPath(file.path)).filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadeSpreadsheet(made, shownPath), path: shownPath(made.files[0].path) };
    }

    case "make_presentation": {
      const content = typeof call.arguments.content === "string" ? call.arguments.content : null;
      if (!content?.trim()) {
        return { ok: false, content: "make_presentation needs the whole outline of the deck in content, written out in Markdown: a # title, then a ## heading for each slide. Nothing was made." };
      }
      const placeholder = placeholderIn("slides.md", content);
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was made.` };
      const shortened = elisionIn(content);
      if (shortened) return { ok: false, content: `This has ${shortened} in it, so it is not the whole deck. Write every slide out. Nothing was made.` };

      const target = madeFileTarget(call.arguments, context, "pptx|pdf");
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
      const formats = parsePresentationFormats(target.format);
      if (!formats.ok) return { ok: false, content: `${formats.reason} Nothing was made.` };

      const made = await makePresentation(
        { content, title: requireString(call.arguments.title) ?? target.title ?? undefined, formats: formats.formats },
        target.directory
      );
      if (!made.ok) return { ok: false, content: describeMadePresentation(made) };

      noteMadeFiles(context.sessionId, made.files.map((file) => shownPath(file.path)).filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadePresentation(made, shownPath), path: shownPath(made.files[0].path) };
    }

    case "convert_media": {
      const source = requireString(call.arguments.source);
      if (!source) return { ok: false, content: "convert_media needs the path of the audio or video file to convert, in source. Nothing was made." };
      const to = parseMediaFormat(call.arguments.to ?? call.arguments.format);
      if (!to.ok) return { ok: false, content: `${to.reason} Nothing was made.` };
      const start = parseClock(call.arguments.start, "start");
      if (!start.ok) return { ok: false, content: `${start.reason} Nothing was made.` };
      const end = parseClock(call.arguments.end, "end");
      if (!end.ok) return { ok: false, content: `${end.reason} Nothing was made.` };

      // Read like any other file: in the workspace, or anywhere once machine access is on; an unattended run stays in the workspace.
      // The path as given comes first, so that "music/loop.wav" in the workspace is that file and not the Music folder on this
      // PC; a name for one of this PC's own folders ("Downloads/song.mp3") is understood only when there is no such file.
      const readAccess = (candidate: string) => resolveForAccess(candidate, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      let readable = readAccess(source);
      if (!(readable.ok && existsSync(readable.path))) {
        const inAKnownFolder = expandKnownFolder(source);
        if (inAKnownFolder) readable = readAccess(inAKnownFolder);
      }
      if (!readable.ok) return { ok: false, content: `${readable.reason} Nothing was made.` };

      // Where it goes: where the user said, or else beside the original when that folder may be written in, or else the documents folder.
      let directory: string;
      let title: string | null = null;
      if (requireString(call.arguments.folder)) {
        const target = madeFileTarget(call.arguments, context, mediaFormatList.join("|"));
        if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
        directory = target.directory;
        title = target.title;
      } else {
        const beside = resolveForAccess(path.dirname(readable.path), {
          granted: commandsArmed() && !context.unattended,
          intent: "write",
          insideWorkspace: resolveInWorkspace
        });
        if (beside.ok) {
          directory = beside.path;
        } else {
          const fallback = madeFileTarget({}, context, mediaFormatList.join("|"));
          if (!fallback.ok) return { ok: false, content: `${fallback.reason} Nothing was made.` };
          directory = fallback.directory;
        }
      }

      const made = await convertMedia(
        { source: readable.path, to: to.format, start: start.seconds, end: end.seconds, quality: parseQuality(call.arguments.quality), title: requireString(call.arguments.title) ?? title ?? undefined },
        directory
      );
      if (!made.ok) return { ok: false, content: describeMadeMedia(made) };

      noteMadeFiles(context.sessionId, [shownPath(made.file.path)].filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadeMedia(made, shownPath), path: shownPath(made.file.path) };
    }

    case "edit_image": {
      const source = requireString(call.arguments.source);
      if (!source) return { ok: false, content: "edit_image needs the path of the picture to edit, in source. Nothing was made." };
      const format = parseImageFormat(call.arguments.format ?? call.arguments.to);
      if (!format.ok) return { ok: false, content: `${format.reason} Nothing was made.` };
      const shape = parseShape(call.arguments.crop_to ?? call.arguments.crop);
      if (!shape.ok) return { ok: false, content: `${shape.reason} Nothing was made.` };
      const turn = parseTurn(call.arguments.rotate, call.arguments.flip);
      if (!turn.ok) return { ok: false, content: `${turn.reason} Nothing was made.` };
      const width = readPixels(call.arguments.width);
      const height = readPixels(call.arguments.height);
      if (width === "bad" || height === "bad") return { ok: false, content: "width and height are a number of pixels, like 800. Nothing was made." };
      const percentGiven = call.arguments.percent;
      const percent = percentGiven === undefined || percentGiven === null || percentGiven === "" ? undefined : Number(String(percentGiven).replace(/\s*%$/, ""));
      if (percent !== undefined && !Number.isFinite(percent)) return { ok: false, content: "percent is how big to make it, like 50 for half the size. Nothing was made." };
      const edit: ImageEdit = {
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(percent !== undefined ? { percent } : {}),
        ...(shape.shape ? { cropTo: shape.shape } : {}),
        turn: turn.turn,
        grayscale: call.arguments.grayscale === true || call.arguments.grayscale === "true" || /^(?:black\s*(?:and|&)\s*white|grey|gray)/i.test(String(call.arguments.color ?? "")),
        ...(format.format ? { format: format.format } : {}),
        quality: parseImageQuality(call.arguments.quality)
      };

      // Found and placed the way convert_media does it: in the workspace, or anywhere once machine access is on; an unattended
      // run stays in the workspace. The path as given comes first, then a name for one of this PC's own folders.
      const readAccess = (candidate: string) => resolveForAccess(candidate, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      let readable = readAccess(source);
      if (!(readable.ok && existsSync(readable.path))) {
        const inAKnownFolder = expandKnownFolder(source);
        if (inAKnownFolder) readable = readAccess(inAKnownFolder);
      }
      if (!readable.ok) return { ok: false, content: `${readable.reason} Nothing was made.` };

      let directory: string;
      let title: string | null = null;
      if (requireString(call.arguments.folder)) {
        const target = madeFileTarget(call.arguments, context, imageFormatList.join("|"));
        if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
        directory = target.directory;
        title = target.title;
      } else {
        const beside = resolveForAccess(path.dirname(readable.path), {
          granted: commandsArmed() && !context.unattended,
          intent: "write",
          insideWorkspace: resolveInWorkspace
        });
        if (beside.ok) {
          directory = beside.path;
        } else {
          const fallback = madeFileTarget({}, context, imageFormatList.join("|"));
          if (!fallback.ok) return { ok: false, content: `${fallback.reason} Nothing was made.` };
          directory = fallback.directory;
        }
      }

      const made = await editImage({ source: readable.path, edit, title: requireString(call.arguments.title) ?? title ?? undefined }, directory);
      if (!made.ok) return { ok: false, content: describeMadeImage(made) };
      noteMadeFiles(context.sessionId, [shownPath(made.file.path)].filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadeImage(made, shownPath), path: shownPath(made.file.path) };
    }

    case "transcribe_file": {
      const source = requireString(call.arguments.source);
      if (!source) return { ok: false, content: "transcribe_file needs the path of the recording to write out, in source. Nothing was made." };
      const format = parseTranscriptFormat(call.arguments.format);
      if (!format.ok) return { ok: false, content: `${format.reason} Nothing was made.` };

      // Read and placed the way convert_media does it: in the workspace, or anywhere once machine access is on; an unattended
      // run stays in the workspace. The path as given comes first, then a name for one of this PC's own folders.
      const readAccess = (candidate: string) => resolveForAccess(candidate, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      let readable = readAccess(source);
      if (!(readable.ok && existsSync(readable.path))) {
        const inAKnownFolder = expandKnownFolder(source);
        if (inAKnownFolder) readable = readAccess(inAKnownFolder);
      }
      if (!readable.ok) return { ok: false, content: `${readable.reason} Nothing was made.` };

      let directory: string;
      let title: string | null = null;
      if (requireString(call.arguments.folder)) {
        const target = madeFileTarget(call.arguments, context, transcriptFormatList.join("|"));
        if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
        directory = target.directory;
        title = target.title;
      } else {
        const beside = resolveForAccess(path.dirname(readable.path), {
          granted: commandsArmed() && !context.unattended,
          intent: "write",
          insideWorkspace: resolveInWorkspace
        });
        if (beside.ok) {
          directory = beside.path;
        } else {
          const fallback = madeFileTarget({}, context, transcriptFormatList.join("|"));
          if (!fallback.ok) return { ok: false, content: `${fallback.reason} Nothing was made.` };
          directory = fallback.directory;
        }
      }

      const made = await transcribeFile(
        { source: readable.path, format: format.format, title: requireString(call.arguments.title) ?? title ?? undefined },
        directory,
        { signal: context.cancel }
      );
      if (!made.ok) return { ok: false, content: describeTranscript(made) };

      noteMadeFiles(context.sessionId, [shownPath(made.file.path)].filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeTranscript(made, shownPath), path: shownPath(made.file.path) };
    }

    case "speak_to_file": {
      const text = typeof call.arguments.text === "string" ? call.arguments.text : null;
      if (!text?.trim()) return { ok: false, content: "speak_to_file needs the whole text to be read out, written in text. Nothing was made." };
      const placeholder = placeholderIn("speech.txt", text);
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was made.` };
      const shortened = elisionIn(text);
      if (shortened) return { ok: false, content: `This has ${shortened} in it, so it is not the whole text. Write every word out. Nothing was made.` };
      const bracketed = bracketedNoteIn(text);
      if (bracketed) return { ok: false, content: `This has ${bracketed} in it, which would be spoken aloud as words. Write the words themselves. Nothing was made.` };

      const target = madeFileTarget(call.arguments, context, speechFormats.join("|"));
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
      let format: SpeechFormat | undefined;
      if (target.format !== undefined && target.format !== null && target.format !== "") {
        const parsed = parseMediaFormat(target.format);
        if (!parsed.ok || !(speechFormats as readonly string[]).includes(parsed.format)) {
          return { ok: false, content: `Speech can be made as ${speechFormats.join(", ")}. Nothing was made.` };
        }
        format = parsed.format as SpeechFormat;
      }
      const rate = typeof call.arguments.rate === "number" ? call.arguments.rate
        : typeof call.arguments.rate === "string" && call.arguments.rate.trim() ? Number(call.arguments.rate) : undefined;
      if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0.5 && rate <= 2)) {
        return { ok: false, content: "rate must be from 0.5 to 2, 1 being the voice's own pace. Nothing was made." };
      }

      const made = await makeSpeechFile(
        { text, voice: requireString(call.arguments.voice) ?? undefined, format, rate, title: requireString(call.arguments.title) ?? target.title ?? undefined },
        target.directory
      );
      if (!made.ok) return { ok: false, content: describeMadeSpeech(made) };

      noteMadeFiles(context.sessionId, [shownPath(made.file.path)].filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadeSpeech(made, shownPath), path: shownPath(made.file.path) };
    }

    case "make_picture": {
      const prompt = requireString(call.arguments.prompt);
      if (!prompt?.trim()) return { ok: false, content: "make_picture needs a description of the picture, written in prompt. Nothing was made." };
      const target = madeFileTarget(call.arguments, context, "png");
      if (!target.ok) return { ok: false, content: `${target.reason} Nothing was made.` };
      const side = (value: unknown) => typeof value === "number" ? value
        : typeof value === "string" && value.trim() ? Number(value) : undefined;
      const seed = side(call.arguments.seed);
      const made = await makePicture(
        {
          prompt,
          width: side(call.arguments.width),
          height: side(call.arguments.height),
          title: requireString(call.arguments.title) ?? target.title ?? undefined,
          ...(seed !== undefined && Number.isInteger(seed) && seed >= 0 ? { seed } : {})
        },
        target.directory,
        { cancel: context.cancel }
      );
      if (!made.ok) return { ok: false, content: describeMadePicture(made) };

      noteMadeFiles(context.sessionId, [shownPath(made.file.path)].filter((shown) => !path.isAbsolute(shown)));
      return { ok: true, content: describeMadePicture(made, shownPath), path: shownPath(made.file.path) };
    }

    case "edit_file": {
      const target = impliedFileFor(context.impliedFile, requireString(call.arguments.path) ?? "") || null;
      // Leading newlines dropped: the addition always starts on its own line,
      // and a model that passes "\nomega" to be safe was adding a blank line.
      const additionRaw = typeof call.arguments.append === "string" ? call.arguments.append.replace(/^(?:\r?\n)+/, "") : "";
      const addition = additionRaw.length > 0 ? additionRaw : null;
      const oldText = typeof call.arguments.old_text === "string" ? call.arguments.old_text : null;
      const newText = typeof call.arguments.new_text === "string" ? call.arguments.new_text : null;
      // Appending is its own operation. "add a line saying omega to the end
      // of it" was tried as a replacement - old_text "beta\n", "omega\n",
      // "" - and failed every time, because there is no passage to replace
      // when the change is an addition.
      if (!target || (addition === null && (oldText === null || newText === null))) {
        return { ok: false, content: "edit_file needs a path, and either append or old_text with new_text." };
      }
      const placeholder = placeholderIn(target, addition ?? newText ?? "");
      if (placeholder) return { ok: false, content: `${placeholder} Nothing was changed.` };
      const shortenedView = writesAShortenedView(addition ?? newText ?? "");
      if (shortenedView) return { ok: false, content: `${shortenedView} Nothing was changed.` };
      const overDocument = writesOverADocument(target);
      if (overDocument) return { ok: false, content: `${overDocument} Nothing was changed.` };

      // Read and write are checked separately with the same rule, so an edit
      // cannot reach anywhere a read or a write could not.
      const readVerdict = resolveForAccess(target, {
        granted: commandsArmed() && !context.unattended,
        intent: "read",
        insideWorkspace: resolveInWorkspace
      });
      if (!readVerdict.ok) return { ok: false, content: `${readVerdict.reason} Nothing was changed.` };

      const writeVerdict = resolveForAccess(target, {
        granted: commandsArmed() && !context.unattended,
        intent: "write",
        insideWorkspace: resolveInWorkspace
      });
      if (!writeVerdict.ok) return { ok: false, content: `${writeVerdict.reason} Nothing was changed.` };

      const current = readFileAt(readVerdict.path);
      if (!current.ok) {
        const document = documentNamedLike(context, target);
        return {
          ok: false,
          content: document
            ? `${current.reason} There is a knowledge document called "${document.title}", though - `
              + "use update_document for it. Nothing was changed."
            : `${current.reason} Nothing was changed.`
        };
      }

      // A file too long to have been read whole must not be edited: the copy
      // in hand is missing its end, and writing it back would delete the part
      // that was never seen.
      if (current.truncated) {
        return {
          ok: false,
          content: `${target} is longer than I can read in one go, so editing it here would `
            + "discard the part I cannot see. Nothing was changed."
        };
      }

      if (addition !== null) {
        const base = current.content.length === 0 || current.content.endsWith("\n")
          ? current.content
          : `${current.content}\n`;
        const appended = `${base}${addition.endsWith("\n") ? addition : `${addition}\n`}`;
        const written = writeFileAt(writeVerdict.path, appended);
        if (!written.ok) return { ok: false, content: `${written.reason} Nothing was changed.` };

        noteProjectTouched(context.sessionId, target);
        noteFileTouched(context.sessionId, target);
        const lines = addition.replace(/\n$/, "").split("\n").length;
        return { ok: true, content: `Added ${lines} line${lines === 1 ? "" : "s"} to the end of ${written.path}.${keptCopy(written)}`, path: target };
      }

      const edited = applyEdit(current.content, oldText as string, newText as string);
      if (!edited.ok) {
        // Text that is not there, sent with a rewritten function: what the file really has is given back.
        const real = edited.reason.startsWith("That exact text is not in the file") ? codeItRewrites(current.content, newText as string) : null;
        const help = real
          ? ` What you are rewriting reads like this in the file now. Call edit_file again with exactly these lines as old_text:\n${real}`
          : "";
        return { ok: false, content: `${edited.reason} Nothing was changed.${help}` };
      }

      const dead = addedAfterReturn(target, current.content, edited.content);
      if (dead) {
        return {
          ok: false,
          content: `Your new code would sit after "${dead}", where it can never run. Nothing was changed. Put it above that line: `
            + `call edit_file with old_text set to "${dead}" and new_text holding your code first and then "${dead}".`
        };
      }

      const written = writeFileAt(writeVerdict.path, edited.content);
      if (!written.ok) return { ok: false, content: `${written.reason} Nothing was changed.` };

      noteProjectTouched(context.sessionId, target);
      noteFileTouched(context.sessionId, target);
      return { ok: true, content: `Edited ${written.path} — ${describeEdit(oldText as string, newText as string)}.${keptCopy(written)}`, path: target };
    }

    case "list_schedules": {
      const saved = listSchedules();
      if (saved.length === 0) {
        return { ok: true, content: "Nothing is scheduled." };
      }
      const lines = saved.map((entry) =>
        `- ${entry.name}: ${describeCadence(entry.cadence)}`
        + `${entry.enabled ? "" : entry.cadence.kind === "once" && entry.lastStatus ? " (done)" : " (paused)"} - ${describeAction(entry.action)}`);
      return { ok: true, content: lines.join("\n") };
    }

    case "list_tasks": {
      if (!context.todo) return { ok: false, content: "There is no task list here, so nothing could be listed." };
      const scope = taskScopeArgument(call.arguments.which);
      if (!scope.ok) return { ok: false, content: scope.reason };
      return { ok: true, content: describeTasks(context.todo.list(), scope.value) };
    }
    case "add_task": {
      if (!context.todo) return { ok: false, content: "There is no task list here, so nothing was added." };
      const several = Array.isArray(call.arguments.titles)
        ? call.arguments.titles.filter((entry): entry is string => typeof entry === "string")
        : [];
      // One task, or several one per line; a list marker at the start of a line is not part of the task.
      const typed = (requireString(call.arguments.title) ?? "").split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
      const titles = [...several, ...typed].map((title) => title.trim()).filter(Boolean);
      if (titles.length === 0) return { ok: false, content: "add_task needs the task in words, as title. Nothing was added." };
      const tooLong = titles.find((title) => title.length > maxTaskLength);
      if (tooLong) {
        return { ok: false, content: `A task is one short line, at most ${maxTaskLength} letters; "${tooLong.slice(0, 40)}…" is longer. Nothing was added.` };
      }
      const existing = context.todo.list();
      const added: TaskItem[] = [];
      const already: string[] = [];
      for (const title of titles) {
        if ([...existing, ...added].some((task) => !task.done && sameTask(task.title, title))) {
          already.push(title);
          continue;
        }
        const task = context.todo.add(title);
        if (task) added.push(task);
      }
      const lines: string[] = [];
      if (added.length === 1) lines.push(`Added to your tasks: ${added[0].title}`);
      else if (added.length > 1) lines.push(`Added ${added.length} tasks:\n${added.map((task) => `- ${task.title}`).join("\n")}`);
      // Already there is a success with nothing left to do, not a refusal: refused, the
      // model rewords the task until one gets past (the schedule tool learnt the same).
      if (already.length > 0) lines.push(`Already on the list: ${already.join("; ")}`);
      return {
        ok: true,
        content: lines.join("\n"),
        ...(added.length > 0 ? { made: added.map((task) => ({ kind: "task" as const, id: task.id, name: task.title })) } : {})
      };
    }
    case "complete_task":
    case "remove_task": {
      const removing = call.name === "remove_task";
      if (!context.todo) return { ok: false, content: `There is no task list here, so nothing was ${removing ? "removed" : "changed"}.` };
      const reference = requireString(call.arguments.task);
      if (!reference) return { ok: false, content: `${call.name} needs the task's number in the list or its words. Nothing was changed.` };
      const tasks = context.todo.list();
      const found = findTask(tasks, reference);
      if (found.kind === "none") {
        return {
          ok: false,
          content: tasks.length === 0
            ? "The task list is empty, so there is nothing to change."
            : `No task matches "${reference}". The list:\n${describeTasks(tasks)}`
        };
      }
      if (found.kind === "several") {
        const choices = found.matches.map((match) => `${match.number}. ${match.task.title}`).join("\n");
        return { ok: false, content: `"${reference}" could mean any of these - ask which, and name it by its number:\n${choices}` };
      }
      if (removing) {
        return context.todo.remove(found.task.id)
          ? { ok: true, content: `Removed from your tasks: ${found.task.title}` }
          : { ok: false, content: "The task could not be removed, so it is still on the list." };
      }
      const done = call.arguments.done !== false && call.arguments.done !== "false";
      if (found.task.done === done) return { ok: true, content: `${done ? "Already done" : "Already open"}: ${found.task.title}` };
      const updated = context.todo.setDone(found.task.id, done);
      return updated
        ? { ok: true, content: `${done ? "Done" : "Open again"}: ${updated.title}` }
        : { ok: false, content: "The task could not be changed, so it is as it was." };
    }
    case "list_events": {
      if (!context.calendar) return { ok: false, content: "There is no calendar here, so nothing could be listed." };
      const now = (context.now ?? (() => new Date()))();
      const which = eventScopeArgument(call.arguments.which);
      if (!which.ok) return { ok: false, content: which.reason };
      let scope: EventScope = which.value;
      const on = call.arguments.on;
      if (given(on)) {
        const word = eventDayWord(on, now);
        if (word) scope = { on: word };
        else {
          if (typeof on !== "string") {
            return { ok: false, content: "on is one day, as YYYY-MM-DD, or left out for everything coming up. Nothing was listed." };
          }
          const day = readEventMoment(on);
          if (!day.ok) return { ok: false, content: day.reason };
          scope = { on: day.startsAt.slice(0, 10) };
        }
      }
      return { ok: true, content: describeEvents(context.calendar.list(), now, scope) };
    }
    case "add_event": {
      if (!context.calendar) return { ok: false, content: "There is no calendar here, so nothing was added." };
      const title = requireString(call.arguments.title);
      if (!title) return { ok: false, content: "add_event needs what the event is, as title. Nothing was added." };
      if (title.length > maxEventTitleLength) {
        return { ok: false, content: `An event's title is one short line, at most ${maxEventTitleLength} letters. Put the rest in notes. Nothing was added.` };
      }
      const at = requireString(call.arguments.at);
      if (!at) return { ok: false, content: "add_event needs when it is, as at: YYYY-MM-DD HH:MM, or YYYY-MM-DD for all day. Nothing was added." };
      const moment = readEventMoment(at);
      if (!moment.ok) return { ok: false, content: `${moment.reason} Nothing was added.` };
      const notes = requireString(call.arguments.notes) ?? undefined;
      if (notes && notes.length > maxEventNotesLength) return { ok: false, content: `Notes are at most ${maxEventNotesLength} letters. Nothing was added.` };

      // The time of day comes from the user's own words where they said it plainly, as for a schedule;
      // so does the day where they named one. On the card, "next Friday" came back as a Tuesday from
      // one model and a Thursday from the other (dayWords.ts).
      const now = (context.now ?? (() => new Date()))();
      const spoken = context.request ? timeAskedFor(context.request) : null;
      const spokenDay = context.request ? dayAskedFor(context.request, now) : null;
      const dayPart = spokenDay ? localDay(spokenDay) : moment.startsAt.slice(0, 10);
      const timePart = spoken === null
        ? moment.startsAt.slice(10)
        : `T${String(Math.floor(spoken / 60)).padStart(2, "0")}:${String(spoken % 60).padStart(2, "0")}`;
      const startsAt = `${dayPart}${timePart}`;
      const allDay = moment.allDay && spoken === null;

      const today = localDay(now);
      // Most often a wrong year worked out by the model, and a calendar is for what is on.
      if (startsAt.slice(0, 10) < today) {
        return { ok: false, content: `${eventWhen({ startsAt, allDay: true }).replace(", all day", "")} has already passed. Nothing was added.` };
      }
      // The same event is not put on twice: said as a success, so the model does not reword it until one gets past.
      const existing = context.calendar.list().find((event) => event.startsAt === startsAt && event.title.trim().toLowerCase() === title.trim().toLowerCase());
      if (existing) return { ok: true, content: `Already on your calendar: ${eventWhen(existing)}: ${existing.title}` };

      const added = context.calendar.add({ title, startsAt, notes, allDay });
      return added
        ? { ok: true, content: `Added to your calendar: ${eventWhen(added)}: ${added.title}`, made: [{ kind: "event", id: added.id, name: added.title }] }
        : { ok: false, content: "That could not be put on the calendar. Nothing was added." };
    }
    case "remove_event": {
      if (!context.calendar) return { ok: false, content: "There is no calendar here, so nothing was removed." };
      const reference = requireString(call.arguments.event);
      if (!reference) return { ok: false, content: "remove_event needs the event's number in the list or its words. Nothing was changed." };
      const events = context.calendar.list();
      const found = findEvent(events, reference);
      if (found.kind === "none") {
        return {
          ok: false,
          content: events.length === 0
            ? "The calendar is empty, so there is nothing to remove."
            : `No event matches "${reference}". The calendar:\n${describeEvents(events, (context.now ?? (() => new Date()))(), "all")}`
        };
      }
      if (found.kind === "several") {
        const choices = found.matches.map((match) => `${match.number}. ${eventWhen(match.event)}: ${match.event.title}`).join("\n");
        return { ok: false, content: `"${reference}" could mean any of these - ask which, and name it by its number:\n${choices}` };
      }
      return context.calendar.remove(found.event.id)
        ? { ok: true, content: `Removed from your calendar: ${eventWhen(found.event)}: ${found.event.title}` }
        : { ok: false, content: "The event could not be removed, so it is still on the calendar." };
    }
    case "inspect_project": {
      const granted = commandsArmed() && !context.unattended;
      const given = requireString(call.arguments.project ?? call.arguments.folder) ?? activeProject(context.sessionId) ?? "";
      if (!given) return { ok: false, content: "inspect_project needs the project's folder, in project." };
      const source = resolveForAccess(given, { granted, intent: "read", insideWorkspace: resolveInWorkspace });
      if (!source.ok) return { ok: false, content: source.reason };
      if (!existsSync(source.path) || !statSync(source.path).isDirectory()) {
        return { ok: false, content: `There is no folder called ${given}, so there is nothing to look at.` };
      }
      return { ok: true, content: describeProject(given, detectProject(source.path)), path: source.path };
    }
    case "package_project": {
      const granted = commandsArmed() && !context.unattended;
      const given = requireString(call.arguments.project ?? call.arguments.folder) ?? activeProject(context.sessionId) ?? "";
      if (!given) return { ok: false, content: "package_project needs the project's folder, in project. Nothing was packaged." };
      const source = resolveForAccess(given, { granted, intent: "read", insideWorkspace: resolveInWorkspace });
      if (!source.ok) return { ok: false, content: `${source.reason} Nothing was packaged.` };
      const workspace = resolveInWorkspace(".");
      if (workspace && path.resolve(source.path) === path.resolve(workspace)) {
        return { ok: false, content: "That is the whole workspace, not a project. Name the project's folder. Nothing was packaged." };
      }
      const exportsDir = resolveInWorkspace("exports");
      if (!exportsDir) return { ok: false, content: "The exports folder could not be placed in the workspace. Nothing was packaged." };
      const made = packageProject({ source: source.path, label: given, outDir: exportsDir, shownOutDir: "exports", now: (context.now ?? (() => new Date()))() });
      return { ok: made.ok, content: made.content, ...(made.file ? { path: made.file } : {}) };
    }
    case "project_notes": {
      const granted = commandsArmed() && !context.unattended;
      const folders: ProjectFolders = {
        resolve: (project) => {
          const verdict = resolveForAccess(project, { granted, intent: "write", insideWorkspace: resolveInWorkspace });
          return verdict.ok ? { ok: true, path: verdict.path } : { ok: false, reason: verdict.reason };
        },
        current: () => activeProject(context.sessionId),
        withRecords: () => projectsWithRecords()
      };
      const made = runProjectTool("project_notes", call.arguments, folders, (context.now ?? (() => new Date()))());
      return { ok: made.ok, content: made.content };
    }
    case "unreal_inspect": {
      const scope = requireString(call.arguments.scope);
      if (!scope || !unrealInspectionScopes.includes(scope as UnrealInspectionScope)) {
        return { ok: false, content: "Unreal inspection needs one approved scope: editor_status, selection, world_summary, selected_actor, selected_asset, or blueprint_summary." };
      }

      const rawQuery = call.arguments.query;
      if (rawQuery !== undefined && (
        typeof rawQuery !== "string" ||
        rawQuery.trim().length === 0 ||
        rawQuery.length > 500
      )) {
        return { ok: false, content: "The optional Unreal inspection query must be nonempty and no longer than 500 characters." };
      }

      if (!context.inspectUnreal) {
        return { ok: false, content: "Unreal Editor inspection is not connected in this request. No inspection was performed." };
      }

      const outcome = await context.inspectUnreal({
        scope: scope as UnrealInspectionScope,
        ...(typeof rawQuery === "string" ? { query: rawQuery.trim() } : {})
      }, context.cancel);

      return outcome.ok
        ? { ok: true, content: outcome.text }
        : { ok: false, content: `Unreal Editor inspection could not be completed: ${outcome.reason}` };
    }
    case "game_project": {
      // Placed the way write_file places a file: in the workspace, or anywhere once machine access is on; an unattended run stays in the workspace.
      const granted = commandsArmed() && !context.unattended;
      const folders: GameFolders = {
        resolve: (folder) => {
          const verdict = resolveForAccess(folder, { granted, intent: "write", insideWorkspace: resolveInWorkspace });
          return verdict.ok ? { ok: true, path: verdict.path } : { ok: false, reason: verdict.reason };
        },
        existing: () => {
          const games = resolveInWorkspace("games");
          if (!games || !existsSync(games)) return [];
          try {
            return readdirSync(games).filter((name) => existsSync(path.join(games, name, gameRecordFile))).map((name) => `games/${name}`);
          } catch { return []; }
        }
      };
      const made = runGameTool("game_project", call.arguments, folders, (context.now ?? (() => new Date()))());
      return { ok: made.ok, content: made.content };
    }
    case "manage_goals":
    case "study_cards":
    case "career_log":
    case "remove_growth_record": {
      if (!context.growth) return { ok: false, content: "There are no professional-development records here, so nothing was read or changed." };
      return runGrowthTool(call.name as GrowthToolName, call.arguments, context.growth, (context.now ?? (() => new Date()))());
    }
    case "manage_contacts":
    case "manage_invoices":
    case "manage_ledger":
    case "track_time":
    case "remove_business_record": {
      if (!context.business) return { ok: false, content: "There are no business books here, so nothing was read or changed." };
      return runBusinessTool(call.name as BusinessToolName, call.arguments, context.business, (context.now ?? (() => new Date()))());
    }
    case "add_schedule": {
      const name = requireString(call.arguments.name);
      const reminder = requireString(call.arguments.reminder);
      const prompt = requireString(call.arguments.prompt) ?? reminder;
      if (!name || !prompt) {
        return { ok: false, content: "add_schedule needs a name, and what to ask (prompt) or the words to show (reminder)." };
      }
      const atRaw = requireString(call.arguments.at);

      // Either a time of day or an interval, never both. A caller that supplies
      // both has not decided, and picking one for them would be a guess the
      // user never sees.
      const dailyAt = requireString(call.arguments.daily_at);
      const everyRaw = call.arguments.every_minutes;
      const every = typeof everyRaw === "number"
        ? everyRaw
        : Number(requireString(everyRaw as string) ?? NaN);

      let cadence: Cadence | null = null;
      if (dailyAt) {
        const at = /^([0-9]{1,2}):([0-9]{2})$/.exec(dailyAt.trim());
        const hours = at ? Number(at[1]) : NaN;
        const minutes = at ? Number(at[2]) : NaN;
        if (!at || hours > 23 || minutes > 59) {
          return { ok: false, content: `"${dailyAt}" is not a 24-hour time like 09:00.` };
        }
        const weekdaysOnly = call.arguments.weekdays_only === true || call.arguments.weekdays_only === "true";
        cadence = weekdaysOnly
          ? { kind: "daily", minuteOfDay: hours * 60 + minutes, weekdaysOnly: true }
          : { kind: "daily", minuteOfDay: hours * 60 + minutes };
      } else if (Number.isFinite(every) && every > 0) {
        cadence = { kind: "interval", minutes: Math.round(every) };
      }

      // A day named in the request is the day, and one day is once: "remind me tomorrow at 3 pm"
      // came back from both models on the card as every weekday at 3 (dayWords.ts). A repeat in
      // the words ("every Friday at 9") is left to the model's reading.
      const asked = context.request ?? "";
      const now = (context.now ?? (() => new Date()))();
      const spokenDay = asked ? dayAskedFor(asked, now) : null;
      const repeats = daysAskedFor(asked) !== null || /\b(?:every|each|daily|weekly|nightly|hourly)\b/i.test(asked);
      if (spokenDay && !repeats) {
        const inAt = atRaw ? /(\d{1,2}):(\d{2})\s*$/.exec(atRaw) : null;
        const minuteInAt = inAt && Number(inAt[1]) < 24 && Number(inAt[2]) < 60 ? Number(inAt[1]) * 60 + Number(inAt[2]) : null;
        const minute = timeAskedFor(asked) ?? (cadence?.kind === "daily" ? cadence.minuteOfDay : null) ?? minuteInAt;
        if (minute === null) return { ok: false, content: `${calendarWords(spokenDay).replace(/ at .*$/, "")}: at what time? Nothing was scheduled.` };
        const at = new Date(spokenDay);
        at.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
        if (at.getTime() <= now.getTime()) return { ok: false, content: `${calendarWords(at)} has already passed. Nothing was scheduled.` };
        cadence = { kind: "once", at: at.toISOString() };
      } else if (atRaw) {
        // Once, at a date and time. The model gives the moment; the time of day comes from the
        // user's own words where they said it plainly, as for a daily one.
        if (cadence) {
          return { ok: false, content: "at is for a one-time schedule; daily_at and every_minutes are for a repeating one. Give one or the other." };
        }
        const once = parseOnceTime(atRaw, now);
        if (!once.ok) return { ok: false, content: `${once.reason} Nothing was scheduled.` };
        const spoken = context.request ? timeAskedFor(context.request) : null;
        if (spoken !== null) once.at.setHours(Math.floor(spoken / 60), spoken % 60, 0, 0);
        if (once.at.getTime() <= now.getTime()) {
          return { ok: false, content: `${calendarWords(once.at)} has already passed. Nothing was scheduled.` };
        }
        cadence = { kind: "once", at: once.at.toISOString() };
      }

      if (!cadence) {
        return {
          ok: false,
          content: "add_schedule needs daily_at (a time like 09:00), every_minutes, or at (a date and time, for once)."
        };
      }

      // Which days and what time come from the user's own words wherever they
      // say them plainly - not from the model's reading of them, which saved
      // "every day at 9:15 am" as every weekday. See scheduleRequest.ts.
      if (cadence.kind === "daily" && context.request) {
        const days = daysAskedFor(context.request);
        const minuteOfDay = timeAskedFor(context.request) ?? cadence.minuteOfDay;
        const weekdaysOnly = days ? days === "weekdays" : cadence.weekdaysOnly === true;
        cadence = weekdaysOnly ? { kind: "daily", minuteOfDay, weekdaysOnly: true } : { kind: "daily", minuteOfDay };
      }

      // The same schedule is not made twice. Asked for one daily check, the
      // model called add_schedule four times across four rounds - varying the
      // prompt each time - and four "Build Check" schedules were saved.
      const duplicate = listSchedules().find((schedule) =>
        describeCadence(schedule.cadence) === describeCadence(cadence)
        && (schedule.name.trim().toLowerCase() === name.trim().toLowerCase()
          || schedule.prompt.trim().toLowerCase() === prompt.trim().toLowerCase()));
      if (duplicate) {
        // Reported as done, not refused: the schedule the user asked for
        // exists, which is the state they wanted. Refused, the model treated
        // it as an obstacle and called add_schedule four more times with the
        // prompt reworded each time until one got past the check.
        return {
          ok: true,
          content: `Already scheduled - "${duplicate.name}": ${describeCadence(duplicate.cadence)}. `
            + "Nothing new was added; that one covers it."
        };
      }

      const saved = addSchedule({
        id: randomUUID(),
        name,
        // A reminder is its own words, shown when it fires; anything else is put to the assistant.
        action: reminder && !requireString(call.arguments.prompt) ? { kind: "remind", text: reminder } : { kind: "ask", prompt },
        cadence,
        now: (context.now ?? (() => new Date()))()
      });
      if (!saved) {
        // Reports the outcome, not the attempt - the store refuses a bad
        // cadence or a full list, and saying "scheduled" either way is the
        // false success this codebase is built against.
        return { ok: false, content: "That schedule could not be saved. Nothing was scheduled." };
      }

      return {
        ok: true,
        content: `Scheduled "${saved.name}": ${describeCadence(saved.cadence)}.`,
        made: [{ kind: "schedule", id: saved.id, name: saved.name }]
      };
    }

    case "change_schedule": {
      const found = findNamedSchedule(requireString(call.arguments.schedule) ?? "");
      if (!found.ok) return { ok: false, content: found.content };
      const current = found.schedule;
      const now = (context.now ?? (() => new Date()))();
      const change: ScheduleChange = {};

      const newName = requireString(call.arguments.new_name);
      if (newName) change.name = newName;
      const reminder = requireString(call.arguments.reminder);
      const prompt = requireString(call.arguments.prompt);
      if (reminder && prompt) return { ok: false, content: "Give reminder or prompt, not both. Nothing was changed." };
      if (reminder) change.action = { kind: "remind", text: reminder };
      if (prompt) change.action = { kind: "ask", prompt };

      const dailyAt = requireString(call.arguments.daily_at);
      const everyRaw = call.arguments.every_minutes;
      const every = typeof everyRaw === "number" ? everyRaw : Number(requireString(everyRaw as string) ?? NaN);
      const atRaw = requireString(call.arguments.at);
      const weekdaysArg = call.arguments.weekdays_only;
      const weekdaysSaid = weekdaysArg === true || weekdaysArg === "true" ? true : weekdaysArg === false || weekdaysArg === "false" ? false : null;
      if ([dailyAt, Number.isFinite(every) && every > 0 ? "every" : null, atRaw].filter(Boolean).length > 1) {
        return { ok: false, content: "Give one of daily_at, every_minutes or at. Nothing was changed." };
      }
      if (dailyAt || (weekdaysSaid !== null && current.cadence.kind === "daily")) {
        let minuteOfDay = current.cadence.kind === "daily" ? current.cadence.minuteOfDay : null;
        if (dailyAt) {
          const at = /^([0-9]{1,2}):([0-9]{2})$/.exec(dailyAt.trim());
          if (!at || Number(at[1]) > 23 || Number(at[2]) > 59) return { ok: false, content: `"${dailyAt}" is not a 24-hour time like 09:00. Nothing was changed.` };
          minuteOfDay = Number(at[1]) * 60 + Number(at[2]);
        }
        // The time the user said, where they said one plainly, over the model's reading of it.
        const spoken = context.request ? timeAskedFor(context.request) : null;
        if (spoken !== null && dailyAt) minuteOfDay = spoken;
        if (minuteOfDay === null) return { ok: false, content: "daily_at is needed to make it a daily schedule. Nothing was changed." };
        const weekdaysOnly = weekdaysSaid ?? (current.cadence.kind === "daily" && current.cadence.weekdaysOnly === true);
        change.cadence = weekdaysOnly ? { kind: "daily", minuteOfDay, weekdaysOnly: true } : { kind: "daily", minuteOfDay };
      } else if (Number.isFinite(every) && every > 0) {
        change.cadence = { kind: "interval", minutes: Math.round(every) };
      } else if (atRaw) {
        const once = parseOnceTime(atRaw, now);
        if (!once.ok) return { ok: false, content: `${once.reason} Nothing was changed.` };
        change.cadence = { kind: "once", at: once.at.toISOString() };
      }

      if (!change.name && !change.action && !change.cadence) {
        return { ok: false, content: "Say what to change: new_name, reminder, prompt, daily_at, weekdays_only, every_minutes or at. Nothing was changed." };
      }
      const updated = updateSchedule(current.id, change, now);
      if (!updated.ok) {
        return {
          ok: false,
          content: updated.reason === "in-the-past" ? "That moment has already passed. Nothing was changed."
            : updated.reason === "not-found" ? "That schedule is no longer set. Nothing was changed."
              : "That change is not one a schedule can take. Nothing was changed."
        };
      }
      const before = updated.before;
      const after = updated.schedule;
      const parts: string[] = [];
      if (before.name !== after.name) parts.push(`renamed from "${before.name}"`);
      if (describeCadence(before.cadence) !== describeCadence(after.cadence)) parts.push(`${describeCadence(before.cadence)} is now ${describeCadence(after.cadence)}`);
      if (describeAction(before.action) !== describeAction(after.action)) parts.push(`now ${describeAction(after.action)}`);
      return { ok: true, content: `Changed "${after.name}": ${parts.join("; ") || "nothing was different"}. No second schedule was made.` };
    }

    case "current_datetime": {
      const now = (context.now ?? (() => new Date()))();
      return {
        ok: true,
        content: `${now.toLocaleString(undefined, {
          weekday: "long", year: "numeric", month: "long", day: "numeric",
          hour: "2-digit", minute: "2-digit"
        })} (local time on the user's machine)`
      };
    }

    // Reached only once the user has approved this exact message: both are
    // level 4, so the gate above holds the call and shows it first, and an
    // approval replays the arguments that were shown. See messaging.ts.
    case "send_text": {
      if (context.unattended) {
        return { ok: false, content: "Nothing was sent. A scheduled run has nobody to approve a message, so it cannot send one." };
      }
      return sendText(call.arguments ?? {}, context.messaging);
    }

    case "send_email": {
      if (context.unattended) {
        return { ok: false, content: "Nothing was sent. A scheduled run has nobody to approve a message, so it cannot send one." };
      }
      return sendEmail(call.arguments ?? {}, context.messaging);
    }

    case "system_status": {
      const drive = driveArgument(call.arguments.drive);
      if (!drive.ok) return { ok: false, content: drive.reason };
      return { ok: true, content: await readMachineStatus(context, drive.value) };
    }

    case "fetch_url": {
      const url = requireString(call.arguments.url);
      if (!url) return { ok: false, content: "fetch_url needs a url." };
      // A path on this machine is not a web address. "read C:/.../notes.txt"
      // arrived here and was refused as "not http" - true, and useless.
      if (/^(?:[a-z]:[\\/]|\\\\|\/|file:)/i.test(url)) {
        return { ok: false, content: `"${url}" is a file path on this machine, not a web address. Use read_file for it.` };
      }

      const fetchPage = context.fetchPage ?? fetchWebPage;
      noteReading(context.sessionId, url);
      const result = await fetchPage(url);
      if (!result.ok) return { ok: false, content: result.reason };

      const notice = result.truncated ? " [showing the first part of this page]" : "";
      return { ok: true, content: `From "${result.title}" (${result.url})${notice}:\n${result.text}` };
    }

    case "web_search": {
      const query = requireString(call.arguments.query);
      if (!query) return { ok: false, content: "web_search needs something to search for." };

      const search = context.searchWeb ?? webSearch;
      const outcome = await search(query);
      if (!outcome.ok) return { ok: false, content: `The web search found nothing — ${outcome.reason}.` };
      noteSources(context.sessionId, outcome.results);

      const lines = outcome.results.map((entry, index) => {
        const snippet = entry.snippet ? `\n   ${entry.snippet}` : "";
        return `${index + 1}. ${entry.title}\n   ${entry.url}${snippet}`;
      });
      return {
        ok: true,
        content: `Web results for "${outcome.query}" (use fetch_url to read one in full):\n${lines.join("\n")}`
      };
    }

    case "render_mockup": {
      const description = requireString(call.arguments.description);
      if (!description) return { ok: false, content: "render_mockup needs a description of what to show." };
      if (!context.authorApp) {
        return { ok: false, content: "Rendering needs the local model, which is not available here." };
      }
      const rawKind = requireString(call.arguments.kind);
      const kind: RenderKind = rawKind === "diagram" || rawKind === "mockup" ? rawKind : inferKind(description);

      const authored = await context.authorApp(renderMockupPrompt(description, kind), context.cancel);
      if (!authored.ok) return { ok: false, content: `Could not render that: ${authored.reason}` };

      const extracted = extractRendering(authored.text);
      if (!extracted) return { ok: false, content: "The model did not return a usable rendering. Try describing what to show a little differently." };

      const fault = findRenderFault(extracted.html);
      if (fault) return { ok: false, content: `The rendering was rejected: ${fault}.` };

      const saved = saveRendering(extracted.title || description, kind, extracted.html);
      return { ok: true, content: `Rendered "${saved.title}" — it is on screen now.` };
    }

    case "git_init": {
      const folder = gitFolder(call, context);
      if (!folder.ok) return folder;
      return gitInit(folder.dir, folder.ceiling);
    }

    case "git_push": {
      if (context.unattended) return { ok: false, content: "Nothing was pushed: this is a scheduled run with nobody watching, and a push is only ever made with the person present." };
      const target = await gitTarget(call, context, "read");
      if (!target.ok) return target;
      // Only an address that was held with the question counts: one the model wrote itself is not checked against.
      const address = context.confirmedActions?.has("git_push") ? requireString(call.arguments.address) ?? undefined : undefined;
      return gitPush(target.repo, { remote: requireString(call.arguments.remote)?.trim() || undefined, address });
    }

    case "git_status":
    case "git_log":
    case "git_diff":
    case "git_commit":
    case "git_branch": {
      const action = String(call.arguments.action ?? "list").trim().toLowerCase();
      const writes = call.name === "git_commit" || (call.name === "git_branch" && action !== "list");
      const target = await gitTarget(call, context, writes ? "write" : "read");
      if (!target.ok) return target;
      const repo = target.repo;
      const file = requireString(call.arguments.file)?.trim() || undefined;
      if (call.name === "git_status") return gitStatus(repo);
      if (call.name === "git_log") return gitLog(repo, { count: Number(call.arguments.count) || undefined, file });
      if (call.name === "git_diff") {
        return gitDiff(repo, { staged: truthy(call.arguments.staged), file, commit: requireString(call.arguments.commit)?.trim() || undefined });
      }
      if (call.name === "git_commit") {
        return gitCommit(repo, {
          message: requireString(call.arguments.message) ?? "",
          files: pathList(call.arguments.files),
          all: truthy(call.arguments.all)
        });
      }
      return gitBranch(repo, {
        action,
        // "branch", as the definition says; "name" too, the word a model often reaches for.
        name: requireString(call.arguments.branch) ?? requireString(call.arguments.name) ?? undefined,
        from: requireString(call.arguments.from) ?? undefined
      });
    }

    case "run_command": {
      const command = requireString(call.arguments.command);
      if (!command) return { ok: false, content: "run_command needs a command." };

      // Re-checked here, not only where the tool list is built. The arming
      // window can lapse between the model being offered the tool and the
      // call arriving, and the check that matters is the one at the moment
      // something actually runs.
      if (context.unattended) {
        return {
          ok: false,
          content: "Nothing was run: this is a scheduled run with nobody watching, and command "
            + "access is only ever granted for working at the machine. Say what you would have run."
        };
      }

      if (!commandsArmed()) {
        return {
          ok: false,
          content: "Command access is not switched on, so nothing was run. Tell the user they can "
            + "turn it on from the dashboard, and what you would have run."
        };
      }

      // The stage a command belongs to, read from the command itself — an
      // install looks like an install in the trace rather than a generic
      // "command", which is what makes the sequence legible.
      const lower = command.toLowerCase();
      // These carried literal backspace characters where \b was meant - an
      // escaping collapse in the commit that added them - so no command was
      // ever an install, a test or a launch in the trace.
      const kind = /\b(install|add|npm i\b|pip install)/.test(lower) ? "install"
        : /\b(test|jest|vitest|pytest)\b/.test(lower) ? "test"
        : /\b(start|serve|run dev|launch)\b/.test(lower) ? "launch"
        : "command";

      const step = beginEvent(context.sessionId, kind, command);
      const run = await runCommand(command);
      endEvent(
        context.sessionId,
        step,
        run.timedOut ? "failed" : run.exitCode === 0 ? "ok" : "failed",
        run.timedOut
          ? "Still running after the time limit, and was stopped."
          : (run.stdout.trim() || run.stderr.trim() || "printed nothing").slice(0, 400)
      );
      // ok tracks whether the command succeeded, not whether the tool worked.
      // A failed command that was reported accurately is still a failure, and
      // labelling it ok would let the reply describe it as done.
      return { ok: run.exitCode === 0 && !run.timedOut, content: describeRun(run) };
    }

    default:
      // A model can ask for a tool that does not exist. Saying so plainly,
      // with what is actually callable, lets it pick a real one on the next
      // turn instead of guessing again; an exception would end the conversation.
      return {
        ok: false,
        content: `There is no tool called "${call.name}". Available tools: `
          + `${toolDefinitions.map((definition) => definition.function.name).join(", ")}.`
      };
  }
}
