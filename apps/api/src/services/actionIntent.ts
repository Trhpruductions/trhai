// Whether the user asked for something to be done, or asked a question.
//
// The loop had no notion of this. If the model returned prose and called no
// tool, that prose became the answer — so "edit greet.js and add a guard" could
// be answered with "Got it, I'll keep that in mind for this conversation" and
// the app would present it as the reply. Nothing was edited, nothing failed,
// and nothing said so.
//
// Deterministic on purpose. Asking a model to classify the request would put
// the same unreliability that causes the bug in charge of detecting it, and it
// could not be regression-tested. Rules can be.
//
// The bar for "action" is a verb that acts on this machine, plus something to
// act on. Not certainty about what the user wants — only enough to know that
// answering with prose alone would be a failure.

import { normalizeSpelling } from "./spelling.js";
import { makeKindOf, saysWhatToMake } from "./makeRequests.js";

export type ActionKind =
  /** Reading, listing or searching files. */
  | "read"
  /** Creating, writing, editing, renaming or deleting. */
  | "write"
  /** Running a command or program. */
  | "execute"
  /** Project checks: test, lint, typecheck, build, smoke. */
  | "check"
  /** Generating a new application. */
  | "generate";

export type IntentVerdict = {
  /** True when answering with prose alone would be a failure. */
  action: boolean;
  /** Present when action is true. */
  kind?: ActionKind;
  /**
   * Whether the request names what to act on.
   *
   * "edit greet.js" has a target; "edit the file" does not. The difference
   * decides whether a missing tool call should be retried or turned into one
   * specific question - retrying a request that never named a file just spends
   * another generation arriving at the same place.
   */
  hasTarget: boolean;
  /** Why, in a few words. Recorded in the audit and asserted in tests. */
  reason: string;
  /** Tools that would satisfy it, named in the failure message. */
  expects: string[];
};

/**
 * Openings that mean "tell me", whatever verbs follow.
 *
 * Checked first and decisively. "Explain how to build a task app" contains
 * "build", and without this it would be treated as a request to build one.
 */
const explanatoryOpeners = [
  "what", "why", "how", "when", "who", "where", "which",
  "explain", "describe", "summarise", "summarize", "compare",
  "tell me about", "help me understand", "do you know",
  "is it", "are there", "should i", "could you explain"
];

/** Verbs that act on this machine, grouped by what they act as. */
const actionVerbs: Array<{ kind: ActionKind; words: string[]; expects: string[] }> = [
  {
    kind: "check",
    // Before "execute", so "run the tests" is a check rather than raw shell.
    words: ["npm test", "npm run", "run the test", "run tests", "run npm",
      "typecheck", "type check", "lint", "smoke test", "run the build"],
    expects: ["run_command"]
  },
  {
    kind: "generate",
    words: ["build me", "build a", "build an", "make me", "create an app",
      "create a app", "generate an app", "write me an app", "scaffold"],
    expects: ["build_app"]
  },
  {
    kind: "write",
    words: ["edit", "change", "modify", "update", "fix", "rename", "move",
      "delete", "remove", "write", "create", "add", "append", "replace",
      "refactor", "patch"],
    expects: ["edit_file", "write_file", "change_app"]
  },
  {
    // A page on the web, named by its address. "fetch https://example.com
    // and tell me its heading" got "I'm sorry, but I can't fetch URLs.
    // That's not something I'm allowed to do" - no tool called, nothing to
    // push the model with, because a URL was no target to this classifier.
    kind: "read",
    words: ["fetch", "visit", "browse", "summarize http", "summarise http", "open http", "read http", "look at http",
      "what does http", "what is at http", "what's at http", "what's on http", "check http", "load http"],
    expects: ["fetch_url"]
  },
  {
    kind: "read",
    words: ["read", "open", "show me", "list", "search for", "find",
      "look at", "look in", "grep", "cat "],
    expects: ["read_file", "list_files"]
  },
  {
    kind: "execute",
    words: ["run ", "execute", "install", "start the", "launch", "compile"],
    expects: ["run_command"]
  }
];

/**
 * Uses of "run" that are English rather than instruction.
 *
 * A command names its own target - "run node --version" has nothing to look up
 * on disk - so execute cannot require a file the way edit does. That leaves the
 * ordinary senses of the word to exclude explicitly.
 */
const conversationalRun = /\brun (?:me through|by me|into|through|out of|a bit|late)\b|\bin the long run\b/;

/**
 * Where an order to run something puts the word: at the head of a clause, or
 * after the words that lead into an order - "please run", "then run", "can
 * you run", "I need to run", "quickly run".
 *
 * With anything else in front of it, "run" is what that thing does. Found
 * live on 4 October: "A farmer has 17 sheep and all but 9 run away. How many
 * are left?" was filed as an order to run a command. Qwen3 answered "The
 * farmer has 9 sheep left.", no command had been run, and so its answer was
 * thrown away and the reply was "Which command should I run? Give me the
 * exact command." The same went for "the buses run every 10 minutes", "I run
 * a small bakery" and "the tests run fine on my machine".
 */
const leadsIntoAnOrder =
  /(?:^|[.!?;:,(]\s*|\b(?:please|kindly|to|and|then|but|or|so|now|also|just|first|next|again|you|let'?s|go|gonna|should|must|can|could|would|will|shall|might|may|do|did|does|don'?t|not|never|always|\w+ly)\s+)$/;

/** What follows "run" when nothing is being run: "run away with me", "run around the block". */
const runsNothing = /^run (?:away|off|after|around|about|amok|wild|free|errands|for (?:office|president|cover|it|your))\b/;

function ordersARun(text: string): boolean {
  for (let at = text.indexOf("run "); at >= 0; at = text.indexOf("run ", at + 1)) {
    // Its own word: not the end of "rerun" or "overrun".
    if (at > 0 && text[at - 1] !== " ") continue;
    if (runsNothing.test(text.slice(at))) continue;
    if (leadsIntoAnOrder.test(text.slice(0, at))) return true;
  }
  return false;
}

/**
 * A drive path: a letter standing on its own, a colon, a slash - "D:/app",
 * "C:\Users". Not the end of a web address's scheme. Without the "on its
 * own", "https://example.com" read as the drive "s:" and the path
 * "//example.com", so every web address was also a file: a question about a
 * page went to the coding model, and had the file writers in reach.
 */
export const drivePath = /(?<![a-z])[a-z]:[\\/][^\s]+/i;

/** A web address, as it appears in a request. */
const webAddress = /\bhttps?:\/\/[^\s]+/i;

/** A web address, a drive path, a POSIX path, or a bare filename with an extension. */
const targetPatterns = [
  webAddress,
  drivePath,
  /(?:^|\s)\/[^\s]+\.[a-z0-9]{1,6}\b/i,
  /\b[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|html|py|ps1|bat|sh|yml|yaml|toml)\b/i
];

/** A real file path or a bare filename with an extension (not a bare URL). */
export function namesAFilePath(message: string): boolean {
  const text = message ?? "";
  return drivePath.test(text)
    || /(?:^|\s)\/[^\s]+\.[a-z0-9]{1,6}\b/i.test(text)
    || /\b[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|html|py|ps1|bat|sh|yml|yaml|toml)\b/i.test(text);
}

/**
 * Whether the request is about a knowledge-base document rather than a
 * workspace file. "save a document called Meeting Notes" is a document; "write
 * notes.txt" is a file. Caught live: the former ran write_file and saved
 * "Meeting Notes.txt" to the workspace instead of a document. Matches
 * "document" only as a noun (with an article or a naming verb), so the verb in
 * "document what it does" does not trigger it.
 */
export function mentionsDocument(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (/\bknowledge\s*base\b/.test(text)) return true;
  // An article or possessive, then up to three words (a title), then
  // "document" as the head noun: "a document", "my Roadmap document".
  return /\b(?:a|an|the|my|this|that|new|another|as\s+a|into\s+a)\s+(?:[\w'-]+\s+){0,3}documents?\b/.test(text)
    || /\bdocuments?\s+(?:called|titled|named|labell?ed)\b/.test(text);
}

/**
 * Something that looks like a command, rather than a request for one.
 *
 * "run node --version" carries its command; "run a command for me" does not.
 * Execute cannot use the file patterns above - a command names its own target
 * and usually touches no path at all.
 */
const commandPatterns = [
  /\b(?:npm|npx|pnpm|yarn|node|git|python|pip|dotnet|cargo|go|docker|tsc|eslint)\b/i,
  /\b\w+\s+--?\w/,            // any word followed by a flag: `node --version`
  /`[^`]+`/                    // or a command the user quoted
];

/** A named project or folder, for checks that need to know where to run. */
const projectPatterns = [
  drivePath,
  /\bthis (?:project|repo|repository|folder|directory)\b/i,
  /\bin ["'`]?[\w.-]+["'`]? (?:project|repo)\b/i
];

/**
 * What one specific question to ask when the request named no target.
 *
 * Kind-specific because a generic "which file do you mean?" is wrong for half
 * of these - nobody running `npm test` is being asked for a file, and asking
 * them for one reads as the assistant not having understood at all.
 */
export function clarificationFor(kind: ActionKind): string {
  switch (kind) {
    case "read":
      return "Which file or folder do you mean? Give me the path and I will read it.";
    case "write":
      return "Which file do you mean, and what should it say? Give me the path and the change.";
    case "execute":
      return "Which command should I run? Give me the exact command.";
    case "check":
      return "Which project should I run that in? Give me the folder.";
    case "generate":
      return "What should the app do? A sentence describing it is enough.";
  }
}

const negations = [" do not ", " don't ", " dont ", " never ", " without ", " no need to ", " not to ", " avoid ", " stop "];

export function negatedBefore(text: string, verb: string): boolean {
  const at = text.startsWith(verb) ? 0 : text.indexOf(` ${verb}`) + 1;
  if (at < 0) return false;
  let before = text.slice(Math.max(0, at - 40), at);
  for (const stop of [",", ";", ".", "!", "?"]) {
    const last = before.lastIndexOf(stop);
    if (last !== -1) before = before.slice(last + 1);
  }
  const padded = ` ${before} `;
  return negations.some((negation) => padded.includes(negation));
}

function startsWithExplanatory(text: string): boolean {
  return explanatoryOpeners.some((opener) => text.startsWith(`${opener} `) || text === opener);
}

/**
 * A request that opens as a question and names nothing to act on.
 *
 * Used to decide what the model is even allowed to reach for, which is a
 * stronger lever than checking the answer afterwards. "Explain how promises
 * work in javascript" called build_app and scaffolded a five-file "Javascript
 * App" into the workspace - the user asked for an explanation and got a
 * directory. Nothing downstream can undo that: by the time the reply is
 * checked, the files exist.
 *
 * Deliberately the narrow case. It is not "the classifier said action: false" -
 * that also covers "I need a task tracker", which names no verb and is a
 * perfectly good thing to build from. It is specifically a question opener with
 * no file, path or command anywhere in it.
 */
/**
 * Whether there is actually something to calculate.
 *
 * Decides whether the calculate tool is offered at all, in the same way
 * isExplanatoryQuestion decides whether build_app is. The tool's own
 * description says "use this for any sum - do not do arithmetic yourself",
 * which is right for a 7B model asked for 12.5 * 3 + 7 and wrong for
 * everything that merely contains a number. Offered unconditionally, it was
 * grabbed for "what comes next: 2, 6, 12, 20, 30, ?" and answered 80, and for
 * a syllogism about bloops and razzies - three calculate calls and the answer
 * "20". The same model, asked the same questions with no calculator in reach,
 * gets both right.
 *
 * So: a digit next to an operator, or a digit in the company of an arithmetic
 * word. A list of numbers separated by commas is a pattern to reason about,
 * not a sum, and does not qualify.
 */
export function looksArithmetic(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (!/\d/.test(text)) return false;

  // 12 + 7, 3*4, 10/2, 2^8, 15% of 80 (the "of" form is below), (12.5 * 3)
  const operatorBetweenNumbers = /\d\s*[+\-*/×÷^]\s*\d/;
  // "what is 15 percent of 80", "add 12 and 30", "the sum of 4 and 9"
  // And a unit conversion: "convert 5 miles to kilometers" is a multiplication
  // the model gets roughly right on its own and exactly right with the tool.
  const arithmeticWords =
    /\b(?:plus|minus|times|multiplied|divided|percent|per cent|% of|sum of|total of|add|subtract|multiply|divide|squared|cubed|square root|to the power|calculate|compute|how much is|convert|in (?:km|kilometers|kilometres|miles|meters|metres|feet|inches|pounds|kilograms|kg|lbs|celsius|fahrenheit))\b/;

  return operatorBetweenNumbers.test(text) || arithmeticWords.test(text);
}

/**
 * Whether a request is about dates - days, weeks, months, deadlines - so the
 * date tools are worth offering.
 *
 * Same reasoning as looksArithmetic. days_between and shift_date were offered
 * to everything, and "if a train leaves at 3pm and the trip takes 2 hours 30
 * minutes, when does it arrive?" got two failed shift_date calls (it moves by
 * whole days) and then "I'm sorry, but I can't assist with that." The same
 * model with no date tool in reach says 5:30pm.
 */
export function looksLikeDateMath(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  const dateWords =
    /\b(?:days?|weeks?|months?|years?|dates?|deadline|due|ago|from now|from today|until|till|tomorrow|yesterday|weekday|weekend|calendar|anniversary|birthday)\b/;
  const monthAndDay = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d/;
  const isoDate = /\b\d{4}-\d{2}-\d{2}\b/;
  return dateWords.test(text) || monthAndDay.test(text) || isoDate.test(text);
}

/**
 * Whether a request names a clock time, so shift_time is worth offering.
 *
 * "3pm", "3:15 PM", "15:00", "noon", "midnight". The model gets "3pm plus 2
 * hours 30 minutes" wrong on its own (it said 3:30 PM), and right with the
 * arithmetic done for it.
 */
export function looksLikeClockMath(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  return /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b|\b\d{1,2}:\d{2}\b|\bnoon\b|\bmidnight\b|\bo'clock\b/.test(text);
}

/**
 * Whether a request names a web address or asks for the web at all, so
 * fetch_url is worth offering.
 *
 * Offered to everything, fetch_url was called with a file path - "read
 * C:/.../notes.txt" became fetch_url("C:/.../notes.txt"), refused as not
 * http, and the file was never read.
 */
export function mentionsWeb(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  return /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|org|net|io|dev|co|gov|edu|uk|ai|app|me|info|xyz)\b|\b(?:url|website|web ?page|web ?site|webpage|link|online|internet|browse|fetch)\b/
    .test(text);
}

/**
 * Whether the request asks to consult the live web — "search", "look it up",
 * "google", or a question about current information the model cannot know from
 * training — so web_search is worth offering.
 *
 * Distinct from mentionsWeb, which fires when a URL or the word "web" appears;
 * this is about wanting a lookup even when no address is given. Deliberately
 * conservative, in keeping with how every tool here is offered by what the
 * request is actually about: it does not fire on a plain factual question
 * ("what is the capital of France" — the model answers that itself), and it
 * steps aside for a search of the user's own files, notes or memory so
 * web_search is never offered where search_files or search_memory is meant.
 */
export function wantsWebSearch(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (!text) return false;

  // Unambiguous "consult the internet" signals win outright.
  if (/\bgoogle\b/.test(text)) return true;
  if (/\b(?:on|from|across|over|around)\s+the\s+(?:web|internet)\b/.test(text)) return true;
  if (/\b(?:search|look)\s+(?:it\s+|this\s+|that\s+)?(?:up\s+)?online\b/.test(text)) return true;
  if (/\bweb\s?search\b/.test(text)) return true;

  // A bare "search"/"look up" is a web search only when it is not scoped to the
  // user's own files, notes or memory — those have their own tools.
  const localScope =
    /\b(?:my|the)\s+(?:files?|notes?|documents?|docs?|memor(?:y|ies)|workspace|folder|directory|codebase|repo(?:sitory)?|conversation|chat|history)\b/.test(text);
  if (!localScope && /\b(?:search\s+for|search|look\s+up|look\s+it\s+up|find\s+out)\b/.test(text)) return true;

  // Questions about live, changing information the model cannot have from training.
  if (/\b(?:latest|current|recent|newest|up[-\s]?to[-\s]?date|today'?s|this\s+week'?s)\b[\s\S]*\b(?:news|price|prices|stock|score|scores|results?|release|releases?|version|weather|forecast|events?|headlines?|standings?)\b/.test(text)) return true;
  if (/\b(?:news|headlines)\b/.test(text)) return true;

  // Live facts people ask for by name, with no "search" in the sentence: the weather, a price, a
  // score, a shop that is open. Found 2026-12-10: "what's the weather in Providence today" and
  // "what's the price of bitcoin" got no web tool at all, so the model answered from training.
  // Not when the request is to build something that merely mentions one ("build me a weather app").
  const buildingSomething = /\b(?:build|make|create|write|code|develop|design|generate|program)\b[^.!?]{0,40}\b(?:app|apps|site|website|page|program|script|bot|game|tool|widget|dashboard|function|component)\b/.test(text);
  if (!localScope && !buildingSomething) {
    if (/\b(?:weather|forecast|temperature\s+(?:in|at|outside)|rain(?:ing)?\s+(?:today|tonight|tomorrow))\b/.test(text)) return true;
    if (/\b(?:bitcoin|btc|ethereum|crypto|gold|silver|oil|gas)\s+price|\bprices?\s+of\s+(?:bitcoin|btc|ethereum|eth|gold|silver|oil|gas)\b|\bstock\s+price\b|\bexchange\s+rate\b/.test(text)) return true;
    if (/\bwho\s+won\b|\bfinal\s+score\b|\bscore\s+of\s+(?:the\s+)?(?:game|match)\b|\bstandings\b/.test(text)) return true;
    if (/\bnear\s+me\b|\bopen\s+(?:now|today|tonight)\b|\bwho\s+is\s+the\s+(?:current|new|latest)\b/.test(text)) return true;
    if (/\b(?:find|get|show|buy|order|compare)\b[^.!?]{0,60}\bonline\b/.test(text)) return true;
  }

  return false;
}

/**
 * Whether the request is to stop or close a running app, so the tools that
 * start or build things are withheld. Caught live: "stop the notes app" ran
 * stop_app (good) and then wandered into run_app twice, restarting nothing and
 * answering with run_app's "no app has been built" failure. stop_app is not a
 * machine-changing tool, so withholding those still leaves it in reach.
 */
export function wantsToStopAnApp(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (!text) return false;
  // A negated stop is not a stop request. build_app's own instruction says
  // "Do not stop at explaining what it would contain" - the word "stop" and the
  // word "app" both appear, and reading that as "stop the app" withheld
  // build_app and broke building entirely.
  if (/\b(?:do\s+not|don'?t|never|without|not)\s+(?:stop|clos|shut|kill|quit|halt|terminat)/.test(text)) return false;
  // The stop verb must sit just before an app reference ("stop the notes app"),
  // not merely somewhere in the same message ("stop at explaining ... app").
  return /\b(?:stop|close|shut\s*down|shutdown|kill|quit|halt|terminate)\b[^.!?]{0,24}\b(?:app|apps|application|server|site|website|preview)\b/
    .test(text);
}

/**
 * Whether the request asks to see a visual — a UI mockup or a diagram — so
 * render_mockup is worth offering. "show me a mockup of a login screen",
 * "diagram how the build works", "wireframe a dashboard".
 *
 * Scoped to visual intent: it does not fire on "show me my files" (that is a
 * listing) or "show me the weather" (that is a lookup), because the nouns it
 * looks for are screens, layouts and diagrams, not data.
 */
export function wantsRendering(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  if (!text) return false;

  // Strong, unambiguous verbs and nouns for producing a visual.
  if (/\b(?:mock\s?up|wireframe|wire-frame|blueprint)\b/.test(text)) return true;
  if (/\b(?:render|sketch|draw|diagram|visuali[sz]e)\b/.test(text)) return true;

  // "show me a design / screen / layout ...", "design a login screen".
  const visualNoun =
    "(?:mock\\s?up|design|screen|page|layout|wireframe|diagram|ui|interface|dashboard|prototype|concept|form|homepage|landing\\s+page|site|website)";
  if (new RegExp(`\\bshow\\s+(?:me\\s+|us\\s+)?(?:a|an|the|my)?\\s*${visualNoun}\\b`).test(text)) return true;
  if (new RegExp(`\\bdesign\\s+(?:me\\s+)?(?:a|an|the)?\\s*\\w*\\s*${visualNoun}\\b`).test(text)) return true;

  return false;
}

/**
 * Whether a request is about something happening on a schedule, so
 * add_schedule is worth offering.
 *
 * It was the one tool that changes something and was offered to every request
 * that was not a question. Live, "give me a name for my cat" reached the model
 * with it in reach, and the reply was "I've set up a daily reminder for 9:00
 * AM" - a real schedule, saved, that would have fired every morning. Every
 * other tool like it is offered by what the request is about: remember only
 * when asked to remember, the web only for a lookup, build_app only for a
 * build. This puts scheduling on the same footing, anywhere in the sentence:
 * "set up a daily reminder at 8am" opens with "set", and still asks for one.
 */
export function mentionsScheduling(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  return /\b(?:schedul\w*|remind(?:er|ers|ing)?|recurring|repeat(?:ing|edly)?|daily|weekly|hourly|nightly|monthly|weekdays?|routine|cron|alarm|every\s+(?:day|morning|afternoon|evening|night|week|weekday|weekend|month|hour|minute|\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?))|each\s+(?:day|morning|evening|night|week|weekday|month)|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b/.test(text)
    || /\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)/.test(text);
}

/**
 * Whether a request is about a video, so make_video is worth offering.
 *
 * The same gap as the scheduler's: offered to every request that was not a
 * question, so asked for a name for a cat, the model rendered a nineteen-second
 * motion-graphics video. Rendering takes a minute of the machine and writes a
 * file nobody asked for; it belongs to requests that mention one.
 */
export function mentionsVideo(message: string): boolean {
  return /\b(?:videos?|clips?|animat(?:ion|ions|ed|e)|motion[- ]graphics?|mp4|movie|trailer|explainer|slideshow|reel)\b/i
    .test(message ?? "");
}

/**
 * Whether a request is about a video of a song, so make_music_video is worth
 * offering - and make_video, which makes narrated slides, is not. A song is
 * named (music, a song, an mp3, lyrics) and a video or its like is asked for
 * ("a music video", "a video for my song", "turn this mp3 into a clip"), or
 * the thing wanted is a visualizer or a karaoke or lyric video by name.
 */
export function mentionsMusicVideo(message: string): boolean {
  const text = message ?? "";
  if (/\b(?:visuali[sz]er|visuali[sz]ation|karaoke|lyric\s+video)\b/i.test(text)) return true;
  return /\b(?:music|songs?|mp3|tracks?|lyrics?|album|audio)\b/i.test(text)
    && /\b(?:videos?|clips?|mp4)\b/i.test(text);
}

const fileKindNamed = /\b(?:docx|pdfs?|word\s+(?:doc|docs|document|documents|file|files)|ms[- ]?word|microsoft\s+word|(?:in|as|into|to)\s+(?:a\s+)?(?:ms\s+|microsoft\s+)?word)\b/i;
const makingAFile = /\b(?:make|made|create|generate|produce|prepare|draft|write|compose|build|design|put|turn|convert|export|save|print|give|send|output|type\s+up)\b/i;
const thingsKeptAsFiles = /\b(?:resume|r[eé]sum[eé]|cv|curriculum\s+vitae|invoice|report|proposal|contract|agreement|brochure|newsletter|certificate|agenda|handout|worksheet|syllabus|business\s+plan|lesson\s+plan|press\s+release|(?:meeting\s+)?minutes|white\s*paper|one[- ]?pager|itinerary)\b/i;
const creatingOne = /\b(?:make|create|generate|produce|prepare|draft|write|compose|build|design|put\s+together|type\s+up|need|want)\b/i;

/**
 * Whether a request asks for a file to be made - a Word document, a PDF, or a
 * report, resume or invoice, which are files before they are anything else -
 * so make_document is worth offering.
 *
 * Not for words to read. "Write me a cover letter" or "write a two-sentence
 * description" is answered in the reply; the same words with "as a Word
 * document" name a file. Offered when a kind of file the tool makes is named
 * with something being made, or one of the things people keep as a file is
 * being created. Plain text and Markdown files are not a trigger: asked for
 * "a text file called notes.txt", write_file is the tool, and having two
 * for one job was a way to get the wrong one.
 */
export function wantsAFileMade(message: string): boolean {
  const text = message ?? "";
  if (fileKindNamed.test(text) && makingAFile.test(text)) return true;
  return thingsKeptAsFiles.test(text) && creatingOne.test(text);
}

const spreadsheetNamed = /\b(?:xlsx|excel|spreadsheets?|workbooks?|worksheets?)\b/i;
const thingsKeptAsSpreadsheets = /\b(?:budget|timesheet|time\s+sheet|gradebook|grade\s+book|ledger|roster|payroll|cash\s*flow|amortization)\b/i;

/**
 * Whether a request asks for a spreadsheet to be made - an Excel file, or a
 * budget, timesheet or gradebook, which are spreadsheets before they are
 * anything else - so make_spreadsheet is worth offering.
 *
 * A table to read in the reply needs no file, so a bare "csv" is not a trigger:
 * "save these rows to data.csv" is a text file, and write_file does it.
 */
export function wantsASpreadsheetMade(message: string): boolean {
  const text = message ?? "";
  if (spreadsheetNamed.test(text) && makingAFile.test(text)) return true;
  return thingsKeptAsSpreadsheets.test(text) && creatingOne.test(text);
}

const presentationNamed = /\b(?:pptx|power\s*points?|slide\s*decks?|slideshows?|slides|presentations?|keynote|(?:pitch|sales|investor)\s+decks?)\b/i;

/**
 * Whether a request asks for a presentation to be made - slides, a slide deck,
 * a PowerPoint or a pitch deck - so make_presentation is worth offering.
 *
 * "Deck" alone is not a trigger: it is a deck of cards and a deck on a house
 * as often as it is slides, and "slide" is a verb. Nor is a presentation in the
 * sense of one given aloud without something being made: "how do I open a
 * presentation" has no verb that makes a file.
 */
export function wantsAPresentationMade(message: string): boolean {
  const text = message ?? "";
  return presentationNamed.test(text) && (makingAFile.test(text) || creatingOne.test(text));
}

const mediaFileNamed = /[\w)\]-]\.(?:mp3|wav|m4a|aac|flac|ogg|opus|wma|aiff?|mp4|m4v|mov|mkv|webm|avi|mpe?g|3gp|wmv)\b/i;
const mediaFormatWord = "(?:mp3|wav|wave|m4a|aac|flac|ogg|opus|mp4)";
const conversionVerbs = /\b(?:convert|transcode|re-?encode|trim|crop|cut|shorten|compress|shrink|resample|extract|rip|strip)\b/i;
/** Up to `max` characters of the same sentence: not across a full stop, but across the dot in a file name ("neon.flac"). */
const withinTheSentence = (max: number) => `(?:[^.?!\\n]|\\.(?=\\w)){0,${max}}`;
const makingIntoAFormat = new RegExp(`\\b(?:convert|transcode|re-?encode|turn|change|make|save|export|encode|put|render|give|get|need|want)\\b${withinTheSentence(60)}\\b(?:into|to|as)\\s+(?:an?\\s+|the\\s+)?\\.?${mediaFormatWord}\\b`, "i");
const pullingOutTheSound = new RegExp(`\\b(?:extract|rip|pull|get|take|strip|save|grab)\\b${withinTheSentence(30)}\\b(?:audio|sound|soundtrack)\\b${withinTheSentence(30)}\\b(?:from|out of|of)\\b`, "i");
const aboutAMusicVideo = new RegExp(`\\b(?:music|lyric)\\s+videos?\\b|\\bvisuali[sz]er\\b|\\bkaraoke\\b|\\bvideo\\b${withinTheSentence(20)}\\b(?:of|for|from|with)\\b${withinTheSentence(20)}\\b(?:song|track|album)\\b`, "i");

/**
 * Whether a request asks for an audio or video file to be converted, trimmed or
 * stripped of its picture - "convert song.wav to mp3", "extract the audio from
 * clip.mp4", "trim intro.mp3 to the first 30 seconds" - so convert_media is
 * worth offering.
 *
 * It takes a file named, or a format to make it into, with a verb that changes
 * one: "make a video about cats" names neither, and a music video made from a
 * song is make_music_video's, whatever formats the request mentions.
 */
export function wantsMediaConverted(message: string): boolean {
  const text = message ?? "";
  if (aboutAMusicVideo.test(text)) return false;
  // "Convert this story to an mp3" is words to read out (speak_to_file), not a file to convert.
  if (!mediaFileNamed.test(text) && (somethingToSay.test(text) || theWordsFollow.test(text))) return false;
  if (pullingOutTheSound.test(text) || makingIntoAFormat.test(text)) return true;
  return conversionVerbs.test(text) && mediaFileNamed.test(text);
}

const imageFileNamed = /[\w\-. ()]+\.(?:png|jpe?g|webp|bmp|gif|tiff?)\b/i;
const editingAPicture = /\b(?:resize|re-?size|shrink|downsize|enlarge|upscale|scale\s+(?:down|up)|crop|rotate|flip|mirror|compress|optimi[sz]e|gr[ae]yscale|desaturate|(?:half|double|twice|a\s+third|a\s+quarter)\s+(?:of\s+)?(?:the|its)\s+size|\d{2,5}\s*(?:px|pixels?)\s+(?:wide|high|tall)|to\s+\d{1,4}\s*(?:%|percent)|(?:black\s*(?:and|&)\s*white)|make\s+(?:[\w.()\-]+\s+){0,3}?(?:smaller|bigger|larger|square|lighter|black\s*(?:and|&)\s*white|gr[ae]y)|turn\s+(?:[\w.()\-]+\s+){0,3}?(?:around|sideways|upright|upside\s+down|90|180|270)|save\s+(?:[\w.()\-]+\s+){0,3}?as\s+(?:an?\s+)?\.?(?:png|jpe?g|webp)|convert\s+(?:[\w.()\-]+\s+){0,3}?(?:to|into)\s+(?:an?\s+)?\.?(?:png|jpe?g|webp))\b/i;
const aPictureOfTheirs = /\b(?:my|this|that|the|these|those|attached|saved|downloaded)\s+(?:\w+\s+){0,2}?(?:photos?|pictures?|images?|screenshots?|logos?|pics?|selfies?|headshots?|jpe?gs?|pngs?)\b/i;
const notPictureEditing = /\b(?:css|html|react|component|canvas|svg|div|function|javascript|typescript|website|web\s*page|app|cartoon|anime|painting|style|stable\s+diffusion|prompt)\b/i;

/**
 * Whether a request asks to edit a picture the person already has - resize it, cut it to a shape,
 * turn it, make it black and white, compress it, save it as another kind - so edit_image is worth
 * offering. A picture named by its file, or called "my photo" / "this screenshot", with a verb that
 * changes one. Not a new picture made from words (make_picture), not code that resizes images, and
 * not a question about how it is done.
 */
export function wantsImageEdited(message: string): boolean {
  const text = message ?? "";
  if (asksWhatItIs.test(text) || notPictureEditing.test(text)) return false;
  if (!editingAPicture.test(text)) return false;
  return imageFileNamed.test(text) || aPictureOfTheirs.test(text);
}

const speechFileFormat = "(?:mp3|wav|m4a|flac|ogg|opus)";
const makingWord = /\b(?:make|create|generate|produce|record|need|want|save|export|get|give|do)\b/i;
const sayingVerbs = /\b(?:read|say|speak|narrate|voice|record|dictate)\b/i;
const intoAnAudioFile = new RegExp(`\\b(?:into|to|as|in)\\s+(?:an?\\s+|the\\s+)?(?:(?:audio|sound|voice|speech)\\s+(?:file|recording|clip)s?|speech|audio|${speechFileFormat})\\b`, "i");
const somethingToSay = /\b(?:this|the|my|that|these|following|above|below|it)\b[^.?!\n]{0,40}\b(?:text|words?|story|script|poem|article|essay|message|note|document|paragraphs?|speech|reply|answer|summary|transcript|lines?)\b/i;
const anAudioVersion = /\b(?:make|create|generate|produce|record)\s+(?:me\s+)?(?:an?\s+)?(?:audio|voice|speech|spoken)\s*(?:file|recording|clip|version)?\s+(?:of|from|for|with|reading|saying|that\s+(?:says|reads|goes))\b/i;

// "Turn this into an audio file: The meeting moved to Friday." names no kind of text; the words are simply given after it.
const theWordsFollow = new RegExp(`\\b(?:turn|convert|make|put|save|export)\\s+(?:this|that|these|the\\s+following)\\s+(?:into|to|as|in)\\s+(?:an?\\s+|the\\s+)?(?:(?:audio|sound|voice|speech)\\s+(?:file|recording|clip)s?|speech|audio|${speechFileFormat})\\b[^.?!\\n:"]{0,40}[:"]\\s*\\S`, "i");

/**
 * Whether a request asks for text to be read out into an audio file - "read this to an mp3", "make an audio file of this
 * story in the Jarvis voice", "turn this into speech and save it as a wav", a voiceover or an audiobook - so speak_to_file
 * is worth offering.
 *
 * A file is the point: "read this aloud" is what the screen already does with a reply. And an audio file named
 * ("convert song.wav to mp3") is something to convert, not text to say.
 */
export function wantsSpeechFile(message: string): boolean {
  const text = message ?? "";
  if (mediaFileNamed.test(text)) return false;
  if (/\btext[- ]to[- ]speech\b|\btts\b/i.test(text) && makingWord.test(text) && /\b(?:file|mp3|wav|m4a|flac|ogg|opus|audio|recording)\b/i.test(text)) return true;
  if (/\b(?:voice-?over|narration|audiobook|audio\s+book)\b/i.test(text) && /\b(?:make|create|generate|produce|record|need|want)\b/i.test(text)) return true;
  if (anAudioVersion.test(text) || theWordsFollow.test(text)) return true;
  if (intoAnAudioFile.test(text) && (sayingVerbs.test(text) || (/\b(?:turn|convert|make|put|save|export)\b/i.test(text) && somethingToSay.test(text)))) return true;
  return false;
}

const transcribing = /\btranscri(?:be|bes|bed|bing|pt|pts|ption|ptions)\b/i;
const subtitleWords = /\b(?:subtitles?|sub-?titled?|closed\s+captions?|captions?)\b/i;
const somethingToWatch = /\b(?:video|clip|film|movie|recording|footage|lecture|talk|podcast)\b/i;
const aRecording = /\b(?:recordings?|voice\s+(?:memo|note|message)s?|audio\s+files?|podcast|interview|lecture|phone\s+call)\b/i;
const intoWords = /\b(?:into|to|as)\s+(?:plain\s+)?text\b|\b(?:write|type|put)\s+(?:it\s+|that\s+|this\s+)?(?:out|down|up)\b|\bwhat(?:'s|\s+is|\s+was|\s+do|\s+does|\s+did|\s+are|\s+were)\b[^.?!\n]{0,40}\b(?:said|say|says|saying)\b/i;
const buildingOne = /\b(?:app|application|website|program|script|function|library|api|service|software|tool)\b/i;

/**
 * Whether a request asks for the speech in a recording to be written out - "transcribe
 * meeting.mp3", "turn this recording into text", "subtitles for clip.mp4", "what do they say in
 * interview.m4a" - so transcribe_file is worth offering.
 *
 * A file named, or a word for a recording, with a word for writing it out. Not a program that
 * transcribes ("build me a transcription app"), not a question about what the word means, not a
 * music video with its lyrics on it, and not a caption for a picture, which has no recording in it.
 */
export function wantsTranscript(message: string): boolean {
  const text = message ?? "";
  if (aboutAMusicVideo.test(text)) return false;
  const named = mediaFileNamed.test(text);
  if (!named && (buildingOne.test(text) || asksWhatItIs.test(text))) return false;
  if (transcribing.test(text)) return true;
  if (subtitleWords.test(text) && (named || somethingToWatch.test(text))) return true;
  return (named || aRecording.test(text)) && intoWords.test(text);
}

/**
 * Whether a request is about this computer or its software at all, so the
 * shell is worth offering.
 *
 * run_command was offered to every request while machine access was on, and
 * the model reached for it on requests that had nothing to do with the
 * machine. Live, "Plan tonight's stream: two hours of a survival game" ran
 * `stream-cli` three times on one run and `echo Starting a two-hour survival
 * game stream.` on another, and answered with neither a plan nor anything
 * true; "Give me three openings for a blog post" ran Get-PSDrive. Every other
 * tool here is offered by what the request is about, and the shell, the one
 * that can do anything, was the exception.
 *
 * Broad on purpose: anything naming a command, a path, a program, a port, a
 * file or folder, a device or the machine itself keeps it. Missing one costs
 * an answer that says it cannot check; offering it to a poem costs a command
 * nobody asked for.
 */
export function mentionsTheMachine(message: string): boolean {
  const text = message ?? "";
  if (commandPatterns.some((pattern) => pattern.test(text)) || targetPatterns.some((pattern) => pattern.test(text))) return true;
  return /\b(?:computer|pc|machine|laptop|desktop|system|windows|linux|mac(?:os)?|os|operating system|process|processes|pid|ports?|services?|daemon|servers?|programs?|apps?|applications?|software|install(?:ed|ing)?|uninstall\w*|updates?|upgrade\w*|versions?|packages?|dependenc(?:y|ies)|modules?|drivers?|disks?|drives?|storage|folders?|director(?:y|ies)|files?|paths?|environment|env|variables?|registry|network|wi-?fi|ethernet|ip|dns|ping|internet|connection|bandwidth|firewall|hostname|localhost|cpu|gpu|ram|memory|battery|temperature|uptime|username|account|clipboard|screen|display|monitor|usb|bluetooth|printer|audio|sound|volume|git|repo|repository|branch|commit|docker|container|vm|wsl|terminal|shell|commands?|console|powershell|cmd|bash|scripts?|cli|run|running|execute|launch|kill|restart|reboot|shutdown|compile|build|tests?|lint|logs?|errors?|crash\w*|listening|open|opened|node|npm|python|java|browser|chrome|firefox|edge|steam)\b/i
    .test(text);
}

/**
 * Whether a request with no recognised verb still asks for software to be
 * made - "I need a task tracker", "make a snake game", "plan an app for my
 * workouts" - so build_app and plan_app are worth offering.
 *
 * They were offered to every request the classifier found no verb in. Live,
 * "Plan tonight's stream: two hours of a survival game" called plan_app on
 * three runs out of three, and on one of them built and wrote a broken app
 * called "Tonight S Stream Two Hours" into the workspace. The thing to build
 * has to be named, close to the word asking for it.
 */
export function wantsSomethingBuilt(message: string): boolean {
  return /\b(?:make|build|create|write|code|develop|design|scaffold|generate|need|want|plan)\b(?:\s+(?:me|us|myself))?\s+(?:(?:a|an|the|my|some|another|new|simple|small|little|basic|quick)\s+)*(?:[\w-]+\s+){0,3}?(?:app|apps|application|tool|tracker|website|site|webpage|web page|landing page|homepage|home page|portfolio|blog|dashboard|api|program|calculator|timer|todo list|to-do list|game|quiz|survey|form|bot|extension|editor|converter|generator|manager|organizer|organiser|journal|portal|cli)\b/i
    .test(message ?? "");
}

/**
 * Whether a request asks for something to be started - run, open, launch,
 * play - so run_app is worth offering.
 *
 * Live, "Plan tonight's stream: two hours of a survival game" started the
 * workspace's snake-game and answered "the game should be running at
 * localhost:59312". A plan was asked for; nothing was asked to start.
 */
export function asksToStartSomething(message: string): boolean {
  return /\b(?:run|open|launch|start|restart|serve|preview|play|load|boot|fire up|spin up|bring up|pull up|show me the app)\b/i
    .test(message ?? "");
}

/**
 * Whether a request asks for a text or an email to be sent to someone, so
 * send_text and send_email are worth offering.
 *
 * Narrow on purpose, because "text" and "email" are mostly nouns here: a text
 * file, an email address, the message in an error. It takes an order to send
 * one ("send mom a text", "shoot an email to the team"), or the verb with
 * somebody after it ("text 555-010-0123", "email my boss", "text Sam saying I'm
 * late"). Offering them is never sending: both are held for the user's
 * approval of the exact message first.
 */
const notARecipient = "(?:file|files|box|editor|field|input|format|size|colou?r|string|area|block|wrap|search|address|addresses|account|accounts|inbox|server|settings|header|headers|client|app|thread|threads|chain|list|log|logs|queue|history|body|id)\\b";
const sendOrder = /\b(?:send|shoot|fire\s+off|drop)\b[^.?!]{0,40}?\b(?:an?\s+)?(?:text|texts|sms|message|email|e-mail)\b(?!\s+(?:file|files|address|addresses|log|logs)\b)/i;
const verbToSomeone = new RegExp(
  "\\b(?:text|sms|e-?mail|message)\\s+(?!" + notARecipient + ")"
  + "(?:my\\s+[a-z]+|mom|mum|dad|him|her|them|\\+?\\d[\\d\\s().-]{5,}\\d|[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+"
  + "|(?:(?:the|my|our)\\s+)?[a-z]+\\s+(?:saying|that|to\\s+say|and\\s+(?:say|tell|ask|let)|about|asking|telling|letting))",
  "i"
);

/**
 * Whether a request is about an image - a screenshot, a photo, a .png - so
 * look_at_image is worth offering. It loads a second model, so it is not
 * offered to requests that have nothing to look at.
 */
export function mentionsAnImage(message: string): boolean {
  return /\b(?:image|images|picture|pictures|photo|photos|screenshot|screenshots|screen shot|scanned|png|jpe?g|gif|webp|bmp)\b|\.(?:png|jpe?g|gif|webp|bmp)\b/i
    .test(message ?? "");
}

const pictureNoun = String.raw`(?:pictures?|images?|photos?|photographs?|paintings?|illustrations?|artworks?|drawings?|portraits?|wallpapers?|posters?|album\s+covers?|cover\s+art|concept\s+art|digital\s+art|fan\s*art|pixel\s+art|art)`;
const makesAPicture = new RegExp(
  String.raw`\b(?:make|makes|making|create|generate|draw|paint|render|produce|design|sketch|illustrate|imagine|give\s+me|show\s+me|need|want|get\s+me)\b[^.?!\n]{0,40}?\b` + pictureNoun + String.raw`\b`,
  "i"
);
/** "Draw a cat", "paint me a sunset": the verb alone, at the start, is a picture to make. */
const drawsSomething = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:draw|paint|illustrate)\s+(?:me\s+|us\s+)?(?:a|an|the|some|my|our|two|three|\d+)\b/i;
/** What render_mockup draws (screens, layouts, diagrams, charts), not a picture. */
const aDiagram = /\b(?:mock\s?ups?|wire-?frames?|diagrams?|flow\s?charts?|charts?|graphs?|blueprints?|layouts?|dashboards?|interfaces?|ui|screens?|web\s?pages?|websites?|landing\s+pages?|org\s+charts?|svg|uml|schematics?)\b/i;
/** A picture there already: to look at, describe or change, not to make. */
const aPictureThereAlready = /\b(?:this|that|the\s+attached|attached|my|in\s+the|in\s+this|from\s+(?:the|this|my))\s+(?:pictures?|images?|photos?|screenshots?)\b|\.(?:png|jpe?g|gif|webp|bmp)\b/i;

/**
 * Whether a request asks for a new picture made from words - "make me a picture of a lighthouse at
 * sunset", "paint a cat in a spacesuit", "generate a wallpaper of a forest" - so make_picture is
 * worth offering, and the request goes to it rather than to the model that looks at pictures.
 *
 * Not a diagram, a chart or a mock-up of a screen: render_mockup draws those, as a drawing it can
 * reason about. And not a picture already there ("what is in this photo?", "describe cat.png").
 */
export function wantsAPictureMade(message: string): boolean {
  const text = (message ?? "").trim();
  if (!text || aDiagram.test(text) || aPictureThereAlready.test(text)) return false;
  return makesAPicture.test(text) || drawsSomething.test(text);
}

/**
 * Whether a request asks for a summary - of a document, a file, a report -
 * so summarize_document is worth offering. It reads every part of a long
 * document through the model, which takes a while, so it is not offered to a
 * request that only wants to look at something.
 */
export function wantsASummary(message: string): boolean {
  return /\b(?:summari[sz]e|summari[sz]ing|summary|summaries|tl;?dr|key points|main points|key takeaways|takeaways|the gist|gist of|recap of|overview of|boil (?:it|this|that) down|sum (?:it|this|that) up)\b/i
    .test(message ?? "");
}

export function wantsToSendAMessage(message: string): boolean {
  const text = message ?? "";
  return sendOrder.test(text) || verbToSomeone.test(text);
}

/** "reply with just the code", "in the chat", "don't save it to a file": where the answer goes, said outright. */
const replyOnly =
  /\b(?:reply|respond|answer)\s+(?:back\s+)?(?:only\s+|just\s+)?with\b|\bjust\s+(?:give\s+me\s+)?the\s+(?:code|text|words|answer)\b|\b(?:in|into)\s+(?:the|your|this)\s+(?:chat|reply|response|answer)\b|\bhere\s+in\s+(?:the\s+)?chat\b|\b(?:don'?t|do\s+not|no\s+need\s+to|without)\s+(?:sav(?:e|ing)|writ(?:e|ing)|creat(?:e|ing)|mak(?:e|ing)|edit(?:ing)?)\b[^.?!\n]{0,30}\bfiles?\b/i;

/**
 * An order to compose something that is read rather than kept: a story, a
 * poem, a description, a function. The thing asked for has to come soon
 * after the verb, in the same sentence: "create the config. Then write a
 * note about it" is not an order for a note.
 *
 * Histories, chapters, books and the like added on 2026-12-03 (not reports or papers: those are how
 * a Word document is asked for, see wantsAFileMade): on the card, "Write a very
 * long, detailed 3000-word history of the printing press, chapter by chapter" was taken for file
 * work, the model was pressed to call a writer, and the reply was "nothing was written".
 */
const composesWords =
  /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:write|compose|draft|tell|give|make\s+up|come\s+up\s+with|create|generate)\b[^.?!\n]{0,80}?\b(?:stor(?:y|ies)|tales?|poems?|haikus?|limericks?|sonnets?|essays?|paragraphs?|sentences?|descriptions?|slogans?|taglines?|headlines?|captions?|jokes?|riddles?|speech(?:es)?|toasts?|letters?|emails?|messages?|texts?|repl(?:y|ies)|responses?|summar(?:y|ies)|outlines?|lists?|checklists?|bios?|blurbs?|reviews?|tweets?|posts?|articles?|introductions?|conclusions?|dialogues?|lyrics|songs?|pitch(?:es)?|explanations?|definitions?|translations?|names?|titles?|plans?|recipes?|functions?|snippets?|regex(?:es)?|regular\s+expressions?|one-liners?|announcements?|invitations?|greetings?|wishes|apolog(?:y|ies)|memos?|notices?|quotes?|mottos?|adverts?|advertisements?|eulog(?:y|ies)|vows|cards?|histor(?:y|ies)|chapters?|novels?|novellas?|books?|guides?|narratives?|pieces?|overviews?|biograph(?:y|ies)|chronicles?|fables?|sagas?|screenplays?|monologues?|verses?)\b/i;

/**
 * A note written to someone is a piece of writing too: "a thank-you note",
 * "a note to my landlord". Found live on 4 October: "Draft a two-line
 * thank-you note to a neighbour who watered my plants." was saved - as a
 * document twice, once as a file outside the workspace - and the reply was
 * "You're welcome!" with none of the note in it.
 *
 * Not every note: "take a note", "a note to self" and "a note to call the
 * plumber" are things to keep. So it has to be a kind of note people send, or
 * a note to or for somebody.
 */
const composesANote = new RegExp(
  String.raw`^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:write|compose|draft)\b[^.?!\n]{0,60}?\b(?:`
  + String.raw`(?:thank[- ]?you|apology|sick|love|farewell|welcome|condolence|sympathy|congratulations?|get[- ]well)\s+notes?\b`
  + String.raw`|notes?\s+(?:to|for)\s+(?:(?:my|our|the|a|an|his|her|their|your)\s+(?!self\b|notes?\b|documents?\b|docs\b|files?\b|knowledge\b)|(?:everyone|all|whoever|someone|mum|mom|dad)\b)`
  + String.raw`)`,
  "i"
);
/** The same, to somebody named: "a note to Priya". The capital is what says it is a name, so this one reads the case. */
const composesANoteToAName = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:write|compose|draft)\b[^.?!\n]{0,60}?\bnotes?\s+(?:to|for)\s+[A-Z][a-z]+/;

/**
 * "...and save it", "store that as a note", "write it down": the words are to
 * be kept after all. Not "keep it short" or "put it simply", which are about
 * the writing, and not "a store that sells...", which is a shop.
 */
const keepsTheWords =
  /(?<!\b(?:a|an|the|my|your|our|this|that)\s+)\b(?:save|store|export)\s+(?:it|that|this|them|those|these)\b|\b(?:save|saved|store|stored|export|exported)\s+(?:as|to|in|into)\b|\b(?:and|then)\s+(?:save|store|export)\b|\b(?:to|into|in|as)\s+(?:a|an|the|my)\s+(?:new\s+)?(?:document|note)\b|\bwrite\s+(?:it|that|this|them)\s+(?:to|into|down)\b/i;

/** A file, a folder or the workspace is mentioned: there may be something to put there. */
const namesAPlaceOnDisk = /\b(?:files?|folders?|director(?:y|ies)|workspace)\b/i;

/**
 * Whether the request asks for words to read in the reply, rather than for
 * something to be put on disk.
 *
 * "Write a very long story about a lighthouse keeper" was answered, with the
 * file writers on offer, by a write_file call carrying the story: the screen
 * showed nothing while it was written, a file nobody asked for appeared in
 * the workspace, and one run wrote for three minutes until the time limit
 * ended it. "Write a function... Reply with just the code" saved the function
 * as a file as well. Either the request says so outright, or it orders a
 * piece of writing and says nothing of keeping it or of anywhere to put it.
 *
 * Only for a request that names no file: one that does is an order to write
 * that file, and the caller decides it before asking this.
 */
export function asksForWordsInTheReply(message: string): boolean {
  const text = (message ?? "").trim();
  if (replyOnly.test(text)) return true;
  const composes = composesWords.test(text) || composesANote.test(text)
    // Its opening word may be capitalised or not; the name after "to" has to be.
    || composesANoteToAName.test(text.charAt(0).toLowerCase() + text.slice(1));
  // A file named by its path ("... to rome.md") is a place to keep the words, as "a file" is.
  return composes && !keepsTheWords.test(text) && !namesAPlaceOnDisk.test(text) && !namesAFilePath(text);
}

/**
 * Whether a request asks for code to be written for the reply - a function,
 * a one-liner, a script, a query, a command - rather than for anything to be
 * run, so run_command is not offered.
 *
 * Naming a language is enough for mentionsTheMachine ("python" is in its
 * list, for "what version of python is installed?"), so the shell was on
 * offer. Live on 2026-10-18, "Write a one-line Python function that reverses
 * a string." on the 3B: it ran the definition as a shell command and answered
 * that "the function is not recognized as a valid command"; a second run
 * looped through tools until it gave up. The code was the answer.
 *
 * Not when a file is named (writing it is file work) or when the request also
 * asks for the thing to be run.
 */
export function asksForCodeInTheReply(message: string): boolean {
  const text = (message ?? "").trim();
  if (!text || namesAFilePath(text)) return false;
  if (/\b(?:and|then)\s+(?:then\s+)?(?:run|execute|launch|test|try)\b|\b(?:run|execute|launch|test|try)\s+(?:it|that|them|this)\b/i.test(text)) return false;
  return /\b(?:write|show|give|make|create|draft|generate|code|need|want)\b(?:\s+(?:me|us))?\s+(?:(?:a|an|the|some|another|short|simple|quick|small|one-line|one line|single-line)\s+)*(?:[\w+#.-]+\s+){0,3}?(?:function|method|one-?liner|snippet|regex|regular expression|query|class|script|command|example|lambda|loop)s?\b/i
    .test(text);
}

/**
 * A request to reshape something already said - "make that answer one
 * sentence", "say it more simply", "translate that to French" - so nothing
 * that writes is offered.
 *
 * The answer is a rewrite of the last reply, in the reply. Live, "Make that
 * answer one sentence." saved a document called daily-log.txt reading "Today
 * was a productive day." Asking for a file, a save or an app is a different
 * request and keeps its tools.
 */
export function reshapesAnEarlierReply(message: string): boolean {
  const text = (message ?? "").toLowerCase().trim();
  if (!text || namesAFilePath(text) || mentionsDocument(text)) return false;
  if (/\b(?:file|files|save|saved|document|write|store|app|project|website|page|folder|schedule|remind)\b/.test(text)) return false;
  return /^(?:(?:please|can you|could you|now|ok(?:ay)?|and)\s+)*(?:make|turn|put|rewrite|rephrase|reword|shorten|simplify|summari[sz]e|condense|expand|translate|say|explain|repeat)\s+(?:that|this|it|your (?:last )?(?:answer|reply|response))\b/.test(text)
    || (/\b(?:that|your|the last) (?:answer|reply|response)\b/.test(text)
      && /\b(?:shorter|longer|simpler|one sentence|one line|bullets?|bullet points|plain(?:er)? (?:english|words)|again|briefly)\b/.test(text));
}

/**
 * Whether a request asks how the machine itself is doing - processor, memory,
 * graphics card, disk space, network, uptime - so system_status is worth
 * offering.
 *
 * "memory" on its own is the assistant's memory ("what's in your memory"), so
 * it counts only as RAM wording: memory usage, how much memory, free memory.
 * A temperature counts only next to a part of the computer, or "what's the
 * temperature" would be answered with the graphics card's.
 */
export function asksAboutMachineState(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  // The tool asked for by its own name ("run system_status") is the same request as "how's my PC doing?".
  return /\b(?:cpu|processor|ram|vram|gpu|graphics card|video card|uptime|bandwidth|system_status)\b/.test(text)
    || /\bmemory (?:usage|use|used|in use|left|free|available|load|pressure)\b|\b(?:free|available|used|system) memory\b|\bhow much memory\b/.test(text)
    || /\b(?:disk|drive|storage|ssd|hdd)\b[^.?!]*\b(?:space|free|full|left|used|capacity)\b|\b(?:space|free|full|capacity)\b[^.?!]*\b(?:disk|drive|ssd|hdd)\b|\b(?:free|disk|storage) space\b|\bspace (?:left|free|remaining)\b/.test(text)
    || /\bhow long (?:has|have) (?:my |the |this )?(?:pc|computer|machine|system|laptop)\b|\b(?:pc|computer|machine|system|laptop) (?:been )?(?:up|on) for\b/.test(text)
    || /\bhow(?:'s| is) my (?:pc|computer|machine|system|laptop)\b|\b(?:system|computer|pc|machine) (?:status|load|usage|health|performance|stats)\b/.test(text)
    || /\b(?:network|internet|connection) (?:speed|usage|traffic|throughput)\b|\b(?:download|upload) (?:speed|rate)\b/.test(text)
    || /\b(?:pc|computer|machine|laptop|system)\b[^.?!]*\b(?:temp|temps|temperature|hot)\b|\bhow hot is my\b/.test(text);
}

/**
 * A question whose whole answer is a reading - "what's my CPU usage?", "how
 * hot is my GPU?" - as opposed to advice about one ("how do I lower my CPU
 * usage?", "is 80°C too hot?"), where numbers from general knowledge are part
 * of a good answer.
 */
export function asksForAReading(message: string): boolean {
  return asksAboutMachineState(message)
    && !/\b(?:how (?:do|can|should|could|would) i|why|what (?:causes|should|can|could)|should i|tips?|ways? to|lower|reduce|improve|speed up|free up|fix|normal|safe|too (?:hot|high|much|full|slow|low)|worry|enough|upgrade|recommend|best)\b/i
      .test(message ?? "");
}

/**
 * Whether a request has anything to do with the time or the date, so
 * current_datetime is worth offering. The date is in the system prompt in
 * any case; this stops the clock being read twice on a question about ports.
 */
export function mentionsTime(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  return /\b(?:today|tonight|now|current(?:ly)?|date|time|day|days|week|month|year|clock|o'clock|am|pm|morning|afternoon|evening|tomorrow|yesterday|ago|when|schedule|remind|deadline|due|late|early|hour|minute)\b/
    .test(text);
}

export function isExplanatoryQuestion(message: string): boolean {
  const text = (message ?? "").trim().toLowerCase();
  if (!text) return false;
  if (!startsWithExplanatory(text)) return false;
  // A question that names a real path is asking about something concrete, and
  // may well need to read it. Only the wholly abstract case is restrained.
  return !targetPatterns.some((pattern) => pattern.test(message));
}

/**
 * A question that cannot be answered without opening the file it names.
 *
 * "What does D:/app/server.js contain" opens with "what", so the explanatory
 * rule above called it a question and let the model answer from nothing. That is
 * the exact failure this whole classifier exists to prevent: an answer about a
 * real file that was never read.
 *
 * Deliberately narrow. It needs a concrete path AND wording that asks for the
 * contents, so "how do I edit package.json" stays a question about procedure -
 * that one names a file too, and answering it does not require reading one.
 */
const asksForContents =
  /\b(?:what(?:'s|s| is| are)?\s+(?:in|inside)|contains?|contain|says?|written in|inside)\b/i;

/**
 * "save it to example.html", "export my schedules to schedules.json", "save a
 * copy as notes-backup.txt": something is to be kept, and the file to keep it
 * in follows. Not "to save time, read config.json", where nothing says where.
 */
const keepsInANamedFile = /\b(save|export)\b[^.?!\n]{0,60}?\b(?:to|as|in|into)\s+\S*\.[a-z0-9]{1,6}\b/;

/**
 * Whether a request asks for one of the person's own files, folders or projects to be found or opened: a looking word,
 * and either something named like a file ("BP_Kat", "notes.txt", "catfight-game") or "my/the ... project, folder, game".
 */
export function asksWhereItIs(message: string): boolean {
  const text = (message ?? "").trim();
  const looking = /^(?:(?:can|could|would|will) you |please |hey |ok(?:ay)? )*(?:where(?:'s| is| are| did you (?:put|save))|find|locate|search (?:(?:my|the) (?:files|computer|pc|workspace) )?for|look for|do you see)\b/i
    .exec(text) ?? /^(?:can|could) you (?:see|find)\b/i.exec(text) ?? /^search (?:my|the) (?:files|computer|pc|workspace)\b/i.exec(text);
  if (!looking || /https?:\/\//i.test(text)) return false;
  const rest = text.slice(looking[0].length);
  const namedLikeAFile = /\b[\w-]*[A-Za-z0-9](?:_[A-Za-z0-9]+)+\b|\b[\w-]+\.(?:uproject|uasset|umap|txt|md|json|js|ts|py|cpp|h|cs|png|jpg|mp3|mp4|docx|xlsx|pptx|pdf|zip|exe|lua)\b|\b[a-z0-9]+-[a-z0-9]+-(?:game|app)\b|\b[a-z0-9]+-(?:game|app)\b/i.test(rest);
  const theirs = /\b(?:my|the|our|that)\b(?:\s+[\w-]+){0,3}?\s*\b(?:project|folder|file|files|game|app|site|website|code|script|assets?|blueprint|level|map|mod|document|video|picture|song)\b/i.test(rest);
  return namedLikeAFile || theirs;
}

export function classifyIntent(message: string): IntentVerdict {
  const text = normalizeSpelling((message ?? "").trim().toLowerCase());

  if (!text) {
    return { action: false, hasTarget: false, reason: "empty message", expects: [] };
  }

  const hasTarget = targetPatterns.some((pattern) => pattern.test(message));
  // A web address is a target to read, and never one to write to. So what the
  // request names apart from its addresses is asked separately: a file named
  // inside an address ("https://example.com/readme.md") is part of the address.
  const namesAnAddress = webAddress.test(message);
  const namesAFile = namesAFilePath(message.replace(new RegExp(webAddress.source, "gi"), " "));

  // Checked before the opener rule, not inside it.
  //
  // "what's in D:/app/server.js" does not begin with "what " - it begins with
  // "what's" - so nesting this under the opener check missed exactly the
  // phrasing people use most. Asking what is inside a file that has been named
  // cannot be answered without opening it, whatever the sentence starts with.
  if (hasTarget && asksForContents.test(text)) {
    // A page is read with the page reader. "What does the web page at
    // https://example.com say?" was filed as asking for "the contents of a
    // named file", with read_file as the tool it wanted.
    const page = namesAnAddress && !namesAFile;
    return {
      action: true,
      kind: "read",
      hasTarget: true,
      reason: page ? "asks about the page at a named address" : "asks for the contents of a named file",
      expects: page ? ["fetch_url"] : ["read_file"]
    };
  }

  // "summarize https://example.com", "explain notes.txt": the opener is an
  // explanatory one, and the request still cannot be met without reading the
  // thing it names. Filed as a question, the model's "I'm sorry, but I cannot
  // fetch a URL or access the internet" - with fetch_url on offer - was taken
  // as the answer, because nothing pushes a question to use a tool.
  // Only when the address or file IS what it asks about: "explain what a
  // package.json is" names a file and asks about the idea, not the file.
  const readsTheTarget = /^(?:summari[sz]e|explain|describe|tell me about|give me (?:a |the )?(?:summary|gist|tldr) of|what(?:'s| is) (?:on|at))\s+(?:(?:the|this|my|that)\s+)?(?:(?:file|page|site|website|document|article|link|url)\s+)?(?:https?:\/\/\S+|[a-z]:[\\/]\S+|\S+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|html|py|ps1|bat|sh|yml|yaml|toml)\b)/;
  if (hasTarget && readsTheTarget.test(text)) {
    const url = /\bhttps?:\/\/[^\s]+/i.test(message);
    return {
      action: true,
      kind: "read",
      hasTarget: true,
      reason: url ? "asks about the page at a named address" : "asks about a named file",
      expects: url ? ["fetch_url"] : ["read_file"]
    };
  }

  // A read-only Unreal inspection is an action: prose alone is not the inspection.
  // hasTarget is true because the editor is what is inspected, not a file that
  // a clarification would ask the person to name.
  if (wantsUnrealRead(message)) {
    return {
      action: true,
      kind: "read",
      hasTarget: true,
      reason: "asks for a read-only Unreal inspection",
      expects: ["unreal_inspect"]
    };
  }

  // "where is BP_Kat?", "can you find my catfight project": only looking answers these. Filed as questions, they were
  // answered from nothing - "I can't find it" about files that were there.
  if (asksWhereItIs(message)) {
    return {
      action: true,
      kind: "read",
      hasTarget: true,
      reason: "asks where something of theirs is",
      expects: ["search_files", "list_files", "run_app"]
    };
  }

  // A question stays a question even when it mentions doing something.
  if (startsWithExplanatory(text)) {
    return { action: false, hasTarget: false, reason: "asks about something", expects: [] };
  }

  // Keeping something in a named file is a write, whatever verb the sentence
  // opens with. "fetch https://example.com and save it to example.html" opens
  // with a lookup, and filed as a lookup it was offered nothing that writes:
  // the page could be read and never saved. The same for "read notes.txt and
  // save a copy as notes-backup.txt".
  const kept = keepsInANamedFile.exec(text);
  if (namesAFile && kept && !negatedBefore(text, kept[1])) {
    return {
      action: true,
      kind: "write",
      hasTarget: true,
      reason: `"${kept[1]}" keeps something in a named file`,
      expects: ["write_file", "edit_file"]
    };
  }

  for (const group of actionVerbs) {
    // An order that has been negated is not an order.
    //
    // "Do NOT create or edit any files. Just tell me what a package.json is
    // for" matched "create" and "edit", was classified as a write, and when
    // the model - correctly - called no tool, the enforcement below forced a
    // retry and then reported "I could not perform the requested action". The
    // user asked for one sentence of explanation and got a failure notice for
    // work they had explicitly declined.
    //
    // The window is the clause the verb sits in: back to the previous comma or
    // stop, at most forty characters. "Don't just plan, build the app" keeps
    // its build, because the negation lives in the clause before the comma.
    //
    // Checked per word, not only on the group's first match. "append hello to
    // notes.txt, don't change anything else" found "change" first (it comes
    // earlier in the list), saw it negated and skipped the whole group - so the
    // append the sentence opens with was never read as a write at all.
    // "run" is an order only where an order puts it (see leadsIntoAnOrder).
    // Asked of the word, not of the group: "the tests run fine, so install
    // the package" still orders an install.
    const matched = group.words.find((word) =>
      (text.startsWith(word) || text.includes(` ${word}`)) && !negatedBefore(text, word)
      && (word !== "run " || ordersARun(text)));
    if (!matched) continue;

    if (group.kind === "execute" && conversationalRun.test(text)) continue;

    // What counts as "named its target" differs by kind. A file verb needs a
    // path; a command needs a command; a check needs somewhere to run. Using
    // the file patterns for all of them asked people running `npm test` which
    // file they meant, which reads as not having understood the request.
    const targeted = targetFor(group.kind, message, text, group.kind === "write" ? namesAFile : hasTarget);

    // The file verbs additionally need *something* to act on before this is
    // confident enough to override a prose answer. "add a note about that" is
    // conversation; "add a guard to app.ts" is an order.
    const fileVerb = group.kind === "read" || group.kind === "write";
    if (fileVerb && !hasTarget && !mentionsAFileNoun(text)) continue;
    // And a write needs a file, not just an address. "Write a two-sentence
    // summary of https://example.com" asks for words about a page; with the
    // address counted as its target it was an order to write a file, and an
    // answer in words was a failure to carry it out.
    if (group.kind === "write" && !namesAFile && !mentionsAFileNoun(text)) continue;

    return {
      action: true,
      kind: group.kind,
      hasTarget: targeted,
      reason: `"${matched.trim()}" acts on this machine`,
      expects: group.expects
    };
  }

  // "make a website for my bakery", "write me a python script": no verb above claims these, and filed as talk,
  // a reply that only talked about them was taken as the answer. See makeRequests.ts.
  const making = makeKindOf(message);
  if (making) {
    return {
      action: true,
      kind: "generate",
      // The thing to make is named in the request; asking "what should it do?" threw the model's work away.
      hasTarget: saysWhatToMake(message),
      reason: "asks to make something",
      expects: making === "engine-game" ? ["game_project"] : ["build_app"]
    };
  }

  return { action: false, hasTarget, reason: "no action verb", expects: [] };
}

/** Verbs that open an order to do something: change a file, run, start, build. */
const doVerbs =
  /^(?:edit|change|modify|update|fix|delete|remove|write|create|add|append|prepend|insert|replace|patch|put|set|save|make|rewrite|overwrite|clear|empty|comment|uncomment|run|start|restart|stop|launch|open|build|install|deploy|commit|push|turn|switch|enable|disable|test|check|verify|lint|format|bump|increase|decrease)\b/;

/** Clauses that only look, or only say where or how: not a change of their own. */
const passiveOpeners =
  /^(?:read|show|list|find|search|look|see|view|tell|explain|describe|print|display|in|inside|within|on|at|to|into|from|for|of|near|with|after|before|without|don'?t|do not|never|not|no need|nothing|only|exactly|thanks|thank you)\b/;

/** Politeness and preamble in front of the verb. */
const preamble =
  /^(?:please|pls|now|ok(?:ay)?|so|just|hey|hi|go ahead and|kindly|help me|let'?s|can you|could you|would you|will you|i (?:want|need|would like|'d like) you to|you should)\s+/;

/**
 * Orders that take more than one step with the tools here, or that name more
 * than one thing to change. "rename a.js to b.js" is a write and a delete;
 * "fix the typos" is as many edits as there are typos.
 */
const multiStepVerbs = /\b(?:rename|move|refactor|reorgani[sz]e|restructure|migrate|convert|split|merge|copy|duplicate)\b/;
const pluralObjects =
  /\b(?:files|functions|methods|routes|endpoints|fields|columns|comments|tests|imports|occurrences|instances|places|entries|items|references|calls|changes|edits|fixes|bugs|errors|typos|steps|sections|parts|pages|components|features|things)\b/;
/** Verbs that only add text, so their plural "lines" still go in one call. */
const additiveVerbs = /^(?:add|append|prepend|insert|write|put|create)\b/;
const quantities = /\b(?:each|every|all|both|several|multiple|twice|everywhere|throughout)\b/;
const fileNames = /[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|html|py|ps1|bat|sh|yml|yaml|toml)\b/g;

/** The clauses of an order, each with its preamble taken off. */
function clausesOf(text: string): string[] {
  return text
    .split(/[,;]|\b(?:and|then|also|plus|after that|afterwards)\b/)
    .map((clause) => {
      let rest = clause.trim();
      for (let previous = ""; previous !== rest;) {
        previous = rest;
        rest = rest.replace(preamble, "").trim();
      }
      return rest;
    })
    .filter(Boolean);
}

/**
 * How many separate changes an order asks for, or null when the words do not
 * say.
 *
 * A single-change order is finished once its change is made, and the agent
 * loop had no way to know that. Watched live, three runs each on two branches
 * of "Append this exact line to the end of <app>/server.js: // second harmless
 * comment": every run made the edit and then kept going, appending "//
 * Additional line added by the assistant." and the like until the rounds ran
 * out, and two of the six followed the edit with write_file and replaced the
 * app's 233-line server.js with a few lines of their own. The loop can only
 * stop at the right moment if it knows what the right moment is.
 *
 * Deliberately conservative, because the two ways of being wrong are not
 * equal. A count too high, or null, leaves the loop as it was; a count too low
 * cuts off an order that genuinely had a second step. So anything that might
 * be more than one change is null: two files, a plural object, a quantity, an
 * "and" in front of a second object rather than a verb, or a verb that takes
 * two steps here, such as rename. Only verbs that open a clause are counted,
 * so "edit server.js to add a route" is one change, and the noun in "the build
 * script" is not a verb. Over-counting a verb ("open notes.txt and add a
 * line") is the safe mistake, so anything that might act is counted.
 *
 * Quoted text, and anything after a colon, is what to write rather than what
 * to do: "append this line to notes.txt: fix the car" is one change. A further
 * order after the content ("...: hello, then restart the app") is still seen.
 */
export function changesAskedFor(message: string): number | null {
  const text = (message ?? "").trim().toLowerCase();
  // More than one line is a list of steps, or content - either way not
  // something to count clause by clause.
  if (!text || /\n\s*\S/.test(text)) return null;

  const unquoted = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, " ")
    .replace(/(^|\s)'[^']*'(?=$|[\s.,;!?])/g, "$1 ");
  // A drive path's or a URL's colon is followed by a slash, not a space.
  const colon = unquoted.search(/:\s/);
  const instruction = colon === -1 ? unquoted : unquoted.slice(0, colon);
  const payload = colon === -1 ? "" : unquoted.slice(colon + 1);

  if (clausesOf(payload).slice(1).some((clause) => doVerbs.test(clause))) return null;
  if (new Set(instruction.match(fileNames) ?? []).size > 1) return null;
  // Paths and file names are places, not words of the order: a folder called
  // "bug-fixes" is not a plural, and "and" between two slashes joins nothing.
  // The comma after a path is kept - it is what ends the clause. Swallowed
  // with the path, "in notes/a.txt, replace x with y" read as one clause
  // opening with "in", the replace went uncounted, and live the model
  // followed the edit by writing an invented line over the whole file.
  const words = instruction.replace(/[^\s,;]*[\\/][^\s,;]*/g, " ").replace(fileNames, " ");
  if (multiStepVerbs.test(words) || pluralObjects.test(words) || quantities.test(words)) return null;

  let changes = 0;
  let onlyAdds = true;
  for (const [index, clause] of clausesOf(words).entries()) {
    if (doVerbs.test(clause)) {
      changes += 1;
      if (!additiveVerbs.test(clause)) onlyAdds = false;
    }
    // Neither an order nor a qualifier - the second object in "add a comment
    // and a blank line" - so how many edits that takes is not in the words.
    else if (!passiveOpeners.test(clause) && index > 0) return null;
  }
  // "Append these lines" is one append, however many lines; "remove the debug
  // lines" is an edit for each one.
  if (/\blines\b/.test(words) && !onlyAdds) return null;
  return changes > 0 ? changes : null;
}

/**
 * "the file", "that folder" - an object without a name.
 *
 * Enough to know an action was requested, not enough to perform it. These are
 * exactly the requests that should produce one question rather than a retry.
 */
function mentionsAFileNoun(text: string): boolean {
  // Up to two words of description between the determiner and the noun, so
  // "delete the old log file" is recognised as an order with nothing named -
  // which earns one question rather than being read as conversation.
  return /\b(?:the|that|this|my)\s+(?:[\w-]+\s+){0,2}(?:file|folder|directory|script|project|repo|config)\b/
    .test(text);
}

/**
 * Whether the request named enough to act on, judged per kind.
 *
 * `generate` is the loosest deliberately: "build me a task app" is a complete
 * request even though it names no file and no command. Asking for more detail
 * there would interrogate someone who has already said what they want, which
 * is its own failure.
 */
function targetFor(kind: ActionKind, original: string, text: string, hasFileTarget: boolean): boolean {
  switch (kind) {
    case "read":
    case "write":
      return hasFileTarget;
    case "execute":
      return commandPatterns.some((pattern) => pattern.test(original));
    case "check":
      // A named script is enough on its own - `npm test` says where by saying
      // what. Otherwise it needs a project.
      return commandPatterns.some((pattern) => pattern.test(original))
        || projectPatterns.some((pattern) => pattern.test(original));
    case "generate":
      // Anything beyond the bare verb. "build me an app" alone is too little;
      // "build me a task app" is enough to start.
      return text.replace(/^(?:build|make|create|generate|write)\s+(?:me\s+)?(?:an?\s+)?/, "").trim().length > 3;
  }
}

// ------------------------------------------------------------------------- the to-do list

/** The senses of "task" that are not the Tasks screen's list: a program, the system's, the assistant's own. */
const notTheList = /\bto-?dos?\s+(?:list\s+)?(?:app|apps|application|applications|website|program|tracker)\b|\b(?:task\s*(?:manager|scheduler|bar|tracker|trackers|app|apps|application|applications|runner|queue|board)|scheduled\s+tasks?|background\s+tasks?|agent\s+tasks?|running\s+tasks?|cron\s+tasks?)\b/i;
/**
 * A folder or app named for what it does ("todo-list-app", "task_tracker_site", "the todo-list folder").
 * That is a project, not the list: asked what was in todo-list-app, the app read the to-do list instead.
 */
const namedForTasks = /\b[a-z0-9]+(?:[-_][a-z0-9]+)*[-_](?:app|apps|site|web|website|project|game|tracker)\b|\b(?:to-?dos?|tasks?)(?:[-_]list)?(?=\s+(?:folder|directory)\b)/gi;
/** A question about what a thing is, which names the list without being about the user's. */
const asksWhatItIs = /\b(?:explain|define|what\s+(?:is|are)\s+(?:a|an|the\s+difference)|meaning\s+of|how\s+(?:do|should|can)\s+(?:i|you|one|people)\s+(?:prioriti[sz]e|manage|organi[sz]e))\b/i;
const listWords = /\b(?:to-?dos?|to-?do\s+list|task\s+list|tasks?|checklist|chores?|errands?|my\s+list|things\s+to\s+do|something\s+to\s+do|to\s+do\s+list|(?:have|need|got)\s+to\s+do|left\s+to\s+do)\b/i;
const listVerbs = /\b(?:add|adding|put|note|jot|write\s+down|writing\s+down|show|see|read|what|which|anything|display|view|mark|tick|cross|check\s+off|finish|finished|done|complete|completed|remove|delete|clear|drop|take\s+off|cancel|scratch|left|remaining|open|pending|outstanding|got)\b/i;
const reminderToDoSomething = /\b(?:remind\s+me\s+to|don'?t\s+let\s+me\s+forget\s+to|i\s+need\s+to\s+remember\s+to|note\s+to\s+self)\b/i;
const repeating = /\b(?:every|each|daily|weekly|hourly|nightly|monthly|weekdays?|recurring|repeat\w*)\b/i;

const calendarNamed = /\b(?:calendar|diary|agenda)\b/i;
const notMyCalendar = /\b(?:calendar|diary|agenda)\s+(?:app|application|website|site|component|widget|api|library|module|view|year|month|quarter|days?)\b|\b(?:gregorian|lunar|julian|advent|google|outlook)\s+calendar\b/i;
const calendarVerbs = /\b(?:add|adding|put|note|mark|block|book|schedule|show|see|read|list|what|what's|whats|when|anything|remove|delete|cancel|clear|take|check|look|got|have|free|busy)\b/i;
const whensMyNext = /\b(?:when(?:'s|\s+is)|what(?:'s|\s+is))\s+my\s+next\s+(?:appointment|meeting|event)\b|\bwhen(?:'s|\s+is)\s+my\s+(?:appointment|meeting)\b/i;
const haveIGotAnything = /\b(?:do|have|am)\s+i\b[^.?!\n]{0,30}\b(?:anything|something|free|busy)\b[^.?!\n]{0,30}\b(?:today|tonight|tomorrow|this\s+\w+|next\s+\w+|on\s+\w+|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const whatHaveIGotOn = /\bwhat(?:'s|\s+is|\s+have\s+i\s+got|\s+do\s+i\s+have)\s+on\b[^.?!\n]{0,30}\b(?:today|tonight|tomorrow|this\s+\w+|next\s+\w+|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const bookingAnAppointment = /\b(?:add|book|make|put|note|set\s+up)\b[^.?!\n]{0,40}\bappointment\b/i;

/**
 * Whether a request is about the person's own calendar - "put the dentist on my calendar on Friday at
 * 3", "what's on my calendar?", "do I have anything on Tuesday?", "when is my next appointment?" - so
 * the calendar tools are worth offering. Not a calendar app to build, a question about what one is, or
 * someone else's system (Google, Outlook), which this has no way into.
 */
export function wantsCalendar(message: string): boolean {
  const text = message ?? "";
  if (notMyCalendar.test(text) || asksWhatItIs.test(text)) return false;
  if (calendarNamed.test(text) && calendarVerbs.test(text)) return true;
  return whensMyNext.test(text) || haveIGotAnything.test(text) || whatHaveIGotOn.test(text) || bookingAnAppointment.test(text);
}

const notMyBooks = /\b(?:invoices?|expenses?|ledger|crm|bookkeeping|timesheets?|time\s+tracker|accounting)\s+(?:app|apps|application|software|system|template|schema|table|database|api|module|website|site|page|dashboard|tool)\b|\b(?:famous|inspirational|motivational|movie|book|daily)\s+quotes?\b|\bquote\s+of\s+the\b|\bin\s+quotes\b|\bquote\s+(?:this|that|the\s+(?:text|line|passage|following))\b/i;
const invoicing = /\b(?:(?:make|create|draft|write|raise|generate|send|prepare|issue|start)\s+(?:\w+\s+){0,3}?(?:invoice|quote|quotation)s?|(?:invoice|quote|quotation)s?\s+(?:for|to)\s+[A-Za-z]|(?:unpaid|overdue|outstanding|open)\s+invoices?|invoices?\s+(?:is|are|was|were)?\s*(?:paid|unpaid|overdue|outstanding)|mark\s+(?:\w+\s+){0,3}?(?:paid|void)|(?:void|cancel)\s+(?:\w+\s+){0,2}?invoice|(?:convert|turn)\s+(?:\w+\s+){0,3}?quote\b|who\s+owes\s+me)\b/i;
const bookkeeping = /\b(?:(?:log|record|add|enter|track|book)\s+(?:\w+\s+){0,3}?(?:expenses?|income|revenue|sales|receipts?)\b|(?:expenses?|income|revenue|profit|sales|spending)\s+(?:for|in|this|last|so\s+far)\s+\w+|(?:profit|loss|net)\s+(?:and|&)\s+(?:loss|profit)|how\s+much\s+(?:did\s+i|have\s+i|money\s+did\s+i)\s+(?:make|earn|spend|spent|earned|bring\s+in)|\bi\s+(?:spent|paid)\s+\$?\d[\d,.]*\s+(?:on|for)\b|\b(?:client|customer)\s+paid\s+me\b|\bi\s+(?:got\s+paid|earned|made)\s+\$?\d[\d,.]*\b|\bmonthly\s+(?:report|books|expenses|income)\b|\bbookkeeping\b)/i;
const hoursTracking = /\b(?:(?:log|track|record|add)\s+(?:\w+\s+){0,2}?(?:hours?|time)\b|(?:start|stop|end|pause)\s+(?:the\s+|my\s+|a\s+)?(?:work\s+)?timer\b|how\s+many\s+hours\s+(?:did|have)\s+i\b|hours\s+(?:this|last)\s+(?:week|month)\b|timesheet\b|time\s+(?:spent|worked)\s+(?:on|for)\b)/i;
const customerList = /\b(?:(?:add|save|put)\s+(?:\w+\s+){0,4}?(?:to|in|into)\s+(?:my\s+)?(?:contacts|customers|clients|crm)\b|new\s+(?:client|customer|contact)\b|(?:my|the)\s+(?:customer|client|contact)s?\s+list\b|(?:find|look\s+up|pull\s+up|what(?:'s|\s+is))\s+(?:\w+\s+){0,2}?(?:customer|client|contact)\b)/i;

/**
 * Whether a request is about the person's own small-business records - a quote or invoice for a
 * client, what came in or went out, the hours they worked, the people they deal with - so the
 * business tools are worth offering. Not an app to build, a question about what an invoice is, a
 * quotation of some words, or a template (those are answered or written in the reply).
 */
export function wantsBusiness(message: string): boolean {
  const text = message ?? "";
  if (notMyBooks.test(text) || asksWhatItIs.test(text) || wantsSomethingBuilt(text)) return false;
  return invoicing.test(text) || bookkeeping.test(text) || hoursTracking.test(text) || customerList.test(text);
}

const notMyGrowth = /\b(?:what\s+should\s+(?:\w+\s+){0,3}?(?:goals?|skills?)|(?:ideas|examples|suggestions)\s+(?:for|of)\s+(?:\w+\s+){0,2}?(?:goals?|skills?)|(?:suggest|recommend)\s+(?:\w+\s+){0,3}?goals?|goal\s*(?:keeper|kick|line|post|difference|scorer)|goalie|(?:flash\s*cards?|flashcard)\s+(?:app|apps|component|software|website|template)|(?:goal|goals)\s+(?:app|tracker\s+app|component|template)|(?:soccer|football|hockey|basketball|world\s+cup|match|league)\b[^.?!\n]{0,30}\bgoals?)\b/i;
const aGoalOfTheirs = /\b(?:(?:set|add|create|make|track|update|mark|complete|finish|drop|abandon|check\s+in\s+on|log\s+progress\s+on|show|list|review)\s+(?:\w+\s+){0,6}?(?:goals?|milestones?)|(?:my|our)\s+(?:\w+\s+){0,2}?goals?\b|(?:goal|milestone)\s+(?:to|of)\s+\w+|how\s+am\s+i\s+doing\s+(?:on|with)\s+(?:\w+\s+){0,3}?goals?)\b/i;
const studyCards = /\b(?:flash\s*cards?|spaced\s+repetition|quiz\s+me\b|test\s+me\s+on\b|study\s+cards?|review\s+(?:my\s+)?(?:cards|flash)|(?:make|create|add|build)\s+(?:me\s+)?(?:some\s+|a\s+few\s+|\d+\s+)?(?:study\s+)?cards?\s+(?:for|about|on)\b|what(?:'s|\s+is)\s+due\s+(?:to\s+)?(?:study|review))\b/i;
const careerLog = /\b(?:brag\s+(?:doc|document|sheet|file)|(?:log|record|add|save|note)\s+(?:\w+\s+){0,4}?(?:achievement|accomplishment|win)s?\b|(?:my|our)\s+(?:achievements|accomplishments|skills|career\s+profile)\b|(?:add|log|update|set)\s+(?:\w+\s+){0,2}?skill\b|skill\s+level|career\s+profile|prep(?:are)?\s+(?:for\s+)?(?:my\s+)?performance\s+review)\b/i;

/**
 * Whether a request is about the person's own professional development - goals and their milestones, flashcards to
 * study, the achievements and skills they keep for a review or a resume - so the growth tools are worth offering.
 * Not a goal scored in a match, an app to build, a question about what a goal is, or the words of a resume (written
 * from what is logged, in the reply or with make_document).
 */
export function wantsGrowth(message: string): boolean {
  const text = message ?? "";
  if (notMyGrowth.test(text) || asksWhatItIs.test(text) || wantsSomethingBuilt(text)) return false;
  return aGoalOfTheirs.test(text) || studyCards.test(text) || careerLog.test(text);
}

const notAGameProject = /\b(?:(?:browser|web|html|javascript|canvas|phaser)\s+games?|games?\s+(?:in|for|on)\s+(?:the\s+)?(?:browser|web)|(?:video\s+)?game\s+(?:night|stream|console|review|release\s+date|price)|play\s+(?:a\s+)?game)\b/i;
const guidedGame = /\b(?:(?:help|teach|guide|walk)\s+me\s+(?:\w+\s+){0,4}?(?:make|making|create|creating|design|designing|plan|planning|develop|developing|build|building)\s+(?:\w+\s+){0,4}?games?\b|learn\s+(?:to\s+|how\s+to\s+)?(?:make|create|develop|design)\s+(?:\w+\s+){0,3}?games?\b|i\s+(?:want|wanna|would\s+like|need)\s+to\s+(?:make|create|design|develop)\s+(?:\w+\s+){0,4}?games?\b|(?:start|begin|set\s+up|create|make)\s+(?:\w+\s+){0,3}?game\s+(?:project|design)|game\s+design\s+doc(?:ument)?|\bgdd\b|game\s+project\b|\bgodot\b|(?:unity|unreal)\s+(?:game|project)|(?:next\s+step|where\s+(?:am|are)\s+(?:i|we))\s+(?:\w+\s+){0,3}?(?:in|on|with)\s+(?:my|our|the)\s+game\b|(?:my|our)\s+game(?:'s)?\s+(?:design|pitch|core\s+loop|mechanics|progress|phase|next\s+step))/i;
const gameFilesAsked = /\b(?:game\s+design\s+doc(?:ument)?|\bgdd\b|(?:start|set\s+up|create|scaffold|make)\s+(?:\w+\s+){0,3}?(?:game|godot)\s+project\b)/i;

/**
 * Whether a request is about making a game with the person - a game design document, a Godot project, where they are
 * in their game, or help learning to make one - so the game project tool is worth offering. Not a game to play in the
 * browser (that is an app to build), not a question about what something is.
 */
export function wantsGameDev(message: string): boolean {
  const text = message ?? "";
  if (notAGameProject.test(text) || asksWhatItIs.test(text)) return false;
  return guidedGame.test(text);
}
/** Read-only Unreal Editor inspection requests. Never route change requests here. */
export function wantsUnrealRead(message: string): boolean {
  const text = message ?? "";
  // The editor's selection and its selected actor are Unreal's own words for what is selected, so
  // "Inspect the selected actor." is an inspection even when it does not say Unreal.
  const namesUnreal = /\b(?:unreal(?:\s+engine)?|ue\s*5|ue5)\b/i.test(text);
  const namesSelection = /\bselected\s+actors?\b|\b(?:editor|current)\s+selection\b/i.test(text);
  if (!namesUnreal && !namesSelection) return false;
  // "How do I inspect..." and "explain..." ask for an explanation, not an inspection.
  // "Describe this Blueprint" and "What assets are in Unreal?" are inspections.
  // "How many actors are in the Unreal world?" asks for a count from the editor, not how to do something.
  if (/^\s*(?:how(?!\s+many\b)|why|explain)\b/i.test(text) || /\bhow\s+(?:do|can|could|would|should|to)\b/i.test(text)) return false;
  if (/\b(?:create|build|make|modify|edit|change|delete|remove|save|compile|rename|move|duplicate|implement|fix|add|set)\b/i.test(text)) return false;
  if (/\b(?:connect|connected|connection|status|check|list|search|find|inspect|describe|show|browse|look\s+at|what\s+(?:assets?|blueprints?|objects?|levels?)\b|which\s+(?:assets?|blueprints?|objects?|levels?)\b)\b/i.test(text)) return true;
  // "What is selected in the Unreal editor?" and "Which actor is selected in Unreal?" ask to look, not what something is.
  if (namesUnreal && /\b(?:what|which)\b[^.?!\n]{0,40}\b(?:selected|selection)\b|\bselection\b/i.test(text)) return true;
  // Questions about the editor as it is right now. Seen live on 2026-12-24: "Which map is loaded in Unreal?" was
  // taken for a quick question, unreal_inspect was never offered, and the reply told the person to run stat levels
  // instead of reading the editor ("What level is open in Unreal?" already counted, because "level" follows "what").
  if (!namesUnreal) return false;
  const asksWhich = /\b(?:what|which)\b/i.test(text);
  // Which map, level or world is loaded or open, or what the current one is.
  if (asksWhich && /\b(?:maps?|levels?|worlds?)\b/i.test(text)
    && (/\b(?:loaded|opened)\b/i.test(text) || /\b(?:is|are)\s+(?:currently\s+)?open\b/i.test(text) || /\bcurrent(?:ly)?\b/i.test(text))
    && !/\bshould\b/i.test(text)) return true;
  // What is in the loaded world: its actors, or a summary of it.
  if (/\b(?:what|which|how\s+many)\s+(?:\w+\s+){0,2}?actors\b[^.?!\n]{0,30}\b(?:in|inside)\s+(?:the\s+|this\s+|my\s+)?(?:current\s+|loaded\s+|open\s+)?(?:unreal\s+)?(?:level|world|map|scene)\b/i.test(text)) return true;
  if (/\b(?:summari[sz]e|summary\s+of)\b[^.?!\n]{0,40}\b(?:world|level|map)\b/i.test(text)) return true;
  // Whether the editor is playing, or open at all.
  if (/^\s*is\b/i.test(text) && (/\bin\s+play\s+mode\b|\bplay\s+session\b|\bplaying\b/i.test(text)
    || /^\s*is\s+(?:the\s+)?(?:unreal(?:\s+engine)?(?:\s+editor)?|ue\s*5|ue5)\s+(?:currently\s+)?(?:running|open)\b/i.test(text))) return true;
  // "Tell me about the selected actor in Unreal" asks about what is selected now.
  if (/\btell\s+me\s+(?:about|what)\b[^.?!\n]{0,40}\bselected\b/i.test(text)) return true;
  return /\bblueprint\s+summary\b/i.test(text);
}

const notAProjectRecord = /\b(?:grocer(?:y|ies)|shopping|errands?|chores?|homework|bucket\s+list|to-?do\s+list\s+(?:app|template))\b/i;
const aboutProjectRecord = /\b(?:project\s+(?:notes?|record|status|log|summary)|known\s+issues?|open\s+issues?|(?:bug|issue)\s+list|what(?:'s|\s+is)\s+(?:left|done|still\s+to\s+do|next)\s+(?:on|in|for|with)\s+(?:the|my|our)\s+(?:[\w-]+\s+){0,3}?(?:project|app|site|website|bot|game|server|mod|plugin|script)\b|where\s+(?:are|am)\s+(?:we|i)\s+(?:on|with|in)\s+(?:the|my|our)\s+(?:[\w-]+\s+){0,3}?(?:project|app|site|website|bot|game|server|mod|plugin|script)\b|(?:we|i)\s+(?:decided|chose|agreed)\s+(?:to|on|that)\b[^.?!\n]{0,80}\b(?:project|app|site|website|bot|game|server|mod|database|framework|library|api|backend|frontend|blog|shop|store|page|repo|code)\b|(?:log|record|note|write\s+down)\s+(?:a|the|this|that)\s+(?:\w+\s+){0,2}?decision|decision\s+log|(?:add|put)\s+[^.?!\n]{0,60}\s+to\s+(?:the|my|our)\s+(?:[\w-]+\s+){0,3}?(?:project(?:'s)?|app(?:'s)?)\s+(?:to-?do|todo|list|issues?|notes?))/i;
// "For the project demo-app, note that we still need tests" says whose record it is first, then asks for the note.
const noteForANamedProject = /\b(?:for|on|in)\s+(?:the\s+|my\s+|our\s+)?(?:project\s+[\w.-]+|(?:[\w.-]+\s+){1,3}?project)\s*[,:]?\s*(?:please\s+)?(?:note|record|log|write\s+down|remember)\b|\b(?:note|record|log|write\s+down|remember)\b[^.?!\n]{0,20}\b(?:for|on|in)\s+(?:the|my|our)\s+(?:project\s+[\w.-]+|(?:[\w-]+\s+){1,2}?project)\s*(?:that\b|[,:])/i;

/**
 * Whether a request is about the state of a project - what is left to do, what is known to be wrong, what was decided -
 * so the project record tool is worth offering. Not the person's own to-do list (that is wantsTodo), not a question about
 * what something is.
 */
export function wantsProjectNotes(message: string): boolean {
  const text = message ?? "";
  if (notAProjectRecord.test(text) || asksWhatItIs.test(text)) return false;
  return aboutProjectRecord.test(text) || noteForANamedProject.test(text);
}

const packagingAsked = /\b(?:(?:zip(?:ped)?|package|bundle|archive|pack)\s+(?:up\s+)?(?:my|the|our|this|that)\s+(?:[\w-]+\s+){0,3}?(?:project|app|site|website|bot|game|folder|code)\b|(?:zip|package|bundle|archive)\s+(?:up\s+)?[\w./-]+\s+(?:folder|project|app|site)\b|(?:make|get|prepare)\s+(?:my|the|our)\s+(?:[\w-]+\s+){0,3}?(?:project|app|site|website|bot|game)\s+ready\s+(?:to|for)\s+(?:deploy|upload|ship|publish|hosting|release)\b|\bready\s+to\s+(?:deploy|upload)\b|(?:zip|package|bundle)\s+(?:it|this|that)\s+(?:up\s+)?(?:for|to)\b)/i;
const notPackaging = /\b(?:unzip|un-zip|extract|open\s+(?:a|the)\s+zip|zip\s+code|zipcode|postal)\b/i;

/**
 * Whether a request is to put a project into one file to upload or send - zip it, package it, get it ready to deploy -
 * so the packaging tool is worth offering. Not unzipping, not a zip code, not a question about what a zip is.
 */
export function wantsProjectPackaged(message: string): boolean {
  const text = message ?? "";
  if (notPackaging.test(text) || asksWhatItIs.test(text)) return false;
  return packagingAsked.test(text);
}

const projectInspection = new RegExp([
  // "what kind of project is shop-app", "what type of codebase is this"
  "\\bwhat\\s+(?:kind|type|sort)\\s+of\\s+(?:project|app|application|code\\s*base|repo(?:sitory)?)\\b",
  // "detect the project", "analyse this codebase", "scan my repo"
  "\\b(?:detect|identify|analy[sz]e|inspect|scan|examine)\\s+(?:my|the|this|that|our)\\s+(?:[\\w-]+\\s+){0,3}?(?:project|code\\s*base|repo(?:sitory)?)\\b",
  // "how do I build shop-app", "what's the test command for the bot"
  "\\b(?:what(?:'s|\\s+is|\\s+are)|how\\s+(?:do|would|can)\\s+(?:i|you|we))\\b[^.?!\\n]{0,40}\\b(?:build|test|start|run)\\s+(?:command|script)s?\\b",
  "\\bhow\\s+(?:do|would|can)\\s+(?:i|you|we)\\s+(?:build|test)\\s+(?:my|the|this|our)\\s+(?:[\\w-]+\\s+){0,3}?(?:project|app|site|bot|game|repo)\\b",
  // "where does the shop app start", "entry points of this repo"
  "\\bentry\\s+points?\\b[^.?!\\n]{0,40}\\b(?:project|app|repo|code)\\b",
  // "what is the shop project built with"
  "\\bwhat\\s+(?:is|does)\\b[^.?!\\n]{0,40}\\b(?:project|app|repo|code\\s*base)\\s+(?:built|made|written|use)\\b"
].join("|"), "i");

/**
 * Whether the request asks what a project is: its kind, where it starts, how it is built and tested. Reading only;
 * not what is left to do on it (wantsProjectNotes), and not an order to build or run it.
 */
export function wantsProjectInspected(message: string): boolean {
  return projectInspection.test(message ?? "");
}

/** A request that plainly asks for the game's files - the design document or a project - so a reply alone is not enough. */
export function asksForGameFiles(message: string): boolean {
  const text = message ?? "";
  return !notAGameProject.test(text) && !asksWhatItIs.test(text) && gameFilesAsked.test(text);
}
/**
 * When a reminder is for, said as a time: a clock time ("at 3 pm", "at 15:30", "at noon", "at three o'clock") or a
 * stretch from now ("in twenty minutes", "in an hour"). Only where it is said as the time - "about the 3pm appointment"
 * and "the 9:15 train" are the words of the thing to do, and "by 5 pm" is a deadline, not the moment to be told.
 */
const reminderMoment = /\b(?:at|around)\s+(?:\d{1,2}(?::[0-5]\d)?\s*[ap]\.?\s*m\b|(?:[01]?\d|2[0-3]):[0-5]\d\b|(?:noon|midday|midnight)\b|(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*o'?clock\b)|\bin\s+(?:\d+|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|half\s+an|a\s+couple\s+of|a\s+few)\s+(?:minutes?|mins?|hours?|hrs?)\b/i;
const tickingOff = /\b(?:mark|tick|cross|check)\b[^.?!\n]{0,40}\b(?:as\s+done|done|off|complete|completed|finished)\b/i;
const sayingItIsDone = /\bi(?:'ve|\s+have)?\s+(?:done|finished|completed)\b[^.?!\n]{0,60}\b(?:task|that|it|the|my)\b/i;

/**
 * Whether a request is about the user's own to-do list - the one on the Tasks screen - so the
 * task tools are worth offering: adding to it, reading it, ticking something off, taking
 * something off. A reminder that says no when ("remind me to call the bank") is a task; one with
 * a cadence ("every day at 9") or a moment ("at 3 pm", "in an hour") is a schedule - repeating or
 * once - which mentionsScheduling covers, and the task tools are kept out of its way so that which
 * of the two it becomes is not left to the model: on the list, nothing would ever fire. A task app,
 * the Task Manager, the system's scheduled tasks and the assistant's own work are not the list, and
 * neither is a question about what a to-do list is.
 */
export function wantsTodo(message: string): boolean {
  const text = (message ?? "").replace(namedForTasks, "project");
  if (notTheList.test(text) || asksWhatItIs.test(text)) return false;
  // "Remind me at 3 pm to call the bank", "remind me to call the bank in an hour": for a moment, so a schedule.
  if (/\bremind\s+me\b/i.test(text) && reminderMoment.test(text)) return false;
  if (reminderToDoSomething.test(text) && !repeating.test(text)) return true;
  if (tickingOff.test(text) || sayingItIsDone.test(text)) return true;
  return listWords.test(text) && listVerbs.test(text);
}

/**
 * The workspace project a request orders a change to, or null.
 *
 * "open catfight-game and read the code. Add a pause" names no file, so the
 * change in it was not read as work to do: the model pasted code into the reply
 * and nothing held it to a tool. A project is named when its folder's name has a
 * separator in it, or is called a project, folder, app or game; a folder called
 * "documents" is not named by "add this to my documents".
 */
export function asksToChangeAProject(message: string, folders: readonly string[]): string | null {
  const text = (message ?? "").trim();
  const ordered = /(?:^|[.:!?,\n]\s*|\b(?:and|then|also)\s+)(?:(?:please|now)\s+)?(?:(?:can|could|will|would) you\s+(?:please\s+)?)?(?:add|fix|change|implement|update|make|remove|refactor|rename|improve|finish)\b(?!\s+(?:sure|a note|a reminder|a task|an event))/i;
  return ordered.test(text) ? projectNamedIn(text, folders) : null;
}

/** A question about what is in a project or how it works, which only its files can answer. */
export function asksAboutAProject(message: string, folders: readonly string[]): string | null {
  const text = (message ?? "").trim();
  const asks = /\b(?:what(?:'s|\s+is|\s+are|\s+does|\s+do)|how\s+(?:does|do|is)|explain|describe|tell\s+me\s+about|summari[sz]e|review|which\s+files?|(?:look|read)\s+(?:at|through|in|over))\b/i;
  return asks.test(text) ? projectNamedIn(text, folders) : null;
}

/**
 * The workspace project a message names, or null. A project is named when its folder's name has a
 * separator in it, or is called a project, folder, app or game: "documents" is not named by "add this to my documents".
 */
export function projectNamedIn(text: string, folders: readonly string[]): string | null {
  const words = (value: string) => ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const said = words(text);
  const named = folders.filter((folder) => {
    const name = words(folder);
    if (name.trim().length < 3 || !said.includes(name)) return false;
    return /[-_]/.test(folder) || ["project", "folder", "app", "game"].some((kind) => said.includes(`${name}${kind} `));
  });
  return named.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** "rename greet.js to hello.js", "move the utils folder into src": a file or folder, not a meeting. */
export function asksToMoveAFile(message: string): boolean {
  return /\b(?:rename|move)\b[^\n]*(?:\b(?:file|folder|directory)\b|[\w-]+\.[a-z]{1,6}\b|[\w-]+[\\/][\w-])/i.test(message ?? "");
}
