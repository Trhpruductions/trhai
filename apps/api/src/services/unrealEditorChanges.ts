import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";
import { unrealEditorConnected, unrealNotConnected } from "./unrealInspectionQueue.js";

/*
 * Changes in the Unreal Editor, kept apart from reading it.
 *
 * Reading (unrealInspectionQueue.ts) needs no permission beyond the plugin's key. Changing has its
 * own switch, off until the person turns it on, its own queue and endpoints, and each change is
 * held for a yes in chat. The plugin does each one inside an editor transaction, so Ctrl+Z there
 * undoes it, and saves nothing: the level and any new Blueprint stay unsaved until the person saves.
 */

export const editorItems = ["cube", "sphere", "cylinder", "cone", "plane", "point_light", "spot_light", "directional_light", "player_start", "camera"] as const;
export const blueprintParents = ["actor", "pawn", "character", "game_mode"] as const;

export type EditorChange =
  | { action: "add"; item: typeof editorItems[number]; name?: string; at?: [number, number, number] }
  | { action: "move"; name: string; at: [number, number, number] }
  | { action: "remove"; name: string }
  | { action: "blueprint"; name: string; parent: typeof blueprintParents[number] }
  | { action: "undo" };

const itemWords: [RegExp, typeof editorItems[number]][] = [
  [/^(?:cube|box)$/, "cube"], [/^(?:sphere|ball)$/, "sphere"], [/^cylinder$/, "cylinder"], [/^cone$/, "cone"],
  [/^(?:plane|floor)$/, "plane"], [/^(?:point ?light|light)$/, "point_light"], [/^spot ?light$/, "spot_light"],
  [/^(?:sun|directional ?light)$/, "directional_light"], [/^player ?start$/, "player_start"], [/^camera$/, "camera"]
];

const polite = "^(?:(?:hey|ok|okay|now)[, ]+)?(?:please\\s+|can you\\s+|could you\\s+|would you\\s+)?";
const place = "(?:level|map|editor|scene)";
const inPlace = `\\s+(?:in|to|into|on|from)\\s+(?:the|my)\\s+(?:unreal\\s+)?${place}`;
const number = "(-?\\d{1,7}(?:\\.\\d+)?)";
const position = `\\s+(?:at|to)\\s+${number}(?:\\s*,\\s*|\\s+)${number}(?:\\s*,\\s*|\\s+)${number}`;
const named = "(?:\\s+(?:called|named)\\s+([A-Za-z][A-Za-z0-9_]{0,39}))";
const end = "(?:\\s+please)?\\s*[.!?]*$";

const addWords = "(cube|box|sphere|ball|cylinder|cone|plane|floor|point ?light|spot ?light|directional ?light|sun|light|player ?start|camera)";
const addPattern = new RegExp(`${polite}(?:add|place|put|spawn|drop)\\s+(?:a|an|one)\\s+${addWords}${named}?${inPlace}${named}?(?:${position})?${end}`, "i");
const movePattern = new RegExp(`${polite}move\\s+(?:the\\s+)?([A-Za-z][A-Za-z0-9_]{0,63})${inPlace}${position}${end}`, "i");
const removePattern = new RegExp(`${polite}(?:remove|delete)\\s+(?:the\\s+)?([A-Za-z][A-Za-z0-9_]{0,63})${inPlace}${end}`, "i");
// "blueprint" is Unreal's own word, so no "in the level" is needed to tell what is meant.
const blueprintPattern = new RegExp(`${polite}(?:make|create|add)\\s+(?:me\\s+)?(?:a\\s+|an\\s+)?(?:new\\s+)?(?:(actor|pawn|character|game ?mode)\\s+)?blueprint${named}(?:\\s+in\\s+(?:the|my)\\s+(?:unreal\\s+)?(?:editor|project))?${end}`, "i");

// Only with the editor or level named: "undo that" alone is about the last thing done in chat.
const undoPattern = new RegExp(`${polite}(?:undo\\s+(?:that|the last change|the change|it)${inPlace}|undo the (?:unreal )?${place} change)${end}`, "i");

const spot = (x: string | undefined, y: string | undefined, z: string | undefined): [number, number, number] | undefined =>
  x !== undefined && y !== undefined && z !== undefined ? [Number(x), Number(y), Number(z)] : undefined;

/** A message that is only one change to make in the editor, or null. */
export function editorChangeRequest(message: string): EditorChange | null {
  const text = message.trim().replace(/\s+/g, " ");
  if (undoPattern.test(text)) return { action: "undo" };
  const add = addPattern.exec(text);
  if (add) {
    const word = add[1].toLowerCase();
    const item = itemWords.find(([pattern]) => pattern.test(word))?.[1];
    if (!item) return null;
    const name = add[2] ?? add[3];
    const at = spot(add[4], add[5], add[6]);
    return { action: "add", item, ...(name ? { name } : {}), ...(at ? { at } : {}) };
  }
  const move = movePattern.exec(text);
  if (move) return { action: "move", name: move[1], at: spot(move[2], move[3], move[4])! };
  const remove = removePattern.exec(text);
  if (remove) return { action: "remove", name: remove[1] };
  const blueprint = blueprintPattern.exec(text);
  if (blueprint) {
    const parent = (blueprint[1]?.toLowerCase().replace(/ ?mode$/, "_mode") ?? "actor") as typeof blueprintParents[number];
    return { action: "blueprint", name: blueprint[2], parent };
  }
  return null;
}

/** Whether held arguments are a change the plugin knows. They are replayed as they were shown. */
export function asEditorChange(value: unknown): EditorChange | null {
  if (!value || typeof value !== "object") return null;
  const change = value as Record<string, unknown>;
  const text = (key: string) => (typeof change[key] === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(change[key] as string) ? (change[key] as string) : null);
  const at = Array.isArray(change.at) && change.at.length === 3 && change.at.every((n) => typeof n === "number" && Number.isFinite(n))
    ? (change.at as [number, number, number]) : null;
  if (change.action === "undo") return { action: "undo" };
  if (change.action === "add" && editorItems.includes(change.item as never)) {
    return { action: "add", item: change.item as typeof editorItems[number], ...(text("name") ? { name: text("name")! } : {}), ...(at ? { at } : {}) };
  }
  if (change.action === "move" && text("name") && at) return { action: "move", name: text("name")!, at };
  if (change.action === "remove" && text("name")) return { action: "remove", name: text("name")! };
  if (change.action === "blueprint" && text("name") && blueprintParents.includes(change.parent as never)) {
    return { action: "blueprint", name: text("name")!, parent: change.parent as typeof blueprintParents[number] };
  }
  return null;
}

const words = (item: string) => item.replace(/_/g, " ");

/** "add a cube at 0, 0, 100 to the level open in Unreal Editor". */
export function describeEditorChange(change: EditorChange): string {
  if (change.action === "undo") return "undo the last change I made in Unreal Editor";
  if (change.action === "add") {
    return `add a ${words(change.item)}${change.name ? ` called ${change.name}` : ""}${change.at ? ` at ${change.at.join(", ")}` : " at 0, 0, 0"} to the level open in Unreal Editor`;
  }
  if (change.action === "move") return `move ${change.name} to ${change.at.join(", ")} in the level open in Unreal Editor`;
  if (change.action === "remove") return `remove ${change.name} from the level open in Unreal Editor (only something I added there can be removed)`;
  return `make an empty ${words(change.parent)} Blueprint called ${change.name} in the project open in Unreal Editor, under Content/AETHQORIN`;
}

/** What can be taken back afterwards, said before the yes. A new Blueprint is not in the editor's undo. */
export function editorChangeAfterwards(change: EditorChange): string {
  if (change.action === "blueprint") return "It is not saved until you save it in the editor.";
  if (change.action === "undo") return "Nothing is saved until you save.";
  return "Ctrl+Z in the editor undoes it, and nothing is saved until you save.";
}

const permissionFile = () => dataFile("unreal-editor.json");

/** The person's own switch. Anything but a clear yes on disk is no. */
export function editorChangesAllowed(): boolean {
  const file = permissionFile();
  if (!existsSync(file)) return false;
  try {
    return (readProtectedJsonFile(file) as { changes?: unknown } | null)?.changes === true;
  } catch {
    return false;
  }
}

export function allowEditorChanges(allowed: boolean): void {
  const file = permissionFile();
  mkdirSync(path.dirname(file), { recursive: true });
  writeProtectedJsonFile(file, { changes: allowed, at: new Date().toISOString() });
}

export const editorChangesOff = "Changing the editor is off. Turn on \"Let it make changes\" in the Unreal Editor panel on the Code screen, then ask again. Nothing was changed.";
export const editorPluginTooOld = "The AETHQORIN Bridge plugin in your project can only read. Copy the newer plugin into the project and open it again, then ask. Nothing was changed.";

export type EditorChangeOutcome = { ok: boolean; text: string };
type Waiting = { id: string; token: string | null; change: EditorChange; finish: (outcome: EditorChangeOutcome) => void };

const CHANGE_LIFE_MS = 30_000;
const SILENT_AFTER_MS = 20_000;
let waiting: Waiting | null = null;
let lastAsked = 0;

/** One change at a time. It is handed out once: a change is never done twice because an answer was lost. */
export function claimEditorChange(now = Date.now()): ({ id: string; claimToken: string } & EditorChange) | null {
  lastAsked = now;
  if (!waiting || waiting.token || !editorChangesAllowed()) return null;
  waiting.token = randomUUID();
  return { id: waiting.id, claimToken: waiting.token, ...waiting.change };
}

export function completeEditorChange(id: unknown, claimToken: unknown, ok: unknown, text: unknown): boolean {
  if (!waiting || waiting.id !== id || waiting.token === null || waiting.token !== claimToken) return false;
  if (typeof ok !== "boolean" || typeof text !== "string" || !text.trim() || text.length > 4000) return false;
  waiting.finish({ ok, text: text.trim() });
  return true;
}

/** The plugin that can make changes asks for them every other second. */
export function editorTakesChanges(now = Date.now()): boolean {
  return lastAsked > 0 && now - lastAsked <= SILENT_AFTER_MS;
}

/** Why a change cannot be made now, or null when it can. */
export function editorChangeRefusal(now = Date.now()): string | null {
  if (!editorChangesAllowed()) return editorChangesOff;
  if (!unrealEditorConnected(now)) return unrealNotConnected.replace("Nothing was inspected.", "Nothing was changed.");
  if (!editorTakesChanges(now)) return editorPluginTooOld;
  return null;
}

export function submitEditorChange(change: EditorChange, lifeMs = CHANGE_LIFE_MS): Promise<EditorChangeOutcome> {
  const refusal = editorChangeRefusal();
  if (refusal) return Promise.resolve({ ok: false, text: refusal });
  if (waiting) return Promise.resolve({ ok: false, text: "Another change is still being made in the editor. Nothing was changed by this one." });
  return new Promise((resolve) => {
    const entry: Waiting = {
      id: randomUUID(),
      token: null,
      change,
      finish: (outcome) => {
        clearTimeout(timer);
        if (waiting === entry) waiting = null;
        resolve(outcome);
      }
    };
    const timer = setTimeout(() => entry.finish(entry.token
      // It was handed to the editor, so whether it happened is not known here.
      ? { ok: false, text: "Unreal Editor took the change and did not say how it went. Look in the editor before asking again." }
      : { ok: false, text: "Unreal Editor did not take the change in time. Nothing was changed." }), lifeMs);
    waiting = entry;
  });
}

export function resetEditorChanges(): void {
  waiting?.finish({ ok: false, text: "Cancelled." });
  waiting = null;
  lastAsked = 0;
}
