// What each tool is allowed to do without being asked.
//
// The ladder from the product vision, applied to the tools that actually
// exist rather than to a hypothetical set:
//
//   1 safe        reading, searching, analysing        runs automatically
//   2 development creating and modifying in the        runs automatically
//                 workspace
//   3 destructive deleting, or overwriting something   confirmation required
//                 that cannot be recovered
//   4 external    publishing, sending, spending        confirmation required
//
// Two decisions worth stating, because both could reasonably have gone the
// other way.
//
// Level 2 runs automatically. Requiring a click before every file write would
// make the assistant useless for the thing it is mainly for.
//
// What bounds a level 2 write has changed, and the old reasoning here was left
// behind by it. This used to say the workspace guard meant "a level 2 tool
// cannot reach outside it, so the blast radius is a directory the user chose,
// not the machine". That stopped being true when file access started following
// the machine-access switch: with it on, write_file and edit_file reach the
// whole disk.
//
// The bound is now that switch. It is on by default (commandRunner.ts; the
// owner's choice - TRHAI_MACHINE_ACCESS=off restores the closed default), can
// be granted for a fixed window when it is off, is not inherited by unattended
// runs, and refuses writes to system locations even when on. That is a real boundary — but it is a
// different one, and a comment claiming the old guarantee would be describing
// an app that no longer exists.
//
// Level 3 is about recoverability, not importance. write_file overwrites and
// is still level 2, because overwriting is the ordinary way of working on
// files. forget, delete_document, remove_task and remove_event destroy the
// only copy of something the user deliberately saved or wrote down, and
// nothing in this app can bring it back. run_command is level 3 for the other
// reason the ladder gives: it reaches outside the workspace entirely.

export type PermissionLevel = 1 | 2 | 3 | 4;

export const permissionLabels: Record<PermissionLevel, string> = {
  1: "safe",
  2: "development",
  3: "destructive",
  4: "external"
};

/**
 * Every registered tool, with the level it runs at.
 *
 * Exhaustive by construction: a test asserts this covers exactly the tools
 * in the registry, so a new tool cannot be added without deciding what it is
 * allowed to do. An unlisted tool is treated as level 3 rather than level 1,
 * so the failure mode of forgetting is a refusal, not silent permission.
 */
export const toolPermissions: Record<string, PermissionLevel> = {
  // 1 — reads nothing but what is already stored, changes nothing.
  search_memory: 1,
  search_documents: 1,
  search_conversation: 1,
  list_memories: 1,
  list_documents: 1,
  read_document: 1,
  list_files: 1,
  // Reading a repository's state and history changes nothing (gitTools.ts).
  git_status: 1,
  git_log: 1,
  // npm audit reads the lock file and asks the registry; it runs none of the project's scripts and changes nothing.
  audit_dependencies: 1,
  git_diff: 1,
  // Finding, describing and querying a database: the file is opened read-only (sqliteDatabases.ts).
  list_databases: 1,
  describe_database: 1,
  query_database: 1,
  read_file: 1,
  calculate: 1,
  current_datetime: 1,
  days_between: 1,
  search_files: 1,
  shift_date: 1,
  shift_time: 1,
  // plan_app only describes what would be built; build_app is what builds it.
  plan_app: 1,
  // The one exception to "reads nothing but what is already stored": it
  // reads a page from the internet instead. Still level 1 by this ladder's
  // own definition — it changes nothing on this machine — but see
  // webFetch.ts for why that exception is safe to make at all.
  fetch_url: 1,
  // Reads public search-result pages; writes nothing, changes nothing. Reaches
  // the internet like fetch_url, and is bounded the same careful way.
  web_search: 1,
  list_schedules: 1,
  list_tasks: 1,
  // Reads the machine's own counters - the dashboard's readings - and changes nothing.
  system_status: 1,
  // Reads a document - from the knowledge base, or a file the read rules
  // allow - and asks the local model about it. Changes nothing.
  summarize_document: 1,
  // Reads an image file the read rules allow and shows it to the local
  // vision model. Changes nothing.
  look_at_image: 1,

  // 2 — creates or changes something. Bounded by the workspace on its own, or
  // by the machine-access switch when that has been granted.
  remember: 2,
  pin_memory: 2,
  write_document: 2,
  update_document: 2,
  // Writes new files - a Word document, a PDF - into the documents folder, or
  // where the user said when machine access allows it, and never replaces one
  // that is there. The same bound as write_file, with less reach to do harm.
  make_document: 2,
  // The same as make_document: new Excel and CSV files, never replacing one.
  make_spreadsheet: 2,
  // The same again: new PowerPoint and PDF files, never replacing one.
  make_presentation: 2,
  // New audio and video files from one the user named, never replacing a file and never touching the original.
  convert_media: 2,
  edit_image: 2,
  // A new audio file spoken from text the user gave, never replacing a file.
  speak_to_file: 2,
  // A new picture made from a description, never replacing a file.
  make_picture: 2,
  // The calendar, like the to-do list: reading it, adding to it, and taking something off for good.
  list_events: 1,
  add_event: 2,
  remove_event: 3,
  // The business books: reading is level 1 in effect, but these tools also write, so level 2 like add_task; deleting is its own tool.
  manage_contacts: 2,
  manage_invoices: 2,
  manage_ledger: 2,
  track_time: 2,
  remove_business_record: 3,
  // The growth records: the same ladder - these also write, so level 2; deleting is its own tool.
  manage_goals: 2,
  study_cards: 2,
  career_log: 2,
  remove_growth_record: 3,
  // The game project writes its own record, a design document and (for Godot) a small project into the game's folder,
  // never over a file that is there: level 2, like the other tools that write files.
  game_project: 2,
  // Unreal Editor inspection is read-only: it observes the editor and never changes the project.
  unreal_inspect: 1,
  // Reads a project's folder to say what it is and how it is built; nothing is run or written.
  inspect_project: 1,
  // The project record: a small JSON file in the project's own folder; a line taken off a list is the person's decision.
  project_notes: 2,
  // Packaging reads a project and writes one new zip into the workspace's exports folder, never over a file: level 2.
  package_project: 2,
  transcribe_file: 2,
  write_file: 2,
  // A commit or a branch is ordinary development and undoable with git itself; nothing here pushes,
  // resets or deletes (gitTools.ts).
  git_commit: 2,
  git_branch: 2,
  git_init: 2,
  // The one git tool that leaves the PC: held for a yes that names the remote and the branch. Never forces,
  // never deletes a remote branch, never runs a program the repository names, never handles a password (gitPush.ts).
  git_push: 4,
  // Targeted rather than wholesale, so if anything it is the safer of the two:
  // it changes the text it was given and cannot silently drop the rest of a file.
  edit_file: 2,
  // Renames or moves; never writes over anything, and goes back with "undo that".
  move_file: 2,
  build_app: 2,
  // Rewrites an app build_app wrote, in its own folder; data untouched.
  change_app: 2,
  // Starts a real process (a local server). A change to what the machine is
  // doing, like build_app, though bounded to a workspace app on a free port.
  run_app: 2,
  stop_app: 1,
  // Renders to disk and nothing beyond it - the same bound as build_app.
  make_video: 2,
  // Writes a video and its files to the workspace, drawn on the processor: the same bound as make_video.
  make_music_video: 2,
  // Says how that is getting on; changes nothing.
  music_video_status: 1,
  // Writes one self-contained HTML file to the workspace and shows it. A change
  // to disk, bounded to a rendering; level 2, the same as writing a file.
  render_mockup: 2,
  // Creating a schedule changes what this machine will do later, unattended.
  // That is a change, not a read - level 2, the same as writing a file.
  add_schedule: 2,
  change_schedule: 2,
  // Adding to the to-do list, or ticking something off, changes what is written down: a change, not a read.
  add_task: 2,
  complete_task: 2,

  // 3 — destroys the only copy of something the user chose to keep, or
  // reaches outside the workspace entirely.
  forget: 3,
  delete_document: 3,
  // Taking a task off the list for good: the only copy of something the user wrote down.
  remove_task: 3,
  // The only tool here not bounded by the workspace: it runs as the user and
  // can do anything they can.
  //
  // Level 3 here is NOT a confirmation prompt in practice, and it is worth
  // being exact about that rather than leaving a comfortable-sounding comment
  // in place. agentTools treats machine access being on as pre-authorisation
  // (`preAuthorised`), and access now defaults to on - so this tool runs
  // without asking. That is the behaviour the user asked for: an assistant
  // that has to beg before every command is one they have to manage.
  //
  // This entry still matters for everything else that reads the ladder -
  // changesSomething, the interface labels - and it becomes a real
  // confirmation again the moment access is switched off. What actually
  // constrains this tool day to day is elsewhere: an unattended run is refused
  // outright and cannot be confirmed into being, the tool is not offered to the
  // model at all while access is off, and every command is recorded with its
  // output and exit code whether it succeeded or not.
  run_command: 3,
  // A project's test script can run anything a shell can: held and shown first, like a command (testRunner.ts).
  run_tests: 3,
  // A DELETE or DROP cannot be taken back by the database itself. A whole copy is kept first, but the
  // person still sees the exact SQL and says yes: rows are the person's data, not the app's.
  change_database: 3,

  // 4 — reaches another person. A message cannot be unsent, and it goes out
  // under the user's own name and number, so each one is shown and approved:
  // there is no switch that pre-authorises these the way machine access does
  // for run_command, and an approval replays exactly the message that was shown.
  send_text: 4,
  send_email: 4
};

/**
 * Whether running this tool can have changed something.
 *
 * Read off the ladder rather than kept as a second list. agentLoop has a
 * `mutatingTools` set for a different job - whose output gets repeated verbatim
 * in the reply - and it does not contain edit_file. Reusing it as the record of
 * "did anything get written" would have called a real, successful edit a lie,
 * because edit_file's absence from that set is correct for its actual purpose.
 *
 * Level 2 is defined above as "creates or changes something" and level 3 as
 * destroying or escaping the workspace, so both count. Unknown tools land on 3
 * and count too, which is the right way to be wrong here: a guard that accuses
 * the model of claiming a change it never made must never fire on a change that
 * really happened, since that replaces a true reply with a false denial.
 */
export function changesSomething(toolName: string): boolean {
  return permissionLevelOf(toolName) >= 2;
}

/** Unknown tools are treated as destructive, so forgetting to classify is safe. */
export function permissionLevelOf(toolName: string): PermissionLevel {
  return toolPermissions[toolName] ?? 3;
}

export function requiresConfirmation(toolName: string): boolean {
  return permissionLevelOf(toolName) >= 3;
}

/**
 * What to tell the model when a tool is refused for want of confirmation.
 *
 * Addressed to the model, because that is who reads it, and written so the
 * only sensible next move is to ask the user rather than to try a different
 * tool that happens to have the same effect.
 */
export function describeConfirmationNeeded(toolName: string): string {
  const level = permissionLevelOf(toolName);
  const label = permissionLabels[level];
  return `"${toolName}" is ${/^[aeiou]/.test(label) ? "an" : "a"} ${label} action and needs the user's confirmation `
    + "before it can run. Nothing has been changed. Tell the user plainly what it would do and "
    + "ask them to confirm; do not attempt it another way.";
}
