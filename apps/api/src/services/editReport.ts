/**
 * What a change to a project's code really was, read from the edit calls themselves.
 *
 * Live, asked for a pause on Escape with a test, a 7B model added one line (`if (game.state === 'paused') return;`),
 * then said the pause worked and the tests had run. Nothing sets that state, no key was handled and no test was written.
 * The lines that were added are shown instead, so what was done and what was not can be seen.
 */
export type CodeEdit = { path: string; added: string[] };

const shownLines = 20;
const notes = /\.(?:md|txt)$/i;
const testFile = /(?:^|[\\/])tests?[\\/]|[._-](?:test|spec)\.|(?:^|[\\/])test_/i;
const asksForATest = /\b(?:add|write|include|create)\b[^.?!\n]{0,40}\btests?\b/i;

/** The lines a write put in that were not there before. */
export function editFrom(name: string, args: Record<string, unknown>): CodeEdit | null {
  if (name !== "edit_file" && name !== "write_file") return null;
  const path = String(args.path ?? "");
  if (!path || notes.test(path)) return null;
  const before = new Set(String(args.old_text ?? "").split("\n").map((line) => line.trim()));
  const added = String(args.new_text ?? args.append ?? args.content ?? "")
    .split("\n")
    .filter((line) => line.trim() && !before.has(line.trim()));
  return { path, added };
}

export function editReport(project: string, edits: CodeEdit[], request: string): string {
  const files = [...new Set(edits.map((edit) => edit.path))];
  const added = edits.flatMap((edit) => edit.added);
  const count = added.length === 1 ? "1 line added" : `${added.length} lines added`;
  const lines = [`I changed ${files.join(", ")} in ${project} (${added.length > 0 ? count : "lines removed, none added"}).`];
  if (added.length > 0) {
    lines.push(["```", ...added.slice(0, shownLines).map((line) => line.replace(/\r$/, "")),
      ...(added.length > shownLines ? [`... ${added.length - shownLines} more`] : []), "```"].join("\n"));
  }
  if (asksForATest.test(request) && !files.some((file) => testFile.test(file))) {
    lines.push("No test was added, although you asked for one.");
  }
  lines.push("That is all that changed. I have not confirmed that it does what you asked - compare the lines above with your request, and try it.");
  return lines.join("\n\n");
}
