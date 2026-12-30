// What AETHQORIN says it is doing, in plain words: for the list on the Voice screen and for the one
// short line it speaks when it starts on something (the owner's request of 2026-12-10, "more of a
// Jarvis feeling ... showing what is going on").
//
// Everything here comes from the tool that is really running (the API's activity answer, polled by
// useAssistant). Nothing is invented: a step is added when a tool starts and marked done when the next
// one starts or the turn ends, and the spoken line only says it is starting - never that it is done,
// because the reply says that.

export type StepLine = { id: number; label: string; state: "running" | "done" };

const sentences: Record<string, string> = {
  web_search: "Searching the web",
  fetch_url: "Reading a web page",
  read_file: "Reading a file",
  search_files: "Searching your files",
  list_files: "Looking through your files",
  search_documents: "Searching your documents",
  list_documents: "Listing your documents",
  read_document: "Reading a document",
  delete_document: "Deleting a document",
  search_conversation: "Looking back through the conversation",
  days_between: "Counting the days",
  shift_date: "Working out the date",
  shift_time: "Working out the time",
  write_file: "Writing a file",
  edit_file: "Editing a file",
  move_file: "Renaming or moving a file",
  write_document: "Writing a document",
  update_document: "Updating a document",
  make_document: "Making a document",
  make_spreadsheet: "Making a spreadsheet",
  make_presentation: "Making a presentation",
  summarize_document: "Reading a document",
  look_at_image: "Looking at the picture",
  make_picture: "Making a picture",
  make_video: "Making a video",
  make_music_video: "Making the music video",
  music_video_status: "Checking the music video",
  convert_media: "Converting the file",
  edit_image: "Editing the picture",
  manage_goals: "Updating your goals",
  study_cards: "Working on your flashcards",
  career_log: "Updating your career log",
  remove_growth_record: "Removing a record",
  game_project: "Working on your game project",
  project_notes: "Updating the project notes",
  package_project: "Packaging the project",
  unreal_inspect: "Looking at Unreal Editor",
  inspect_project: "Looking through the project",
  speak_to_file: "Turning text into audio",
  transcribe_file: "Transcribing the recording",
  plan_app: "Planning the app",
  build_app: "Building the app",
  change_app: "Changing the app",
  run_app: "Starting the app",
  stop_app: "Stopping the app",
  render_mockup: "Drawing a mockup",
  run_command: "Running a command",
  run_tests: "Running the tests",
  audit_dependencies: "Checking the packages for known problems",
  git_status: "Checking the git status",
  git_log: "Reading the git history",
  git_diff: "Reading the changes",
  git_commit: "Committing the changes",
  git_push: "Pushing your commits",
  git_branch: "Working with branches",
  git_init: "Starting a git repository",
  list_databases: "Listing the databases",
  describe_database: "Reading the database layout",
  query_database: "Querying the database",
  change_database: "Changing the database",
  list_tasks: "Reading your tasks",
  add_task: "Adding a task",
  complete_task: "Ticking off a task",
  remove_task: "Removing a task",
  list_events: "Reading your calendar",
  add_event: "Adding a calendar event",
  remove_event: "Removing a calendar event",
  manage_contacts: "Updating your contacts",
  manage_invoices: "Working on your quotes and invoices",
  manage_ledger: "Updating your income and expenses",
  track_time: "Tracking your hours",
  remove_business_record: "Removing a business record",
  list_schedules: "Reading your schedules",
  add_schedule: "Setting up a schedule",
  change_schedule: "Changing a schedule",
  remember: "Saving that to memory",
  pin_memory: "Pinning a memory",
  forget: "Forgetting that",
  search_memory: "Searching your memory",
  list_memories: "Reading your memory",
  system_status: "Reading the PC's status",
  send_email: "Preparing the email",
  send_text: "Preparing the text",
  calculate: "Working it out",
  current_datetime: "Checking the time"
};

/** The tool's step in a sentence for the screen; a tool without one gets its own name, spaced out. */
export function stepSentence(tool: string): string {
  const known = sentences[tool];
  if (known) return known;
  const words = tool.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Working";
}

/** A new tool started: what was running is done, and the new step runs. The same tool twice running is one step. */
export function withTool(steps: StepLine[], tool: string, id: number): StepLine[] {
  const label = stepSentence(tool);
  const last = steps[steps.length - 1];
  if (last && last.state === "running" && last.label === label) return steps;
  return [...steps.map((step) => (step.state === "running" ? { ...step, state: "done" as const } : step)), { id, label, state: "running" }];
}

/** The turn ended: every step is done. Nothing is added; a turn with no tool has no steps. */
export function finished(steps: StepLine[]): StepLine[] {
  return steps.some((step) => step.state === "running")
    ? steps.map((step) => (step.state === "running" ? { ...step, state: "done" as const } : step))
    : steps;
}

// ---------------------------------------------------------------------------- the spoken line

/** Over before a line could be said: not worth announcing. */
const quickTools = new Set(["calculate", "current_datetime", "list_tasks", "list_events", "list_schedules", "list_memories", "search_memory", "system_status"]);

const webTools = new Set(["web_search", "fetch_url"]);
const makeTools = new Set([
  "write_file", "edit_file", "move_file", "write_document", "update_document", "make_document", "make_spreadsheet", "make_presentation",
  "make_picture", "make_video", "make_music_video", "build_app", "change_app", "plan_app", "speak_to_file", "convert_media"
]);
const lookTools = new Set(["read_file", "search_files", "summarize_document", "look_at_image", "transcribe_file", "git_status", "git_log", "git_diff"]);
const runTools = new Set(["run_command", "run_tests", "run_app", "audit_dependencies"]);

const variants = {
  web: ["On it. Checking the web.", "Let me look that up.", "One moment. Searching now."],
  make: ["On it. I'll get that made.", "Sure. Working on that now.", "Right away."],
  look: ["One moment. Taking a look.", "Let me check.", "Looking at that now."],
  run: ["Running that now.", "On it. Give me a moment.", "Starting that now."],
  other: ["On it.", "Right away.", "One moment."]
} as const;

/**
 * The one short line spoken when work starts on a request that was spoken, or null for a tool that
 * finishes too fast to announce. `turn` rotates the wording so it is not the same sentence every time.
 * It never says the work is done; that is the reply's to say.
 */
export function spokenStart(tool: string, turn: number): string | null {
  if (quickTools.has(tool)) return null;
  const group = webTools.has(tool) ? variants.web : makeTools.has(tool) ? variants.make : lookTools.has(tool) ? variants.look : runTools.has(tool) ? variants.run : variants.other;
  return group[Math.abs(turn) % group.length];
}
