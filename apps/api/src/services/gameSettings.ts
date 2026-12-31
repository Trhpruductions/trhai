import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// A game's own settings, changed by asking.
//
// "set the round time to 60" needed a model to find the right file, the right
// line and the right name, and a small local model got at least one of them
// wrong. An Unreal game keeps such numbers in Config/DefaultGame.ini under its
// own classes, so the app reads that list and changes one line of it. Nothing
// else in the file is touched.
//
// What the file may say above a setting:
//
//   ; also: round time, round length (10 to 999)
//   RoundSeconds=99
//
// "also" gives the plain names people use; the range is what the game accepts.

export type GameSetting = {
  section: string;
  key: string;
  value: string;
  /** What to call it: the first plain name, or the key in words. */
  label: string;
  names: string[];
  min: number | null;
  max: number | null;
};

export const gameSettingsFile = "Config/DefaultGame.ini";

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
const inWords = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

function readText(file: string): string | null {
  try {
    const raw = readFileSync(file);
    // Unreal writes UTF-16 when a file holds other than plain letters; rewriting that here would damage it.
    if ((raw[0] === 0xff && raw[1] === 0xfe) || (raw[0] === 0xfe && raw[1] === 0xff)) return null;
    return raw.toString("utf8");
  } catch {
    return null;
  }
}

function moduleNames(dir: string): string[] {
  try {
    return readdirSync(path.join(dir, "Source"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** The numbers and on/off switches under the project's own classes, in the order the file has them. */
export function readGameSettings(dir: string): GameSetting[] {
  const text = readText(path.join(dir, gameSettingsFile));
  if (text === null) return [];
  const own = new Set(moduleNames(dir).map((name) => name.toLowerCase()));
  const found: GameSetting[] = [];
  let section = "";
  let note = "";
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const header = /^\s*\[(.+)\]\s*$/.exec(line);
    if (header) {
      section = header[1];
      note = "";
      continue;
    }
    const comment = /^\s*;\s*also:\s*(.+)$/i.exec(line);
    if (comment) {
      note = comment[1];
      continue;
    }
    const setting = /^\s*([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?|true|false)\s*$/i.exec(line);
    const owner = /^\/Script\/([^./]+)\./.exec(section)?.[1]?.toLowerCase();
    if (setting && owner && own.has(owner)) {
      const range = /\(\s*(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)\s*\)/.exec(note);
      const aliases = note.replace(/\(.*?\)/g, "").split(",").map((name) => name.trim()).filter(Boolean);
      found.push({
        section, key: setting[1], value: setting[2],
        label: aliases[0] ?? inWords(setting[1]),
        names: [...new Set([...aliases, inWords(setting[1])].map(squash))],
        min: range ? Number(range[1]) : null,
        max: range ? Number(range[2]) : null
      });
    }
    if (line.trim()) note = "";
  }
  return found;
}

/** Why this value cannot go into this setting, or null when it can. */
export function refusedValue(setting: GameSetting, value: string): string | null {
  if (/^(?:true|false)$/i.test(setting.value)) return /^(?:true|false)$/i.test(value) ? null : `${setting.label} is on or off, so it takes true or false`;
  const number = Number(value);
  if (!Number.isFinite(number)) return `${setting.label} takes a number`;
  if (!setting.value.includes(".") && !Number.isInteger(number)) return `${setting.label} takes a whole number`;
  if ((setting.min !== null && number < setting.min) || (setting.max !== null && number > setting.max)) {
    return `${setting.label} can be ${setting.min} to ${setting.max}`;
  }
  return null;
}

/** The settings file with this one value changed, every other character as it was. Null when the line is not there. */
export function withSetting(dir: string, setting: GameSetting, value: string): string | null {
  const text = readText(path.join(dir, gameSettingsFile));
  if (text === null) return null;
  let section = "";
  let changed = false;
  // Split on the line breaks but keep them, so a Windows file stays a Windows file.
  const parts = text.split(/(\r?\n)/).map((line) => {
    const header = /^\uFEFF?\s*\[(.+)\]\s*$/.exec(line);
    if (header) section = header[1];
    if (changed || section !== setting.section) return line;
    return line.replace(new RegExp(`^(\\s*${setting.key}\\s*=\\s*)(\\S+)(\\s*)$`), (_all, before: string, _old: string, after: string) => {
      changed = true;
      return `${before}${value}${after}`;
    });
  });
  return changed ? parts.join("") : null;
}

export type GameSettingRequest =
  | { action: "list"; project: string }
  | { action: "read"; project: string; setting: GameSetting }
  | { action: "set"; project: string; setting: GameSetting; value: string }
  | { action: "unknown"; project: string; name: string; settings: GameSetting[] };

export type GameWithSettings = { project: string; settings: GameSetting[] };

const polite = String.raw`(?:(?:please|can you|could you|now)\s+)*`;
const listing = new RegExp(
  String.raw`^\s*${polite}(?:what (?:settings )?can i change|what (?:are|is) (?:the |my )?(?:game )?settings|what settings (?:are there|does it have)|(?:show|list)(?: me)? (?:the |my )?(?:game |game's )?settings|game settings)`
  + String.raw`(?:\s+(?:in|for|of|on)\s+(.+?))?(?:\s+please)?\s*[.!?]*\s*$`, "i");
const changing = new RegExp(
  String.raw`^\s*${polite}(?:set|change|make|put)\s+(.+?)\s+(?:(?:to|at)\s+|=\s*)?(-?\d+(?:\.\d+)?|true|false)`
  + String.raw`(?:\s+(?:seconds?|secs?|s|rounds?|hp|health|points?))?(?:\s+(?:in|for|on)\s+(.+?))?(?:\s+(?:please|now))?\s*[.!?]*\s*$`, "i");

// "what is the round time?", "how many rounds to win": answered only when the name is one a file gives.
const reading = new RegExp(
  String.raw`^\s*${polite}(?:what(?:'s| is| are)|how (?:long|many|much)(?: (?:is|are))?|show me|tell me)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:set (?:to|at)|right now|now))?`
  + String.raw`(?:\s+(?:in|for|on)\s+(.+?))?\s*[.!?]*\s*$`, "i");
// "give Kat 15 health" is "set Kat health to 15".
const giving = new RegExp(
  String.raw`^\s*${polite}give\s+(.+?)\s+(\d+)\s+(health|hp|lives|points)(?:\s+(?:in|for|on)\s+(.+?))?(?:\s+(?:please|now))?\s*[.!?]*\s*$`, "i");

/** "my game", "the game": any Unreal game, when there is only one to mean. */
const theGame = /^(?:(?:the|my)\s+)?(?:unreal\s+)?(?:game|project)$/i;

/**
 * A message that is only about an Unreal game's settings: what they are, or one
 * to change. Null for anything else, so the model reads it. A change is taken
 * only when the name is one a game's settings file gives; a message naming the
 * game with a setting it does not have is answered with the ones it does.
 */
export function gameSettingRequest(
  message: string,
  games: GameWithSettings[],
  active: string | null | undefined
): GameSettingRequest | null {
  if (games.length === 0) return null;
  const byTarget = (target: string): GameWithSettings | null | undefined => {
    const said = target.trim().replace(/^(?:the|my)\s+/i, "");
    const named = games.find((game) => [said, said.replace(/\s+(?:game|project)$/i, "")].map(squash).includes(squash(game.project)));
    if (named) return named;
    return theGame.test(target.trim()) ? null : undefined; // null: "the game"; undefined: something else
  };
  const only = () => (games.length === 1 && (!active || active === games[0].project) ? games[0] : null);

  const list = listing.exec(message ?? "");
  if (list) {
    // "what can I change in my game settings": the game is what comes before "settings".
    const where = list[1]?.replace(/(?:'s)?\s+settings$/i, "");
    const target = where && !/^(?:(?:the|my)\s+)?settings$/i.test(where) ? byTarget(where) : null;
    if (target === undefined) return null;
    const game = target ?? only();
    return game ? { action: "list", project: game.project } : null;
  }

  const having = (name: string, candidates: GameWithSettings[]) => candidates.flatMap((game) => game.settings
    .filter((setting) => setting.names.includes(squash(name)) || setting.names.includes(squash(`my ${name}`)))
    .map((setting) => ({ game, setting })));
  const meant = (found: ReturnType<typeof having>, target: GameWithSettings | null) =>
    target ? found[0] : found.find((one) => one.game.project === active) ?? (found.length === 1 && only() ? found[0] : undefined);

  const read = reading.exec(message ?? "");
  if (read) {
    const target = read[2] ? byTarget(read[2]) : null;
    if (target === undefined) return null;
    const one = meant(having(read[1], target ? [target] : games), target);
    return one ? { action: "read", project: one.game.project, setting: one.setting } : null;
  }

  const gift = giving.exec(message ?? "");
  const change = gift
    ? [gift[0], `${gift[1]} ${gift[3]}`, gift[2], gift[4]]
    : changing.exec(message ?? "");
  if (!change) return null;
  let name = change[1];
  let target: GameWithSettings | null | undefined = change[3] ? byTarget(change[3]) : null;
  // "my game's round time", "the round time in CatfightUE to 60"
  const owner = /^(?:the|my)\s+game(?:'s)?\s+/i.exec(name);
  if (owner) name = name.slice(owner[0].length);
  const inside = /^(.*?)\s+(?:in|for|on|of)\s+(.+)$/i.exec(name);
  if (inside && target === null && byTarget(inside[2]) !== undefined) {
    name = inside[1];
    target = byTarget(inside[2]);
  }
  if (target === undefined) return null;
  name = name.replace(/^(?:the|my)\s+/i, "");

  const one = meant(having(name, target ? [target] : games), target);
  if (one) return { action: "set", project: one.game.project, setting: one.setting, value: change[2] };
  return target ? { action: "unknown", project: target.project, name, settings: target.settings } : null;
}

export function settingsList(settings: GameSetting[]): string {
  return settings.map((setting) => `- ${setting.label}: ${setting.value}`
    + (setting.min !== null ? ` (${setting.min} to ${setting.max})` : "")).join("\n");
}
