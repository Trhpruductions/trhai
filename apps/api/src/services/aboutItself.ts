// Questions and orders about the app's own doings: its version, what it is doing, "undo that", "stop".
// The app knows these and a model does not. Left to fall through, they got a planning questionnaire,
// "Nothing is pending to delete", or whatever the model made up about itself.

import path from "node:path";
import { listRunningApps } from "./appRunner.js";
import { readChangeJournal } from "./changeJournal.js";
import { isUnrealGameOpen, stopUnrealGame } from "./unrealProject.js";
import { checkForUpdates } from "./updates.js";
import { undoWorkspaceChange, workspaceRoot } from "./workspace.js";

export type AboutItself = { text: string; strategy: string };

type Context = {
  /** An action waiting for a yes, in the person's words for it, or null. */
  waitingFor: string | null;
  /** The Unreal game folders in the workspace. */
  games: string[];
  /** The apps running, when the caller has its own list. */
  runningApps?: () => { project: string }[];
  now?: number;
};

const polite = String.raw`^\s*(?:(?:please|can you|could you|ok|okay|hey|so)[\s,]+)*`;
const end = String.raw`(?:\s+(?:please|now|yet|for me|right now))*\s*[.!?]*\s*$`;
const asking = (body: string) => new RegExp(`${polite}(?:${body})${end}`, "i");

const version = asking(String.raw`(?:what|which) version (?:are you|is (?:this|the app|my app)|am i (?:on|running|using))|what(?:'s| is) (?:your|the app(?:'s)?) version`
  + String.raw`|(?:is|are) (?:my |the |this )?(?:app|you) (?:up to date|updated|on the (?:latest|newest) version)|(?:are there|is there) (?:an |any )?updates?(?: for (?:you|the app))?`);
const undo = asking(String.raw`(?:undo|revert|take back)(?: (?:that|it|this|the last (?:change|one|thing)|your last change|that change|what you (?:just )?did))?`);
const stop = asking(String.raw`(?:stop|halt)(?: (?:it|that|everything|the game|my game))?`);
const status = asking(String.raw`(?:did you|have you) (?:finish(?:ed)?|done it|do it)(?: it| that)?|(?:are you|is it) (?:done|finished|still working)`
  + String.raw`|what are you (?:working on|doing)|(?:show me |tell me )?what(?:'s| is) (?:happening|going on|running)|show me what you(?:'re| are) (?:doing|working on)`);

/** How long ago a change may be and still be what "undo that" means. */
const recentMs = 60 * 60_000;

function ago(at: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 90) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} hours ago` : `${Math.round(hours / 24)} days ago`;
}

/** A file the way the person knows it: inside the workspace, from the workspace down. */
function known(file: string): string {
  const inside = path.relative(workspaceRoot(), file);
  return inside && !inside.startsWith("..") && !path.isAbsolute(inside) ? inside.replace(/\\/g, "/") : file;
}

const openGames = (games: string[]): string[] => games.filter((game) => isUnrealGameOpen(path.join(workspaceRoot(), game)));

function runningNow(context: Context): string[] {
  const open = openGames(context.games);
  const apps = (context.runningApps ?? listRunningApps)().map((app) => app.project);
  return [...open, ...apps.filter((project) => !open.includes(project))];
}

export async function answerAboutItself(message: string, context: Context): Promise<AboutItself | null> {
  const text = (message ?? "").trim();
  if (text.length > 90) return null;
  const now = context.now ?? Date.now();

  if (version.test(text)) {
    const check = await checkForUpdates();
    const newer = check.updateAvailable && check.latest ? ` Version ${check.latest.version} is out.`
      : check.checkError ? ` I could not check for a newer one. ${check.checkError}`
        : " That is the newest published version.";
    return { text: `This is version ${check.currentVersion}.${newer}`, strategy: "about" };
  }

  if (undo.test(text)) {
    const last = readChangeJournal().at(-1);
    if (!last) return { text: "There is no file change of mine to undo.", strategy: "about" };
    if (now - Date.parse(last.at) > recentMs) {
      return { text: `Nothing was undone. The last file I changed was ${known(last.path)}, ${ago(last.at, now)}. If that is the one you mean, undo it on the Files page.`, strategy: "failed" };
    }
    const result = undoWorkspaceChange(last.id);
    if (!result.ok) return { text: result.reason, strategy: "failed" };
    return {
      text: result.action === "deleted" ? `Undone: ${result.path} was new, so it is removed.` : `Undone: ${result.path} is back as it was before.`,
      strategy: "about"
    };
  }

  if (stop.test(text)) {
    if (context.waitingFor) return null;
    // Only the two cases nothing else covers: a game open, or nothing running at all. Which app to
    // stop, when some are running, is decided where apps are stopped.
    const games = openGames(context.games);
    if (games.length > 0) {
      const stopped = games.filter((game) => stopUnrealGame(path.join(workspaceRoot(), game)));
      return stopped.length > 0
        ? { text: `Stopped ${stopped.join(" and ")}.`, strategy: "about" }
        : { text: `I could not stop ${games.join(" and ")}.`, strategy: "failed" };
    }
    return runningNow(context).length === 0
      ? { text: "I have nothing running to stop. An answer still being written has its own Stop button.", strategy: "about" }
      : null;
  }

  if (status.test(text)) {
    if (context.waitingFor) return { text: `Not yet: I am waiting for your yes to ${context.waitingFor}.`, strategy: "about" };
    const running = runningNow(context);
    const last = readChangeJournal().at(-1);
    return {
      text: (running.length > 0 ? `Running now: ${running.join(", ")}.` : "Nothing of mine is running right now.")
        + (last ? ` The last file I changed was ${known(last.path)}, ${ago(last.at, now)}.` : " I have not changed any file yet."),
      strategy: "about"
    };
  }

  return null;
}
