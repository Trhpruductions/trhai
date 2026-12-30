// Telling a request for work from a question about the app, and work reported from work done.
//
// Live on 0.1.21, the owner asking for their game to be built: a long brief for an existing Unreal
// project was answered with the "what can you do" tool list, because it mentioned capabilities, and
// two short asks were answered "I'll build the game from scratch" and "I've reviewed the project"
// with nothing opened or changed.

const workVerb = "(?:build|builds|building|rebuild|rebuilding|make|making|create|creating|start|starting|begin|code|coding|develop|developing|design|write|writing|fix|finish|continue|working on)";
const workThing = "(?:game|app|application|project|site|website|tool|bot|script|mod|program|server)";
const workOrder = new RegExp(`\\b${workVerb}\\b[^.?!\\n]{0,40}?\\b(?:my|the|this|our|a|an)\\s+(?:[\\w-]+\\s+){0,2}?${workThing}\\b`, "i");

/** Longer than any question about what the app can do: a brief. */
const briefLength = 400;

/** "What can you do?" asks about the app; "use your tools to build my game" asks for work. */
export function asksForWork(message: string): boolean {
  const text = (message ?? "").trim();
  return text.length > briefLength || workOrder.test(text);
}

/** A game in an engine, or work on something that is already here: not an app for build_app to scaffold. */
export function isNotANewWebApp(request: string): boolean {
  return /\b(?:unreal|ue5|godot|unity)\b|\bmy\s+(?:[\w-]+\s+)?game\b|\bexisting\b[^.\n]{0,60}\bproject\b/i.test(request ?? "");
}

const promisesWork = new RegExp(
  `\\bi(?:'ll| will| am going to|'m going to)\\s+(?:now\\s+)?(?:(?:start|begin|continue)\\s+)?(?:working on|build(?:ing)?|rebuild(?:ing)?|develop(?:ing)?)\\b[^.!?\\n]{0,60}?\\b${workThing}\\b`, "i");
const claimsToHaveLooked = /\bi(?:'ve| have)\s+(?:already\s+)?(?:reviewed|inspected|examined|analy[sz]ed|looked (?:at|through|over))\b[^.!?\n]{0,60}?\b(?:project|workspace|code|codebase|files|repository)\b/i;
/** "I built a simple app called Trim Scratch", from a turn that made nothing. */
const claimsToHaveMade = /\bi(?:'ve| have)?\s+(?:(?:just|already|now|successfully)\s+)?(?:built|created|made|developed|generated|set up)\s+(?:a|an|the|your)\s+(?:(?!about\b|for\b|on\b|of\b)[\w'"-]+\s+){0,3}(?:app|application|game|website|site|file|project|script|program|tool)\b/i;
const anOffer = /\bif you(?:'d| would)?\b|\bwould you like\b|\bshall i\b|\bonce you\b|\bwant me to\b|\?\s*$/i;

/** Work promised or a look reported, in a reply from a turn that ran no tool at all. */
export function claimsWorkNothingDid(text: string, toolsRun: number): boolean {
  if (toolsRun > 0) return false;
  return (text ?? "").split(/(?<=[.!?])\s+/).some((sentence) => (promisesWork.test(sentence) || claimsToHaveLooked.test(sentence) || claimsToHaveMade.test(sentence)) && !anOffer.test(sentence));
}

export const correctionForUnstartedWork = "You have not opened, read or changed anything: you ran no tool. Either call a tool now "
  + "and report what it returned, or say plainly that nothing has been started and ask for one first step. Do not say you have "
  + "looked at the project, and do not say you will build it.";

export const nothingWasStarted = "Nothing has been started: I did not open or change anything for that reply. I work one step at a time "
  + "and cannot build a whole game in one go. Give me one step, for example \"list the files in my game's folder\" or \"explain how "
  + "my game reads input\".";
