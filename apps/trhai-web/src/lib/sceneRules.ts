// When the core's full scene opens: while AETHQORIN is really working with tools (a search, a file, a
// build), not for an ordinary chat answer. Asked for 2026-12-10: "go to its own scene ... to show what is
// happening, like Jarvis would".
//
// It opens when the first tool of a turn starts, stays through the rest of that turn and while the reply
// is being read aloud, and closes when everything is over. Minimizing it holds it shut for the rest of
// that turn only; the next request that uses a tool opens it again.

export type SceneInput = {
  /** The setting: on unless the person turned it off. */
  enabled: boolean;
  /** The turn the person minimized the scene in, if any. */
  minimizedTurn: number | null;
  /** How many requests have been made in this conversation; the turn in progress is the latest. */
  turn: number;
  state: "idle" | "thinking" | "executing" | "success" | "interrupted" | "error";
  /** How many tool steps this turn has had so far. */
  steps: number;
  /** The reply is being read aloud. */
  speaking: boolean;
};

export function sceneWanted(input: SceneInput): boolean {
  if (!input.enabled) return false;
  if (input.minimizedTurn !== null && input.minimizedTurn === input.turn) return false;
  if (input.state === "executing") return true;
  return input.steps > 0 && (input.state === "thinking" || input.state === "success" || input.speaking);
}
