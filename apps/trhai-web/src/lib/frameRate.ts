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
