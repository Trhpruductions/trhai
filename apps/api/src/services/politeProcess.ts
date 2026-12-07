// The heavy programs the app starts run below normal priority, so the PC stays usable while they
// work: the model engine, ffmpeg (videos, music videos, recordings), the frame renderer, whisper,
// Piper, picture making, a project's tests, and a command the assistant runs (a build, an install).
//
// Below normal means Windows serves everything at normal priority first - a game, the browser, a
// stream, whatever the person is doing - and the app's work takes the time left over. On a quiet
// PC it runs as fast as before. A program started by one of these inherits the lower priority, so
// a build's compilers do too.
//
// It never fails a job: a program left at normal priority still works, it is only less polite.

import os from "node:os";

export function lowerPriority(
  pid: number | undefined,
  set: (pid: number, priority: number) => void = (target, priority) => os.setPriority(target, priority)
): boolean {
  if (!pid) return false;
  try {
    set(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    return true;
  } catch {
    return false;
  }
}
