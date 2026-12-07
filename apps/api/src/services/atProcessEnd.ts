/**
 * Runs something when the process ends, after everything else that runs then.
 *
 * "exit" listeners run in the order they were added, and a clean-up that removes a folder has
 * to come after whatever still writes into it. The activity record is saved as the process
 * ends: with the removal added first, the folder was removed and then written back.
 *
 * So the listener here moves itself to the end whenever another one is added. Listeners made
 * here carry a mark and leave each other alone; without that, two of them would each keep
 * moving behind the other for ever.
 *
 * Imports nothing, so the tests' set-up can load it before it has set anything.
 */
const mark = Symbol.for("trhai.atProcessEnd");

type Marked = (() => void) & { [mark]?: true };

export function atProcessEnd(run: () => void): void {
  const last: Marked = () => run();
  last[mark] = true;
  process.on("exit", last);
  process.on("newListener", (event, added) => {
    if (event !== "exit" || (added as Marked)[mark]) return;
    // The new listener is not in the list yet: move behind it once it is.
    queueMicrotask(() => {
      process.removeListener("exit", last);
      process.on("exit", last);
    });
  });
}
