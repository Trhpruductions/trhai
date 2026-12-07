// How often the decorative animations draw - the core and the particles.
//
// They already stop when the window is hidden (minimised, or covered so the
// system says nobody can see it). Behind another program they are still drawn,
// on the same graphics card that program - a game, OBS - is using. Nobody is
// watching them closely then, so they drop to a few frames a second and give
// the card back; in front again, they are back at full rate on the next frame.

/** Frames a second while the window is not the one in front. */
export const backgroundFps = 10;

/**
 * Milliseconds between frames: `fps` while the window is in front, at most
 * backgroundFps while it is not.
 */
export function frameIntervalFor(fps: number, focused: boolean): number {
  return 1000 / (focused ? fps : Math.min(fps, backgroundFps));
}

/** Whether this window is the one in front. True where there is no document to ask. */
export function windowInFront(): boolean {
  return typeof document === "undefined" || document.hasFocus();
}

/**
 * How many 60fps frames a step of `elapsedMs` is worth, for animations that
 * move by a fraction per frame. Capped at the background rate's step, so a
 * window behind another moves at the same speed rather than in slow motion,
 * and one that stalled does not resume with an enormous jump.
 */
export function framesWorth(elapsedMs: number): number {
  return Math.min(60 / backgroundFps, Math.max(0, elapsedMs) / (1000 / 60));
}

/** How often the live readings are taken while another program is in front (they are every few seconds in front). */
export const backgroundPollMs = 20_000;

/**
 * Whether a poll that last ran at `lastMs` should run now: every `everyMs` in front, and no more often than
 * backgroundPollMs behind another program. Each reading of the graphics card starts nvidia-smi, which a game
 * running at the same time can feel.
 */
export function pollDue(lastMs: number, nowMs: number, everyMs: number, inFront: boolean): boolean {
  return nowMs - lastMs >= (inFront ? everyMs : Math.max(everyMs, backgroundPollMs)) - 50;
}

type FrontWindow = Pick<Window, "addEventListener" | "removeEventListener"> & { document: Pick<Document, "hasFocus"> };

/**
 * Puts data-window="back" on the page while another program is in front, and takes it away when this window
 * is in front again. The stylesheets pause their endless decoration on it (--ambient-motion in globals.css):
 * drawn behind a game or a browser, it still costs the graphics card every frame. Returns the undo.
 */
export function trackWindowFront(root: HTMLElement = document.documentElement, view: FrontWindow = window): () => void {
  const show = (front: boolean) => {
    if (front) root.removeAttribute("data-window");
    else root.setAttribute("data-window", "back");
  };
  const onFocus = () => show(true);
  const onBlur = () => show(false);
  show(view.document.hasFocus());
  view.addEventListener("focus", onFocus);
  view.addEventListener("blur", onBlur);
  return () => {
    view.removeEventListener("focus", onFocus);
    view.removeEventListener("blur", onBlur);
    root.removeAttribute("data-window");
  };
}
