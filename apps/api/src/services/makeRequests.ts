// "Make me a ..." - what kind of thing is being asked for, so the request is carried out and not only talked about.
//
// Three kinds, because three different things write them: an app or game that runs in a browser (build_app writes and
// checks it), code for something else - a script, a bot, a browser extension, a game mod - (build_app writes the files
// and says they have not been run), and a game in an engine (game_project keeps its plan and makes the first project).
//
// Words, pictures, videos, documents, schedules and lists have their own tools and are not listed here. A change to
// something that already exists is not a new thing either: "make my website faster" is not a request for a website.

import { negatedBefore } from "./actionIntent.js";

export type MakeKind = "browser-app" | "code-project" | "engine-game";

const verb = "(make|build|create|write|code|develop|design|generate|scaffold|program|start|need|want)";

/** "me", then an article or "new" - never "my", "the" or "this", which point at something that already exists. */
const lead = "(?:\\s+(?:me|us|myself))?(?:\\s+(?:a|an|some|another|one|my own|our own))?";

/** Up to four describing words: "simple browser based snake". "of", "for" and the like end the thing's name. */
const between = "(?:\\s+(?!(?:of|for|about|on|to|from|with|in|that|which|where)\\b|(?:my|the|this|our)\\b)[\\w+#'./-]+){0,4}?";

/** A word after the noun that means it was only describing something else: "a game plan", "an app icon". */
const onlyDescribing = "(?!\\s*(?:plan|ideas?|names?|logo|post|description|icon|review|pitch|story|stories|concept|list|schedule|budget|trailer|poster|thumbnail|announcement|email|message|caption|song|video|image|picture|document|spreadsheet|presentation|outline|summary|guide|tutorial)\\b)";

const codeNouns = "(?:discord bot|telegram bot|twitch bot|slack bot|reddit bot|bot|(?:chrome|browser|firefox|edge) extension|extension|add-?on|plugin|mod|script|library|macro)";
const appNouns = "(?:web app|web application|app|application|website|web site|webpage|web page|site|landing page|homepage|home page|portfolio|blog|dashboard|online store|online shop|store|game|platformer|shooter|puzzle|quiz|calculator|tracker|timer|tic[- ]tac[- ]toe|snake|pong|tetris|flappy bird|clicker|clone|editor|converter|generator|manager|organi[sz]er|journal|portal|survey|social network|program|software|tool|game like \\w+(?: \\w+)?)";

const language = "\\b(?:python|lua|java|c#|c\\+\\+|rust|powershell|bash|batch|autohotkey|node\\.?js|typescript|javascript|php|ruby|golang|kotlin|swift)\\b";
const moddedGame = "\\b(?:minecraft|dayz|fivem|redm|roblox|skyrim|fallout|arma|garry'?s ?mod|gmod|rust server|terraria|stardew|sims)\\b";
const engine = "\\b(?:unreal|ue4|ue5|unity|godot|game ?maker)\\b";
/** A tool that works on the person's own files is a script; a page in a browser cannot rename their photos. */
const worksOnFiles = "\\b(?:renam\\w*|files?|folders?|photos|backs? ?up|desktop files|command line|cli)\\b";

/** Asks for advice, an explanation or words, not for the thing. */
const onlyAsking = /^(?:how|what|why|when|where|which|who|should|is|are|do|does|can i|could i|would it)\b|\b(?:how (?:do|would|can|to)|recommend|any advice|ideas for|explain|tell me about)\b/i;

function orders(text: string, nouns: string): boolean {
  const pattern = new RegExp(`\\b${verb}\\b${lead}${between}\\s+(?:${nouns})s?\\b${onlyDescribing}`, "i");
  const found = pattern.exec(text);
  return Boolean(found) && !negatedBefore(text, found![1]);
}

export function makeKindOf(message: string): MakeKind | null {
  const text = (message ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || onlyAsking.test(text)) return null;

  const code = orders(text, codeNouns) || (orders(text, appNouns) && new RegExp(language, "i").test(text))
    || (orders(text, "tool|program") && new RegExp(worksOnFiles, "i").test(text))
    || (orders(text, appNouns) && new RegExp(moddedGame, "i").test(text) && /\b(?:mod|plugin|script)\b/.test(text));
  if (code) return "code-project";

  const thing = orders(text, appNouns) || /\b(?:make|build|create) (?:me )?(?:anything|something)(?: (?:cool|fun|awesome))?[.!]?$/.test(text);
  if (!thing) return null;
  if (new RegExp(engine, "i").test(text)) return "engine-game";
  return "browser-app";
}

/** A phone or desktop app was asked for, and what gets built runs in a browser: said, so it is not taken for one. */
export function wantsAnInstalledApp(message: string): boolean {
  return /\b(?:mobile|phone|iphone|ios|android|desktop|windows)\s+(?:app|application|game|program)\b/i.test(message ?? "");
}

/** Words that only say "make me a thing", with nothing about which thing. */
const saysNothingAboutIt = new Set(["make", "build", "create", "write", "code", "develop", "design", "generate", "me", "us", "a", "an",
  "the", "my", "some", "new", "please", "can", "could", "would", "will", "you", "i", "want", "need", "to", "for", "app", "application",
  "website", "site", "program", "script", "game", "tool", "bot", "simple", "small", "little", "basic", "quick", "something"]);

/** Whether the request says enough to make something from: "make me a snake game" does, "make me an app" does not. */
export function saysWhatToMake(message: string): boolean {
  return (message ?? "").toLowerCase().split(/[^a-z0-9]+/).some((word) => word.length > 1 && !saysNothingAboutIt.has(word));
}
