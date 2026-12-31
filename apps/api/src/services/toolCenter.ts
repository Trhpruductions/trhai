import { execFile } from "node:child_process";
import { toolDefinitions } from "./agentTools.js";
import { armedUntil, commandsArmed } from "./commandRunner.js";
import { readEmailAccount } from "./emailAccount.js";
import { ffmpegProgram } from "./ffmpegPath.js";
import { resolveElectronBinary } from "./frameRenderer.js";
import { checkAvailability, readLocalModelConfig } from "./localModel.js";
import { linkedPhone, phoneLinkStatus } from "./messaging.js";
import { piperStatus } from "./piperSpeech.js";
import { pictureEngine } from "./pictureMaker.js";
import { permissionLabels, permissionLevelOf, requiresConfirmation, type PermissionLevel } from "./toolPermissions.js";
import { toolUsage, type ToolUsage } from "./toolUsage.js";
import { findVisionModel, visionModelName } from "./vision.js";
import { whisperStatus } from "./whisperTranscribe.js";

// Every tool AETHQORIN has, described for the person using it: what it does in
// plain words, how much it is allowed to do, whether it can run on this PC
// right now and why not, and how often it has run.
//
// The descriptions the model is given are instructions to the model ("Use
// this before answering..."), so they are not what a person should read; the
// catalogue below is. A test holds it to the registry, so a tool cannot be
// added without saying what it is for.
//
// Readiness is only ever a check that was made: the machine-access switch, an
// installed program, a linked phone. A tool with no prerequisite of its own is
// ready; whether the model itself is answering is reported once, for all of
// them, rather than repeated on every tool.

export type ToolArea =
  | "Memory" | "Documents" | "Files" | "Git" | "Databases" | "Apps" | "Web" | "Schedules" | "Tasks" | "Business" | "Growth" | "Time and maths" | "Media" | "Messages" | "This PC";

export type ToolReadiness = {
  state: "ready" | "off" | "needs-setup";
  /** Why, or what it depends on, in the user's words. */
  note: string | null;
};

export type ToolEntry = {
  name: string;
  title: string;
  summary: string;
  area: ToolArea;
  /** What the model is told about the tool, word for word. */
  instructions: string;
  level: PermissionLevel;
  levelLabel: string;
  /** Held for the user's yes before it runs. */
  asksFirst: boolean;
  readiness: ToolReadiness;
  usage: ToolUsage;
};

type CatalogueEntry = { title: string; summary: string; area: ToolArea };

export const toolCatalogue: Record<string, CatalogueEntry> = {
  search_memory: { area: "Memory", title: "Search memory", summary: "Looks through what you have asked AETHQORIN to remember." },
  list_memories: { area: "Memory", title: "List memories", summary: "Lists everything AETHQORIN remembers about you." },
  remember: { area: "Memory", title: "Remember", summary: "Saves something you said, so it is there in later conversations." },
  pin_memory: { area: "Memory", title: "Pin a memory", summary: "Marks a memory as important, so it is used first." },
  forget: { area: "Memory", title: "Forget", summary: "Deletes a memory you no longer want kept." },
  search_conversation: { area: "Memory", title: "Search the conversation", summary: "Finds something said earlier in a conversation that was never saved to memory." },
  search_documents: { area: "Documents", title: "Search documents", summary: "Searches the documents in your knowledge base." },
  list_documents: { area: "Documents", title: "List documents", summary: "Lists the title of every document in your knowledge base." },
  read_document: { area: "Documents", title: "Read a document", summary: "Reads a whole document from your knowledge base." },
  summarize_document: { area: "Documents", title: "Summarise a document", summary: "Summarises a document of any length, from your knowledge base or a PDF, Word, PowerPoint or text file on this PC." },
  write_document: { area: "Documents", title: "Write a document", summary: "Saves notes or a draft as a new document in your knowledge base." },
  make_document: { area: "Documents", title: "Make a Word or PDF file", summary: "Makes a Word document, PDF, web page, Markdown or text file from what you ask for, and saves it where you can open, print or send it." },
  make_spreadsheet: { area: "Documents", title: "Make an Excel file", summary: "Makes an Excel workbook or a CSV file from your data, with working formulas for the totals, and saves it where you can open it in Excel." },
  make_presentation: { area: "Documents", title: "Make a PowerPoint file", summary: "Makes a presentation from an outline - a PowerPoint file, a PDF of its slides, or both - with speaker notes if you ask for them, and saves it where you can open it in PowerPoint." },
  edit_image: { area: "Media", title: "Edit a picture", summary: "Resizes, crops to a shape, turns, flips, makes black and white, compresses or re-saves a picture you already have, as a new file; the original is never touched." },
  convert_media: { area: "Files", title: "Convert audio and video", summary: "Changes a song, a recording or a video into another format (MP3, WAV, M4A, FLAC, Ogg, Opus, MP4), pulls the sound out of a video, or cuts it down to a part. Saves a new file and leaves the original alone." },
  transcribe_file: { area: "Files", title: "Write out a recording", summary: "Turns the speech in an audio or video file into a text transcript or subtitles (TXT, SRT or VTT), on this PC, and saves it beside the recording." },
  make_picture: { area: "Files", title: "Make a picture", summary: "Makes a new picture from a description - a photo, a painting, an illustration, a wallpaper - on this PC's graphics card, and saves it as a PNG." },
  speak_to_file: { area: "Files", title: "Read text into an audio file", summary: "Reads text aloud into an audio file (MP3, WAV, M4A, FLAC, Ogg or Opus) in one of the voices on this PC, such as Jarvis or Alan, and saves it where you can play or send it." },
  update_document: { area: "Documents", title: "Update a document", summary: "Adds to or changes a document already in your knowledge base." },
  delete_document: { area: "Documents", title: "Delete a document", summary: "Deletes a document from your knowledge base." },
  list_files: { area: "Files", title: "List files", summary: "Lists what is in a folder." },
  git_status: { area: "Git", title: "Git status", summary: "Shows a repository's branch and which files are staged, changed or new." },
  git_log: { area: "Git", title: "Git history", summary: "Lists a repository's recent commits, or the ones that changed a file." },
  git_diff: { area: "Git", title: "Git changes", summary: "Shows exactly what changed: unstaged, staged, or in one commit." },
  git_commit: { area: "Git", title: "Commit", summary: "Commits the files you name, or every change, with a message. Never pushes." },
  git_push: { area: "Git", title: "Push", summary: "Sends your commits on the current branch to its remote, after you say yes to a question that names the remote and branch. Never forces, never handles a password, and checks the remote afterwards." },
  git_branch: { area: "Git", title: "Branches", summary: "Lists, creates and switches branches, never throwing uncommitted work away." },
  git_init: { area: "Git", title: "Start a repository", summary: "Puts a project folder under git, leaving out node_modules and .env." },
  list_databases: { area: "Databases", title: "Find databases", summary: "Finds the SQLite databases in a folder, with their sizes, and lists the database servers saved in Settings." },
  describe_database: { area: "Databases", title: "Describe a database", summary: "Shows a database's tables, their columns and how many rows each has." },
  query_database: { area: "Databases", title: "Query a database", summary: "Runs one read-only SQL query and shows the rows it returns." },
  change_database: { area: "Databases", title: "Change a database", summary: "Runs SQL that changes a database, in one transaction, after a yes. An SQLite file is copied whole first; a server is not." },
  search_files: { area: "Files", title: "Search files", summary: "Finds which files contain some text, with the lines that match." },
  read_file: { area: "Files", title: "Read a file", summary: "Opens a file to read it." },
  write_file: { area: "Files", title: "Write a file", summary: "Creates or replaces a file, making folders as needed." },
  edit_file: { area: "Files", title: "Edit a file", summary: "Changes part of a file and leaves the rest as it was." },
  move_file: { area: "Files", title: "Rename or move", summary: "Gives a file or folder a new name or place, without writing over anything." },
  plan_app: { area: "Apps", title: "Plan an app", summary: "Sketches what an app would hold - its records, fields and screens - without building it." },
  build_app: { area: "Apps", title: "Build an app", summary: "Builds a small working app from a description, starts it and runs its own tests." },
  change_app: { area: "Apps", title: "Change an app", summary: "Adds or removes a field or a feature in an app AETHQORIN built." },
  run_app: { area: "Apps", title: "Run an app", summary: "Starts an app AETHQORIN built and gives you its address." },
  run_tests: { area: "Apps", title: "Run a project's tests", summary: "Runs a project's own tests (npm test, node --test or pytest) after you approve the command, and says how many passed and which failed." },
  audit_dependencies: { area: "Apps", title: "Check a project's packages", summary: "Checks a project's npm packages for known security problems (npm audit), says how serious each is and whether it can be fixed, and changes nothing." },
  stop_app: { area: "Apps", title: "Stop an app", summary: "Stops an app that is running." },
  web_search: { area: "Web", title: "Search the web", summary: "Searches the web and brings back real result pages." },
  fetch_url: { area: "Web", title: "Read a web page", summary: "Reads the text of a web page." },
  list_schedules: { area: "Schedules", title: "List schedules", summary: "Lists what is scheduled, how often it runs and whether it is on." },
  add_schedule: { area: "Schedules", title: "Add a schedule", summary: "Sets up a question or a reminder to run every day, every so many minutes, or once at a date and time." },
  change_schedule: { area: "Schedules", title: "Change a schedule", summary: "Moves a schedule to a new time or days, or changes its words or name, keeping the one there is." },
  list_tasks: { area: "Tasks", title: "List tasks", summary: "Reads the to-do list on the Tasks screen: what is open and what is done." },
  add_task: { area: "Tasks", title: "Add a task", summary: "Adds a task, or several, to the to-do list, in your words." },
  complete_task: { area: "Tasks", title: "Tick a task off", summary: "Marks a task on the list done, or opens it again." },
  list_events: { area: "Tasks", title: "Read the calendar", summary: "Reads what you have on: everything coming up, or one day." },
  add_event: { area: "Tasks", title: "Add to the calendar", summary: "Puts an appointment, a meeting or a birthday on your calendar, on a day and at a time or all day." },
  remove_event: { area: "Tasks", title: "Remove from the calendar", summary: "Takes an event off your calendar for good. Asks first." },
  remove_task: { area: "Tasks", title: "Remove a task", summary: "Takes a task off the list for good. Asks first." },
  manage_contacts: { area: "Business", title: "Customers and contacts", summary: "Keeps your customer list: adds a person or company with their email and phone, finds them, updates them." },
  manage_invoices: { area: "Business", title: "Quotes and invoices", summary: "Makes numbered quotes and invoices added up to the cent, shows what is unpaid or overdue, marks them paid, turns a quote into an invoice." },
  manage_ledger: { area: "Business", title: "Income and expenses", summary: "Enters money in and out, and reports income, expenses and net by month or year, with a breakdown by category." },
  track_time: { area: "Business", title: "Track hours", summary: "Starts and stops a timer or logs hours after the fact, and totals the time by client, with what it is worth at your rate." },
  manage_goals: { area: "Growth", title: "Goals", summary: "Keeps your goals with their milestones and check-ins, and shows how far along each one is." },
  study_cards: { area: "Growth", title: "Flashcards", summary: "Makes flashcards and quizzes you on a spaced-repetition schedule, so what you miss comes back soon and what you know comes back later." },
  career_log: { area: "Growth", title: "Career log", summary: "Keeps your achievements and skill levels, and gathers them as the material for a resume, a review or an interview." },
  remove_growth_record: { area: "Growth", title: "Remove a goal, card or record", summary: "Deletes one goal, flashcard, deck, achievement or skill for good. Asks first." },
  package_project: { area: "Apps", title: "Package a project", summary: "Puts a project into one zip file ready to upload or send, checks it by opening it again, and leaves out dependencies, caches and anything that looks like a secret." },
  project_notes: { area: "Apps", title: "Project notes", summary: "Keeps a project's record in its own folder: what it is, what it is made with, what is still to do, what is known to be wrong, what is done and what was decided. It is given back to the assistant whenever you work on that project." },
  inspect_project: { area: "Apps", title: "Look through a project", summary: "Says what a project is: its kind, where it starts, what it depends on and the commands that build and test it. Reads only; runs nothing." },
  unreal_inspect: { area: "Apps", title: "Inspect Unreal Editor", summary: "Reads the open Unreal Editor without changing it: whether it is connected, what is selected, a summary of the world, the selected actor or asset, or a Blueprint." },
  game_project: { area: "Apps", title: "Make a game, step by step", summary: "Keeps a game project's plan in its own folder, writes the game design document, makes a first Godot project and checks it, and takes you through each step: why it matters and how to test it." },
  remove_business_record: { area: "Business", title: "Remove a business record", summary: "Deletes one contact, income or expense, or logged time for good. Asks first. Quotes and invoices are voided, never deleted." },
  calculate: { area: "Time and maths", title: "Calculate", summary: "Works out arithmetic exactly, rather than guessing." },
  current_datetime: { area: "Time and maths", title: "Date and time", summary: "Reads today's date and the time on this PC." },
  days_between: { area: "Time and maths", title: "Days between", summary: "Counts the days between two dates." },
  shift_date: { area: "Time and maths", title: "Move a date", summary: "Finds the date a number of days before or after another." },
  shift_time: { area: "Time and maths", title: "Move a time", summary: "Finds the clock time some hours and minutes before or after another." },
  look_at_image: { area: "Media", title: "Look at an image", summary: "Looks at a screenshot, photo or scan on this PC, and reads any text in it." },
  render_mockup: { area: "Media", title: "Show a mockup", summary: "Draws a screen mockup or a diagram you can see straight away." },
  make_video: { area: "Media", title: "Make a video", summary: "Makes a short narrated motion-graphics video, rendered on this PC." },
  make_music_video: { area: "Media", title: "Make a music video", summary: "Makes a music video from a song: a ring of bars that moves with it, its title, and the lyrics lit as they are sung. Drawn on this PC." },
  music_video_status: { area: "Media", title: "Check a music video", summary: "Says how the music video being made is getting on, and where the finished ones are." },
  send_text: { area: "Messages", title: "Send a text", summary: "Sends a text from your own phone, through Phone Link." },
  send_email: { area: "Messages", title: "Send an email", summary: "Sends an email from your own account, or opens it in your mail app." },
  system_status: { area: "This PC", title: "Read this PC", summary: "Reads live processor, memory, graphics card, disk and network figures." },
  run_command: { area: "This PC", title: "Run a command", summary: "Runs a command on this PC and brings back its real output." }
};

/** The checks readiness is decided from, made once per request. */
export type ToolProbe = {
  machineAccess: { armed: boolean; until: string | null };
  model: { available: boolean; name: string | null; reason: string | null };
  /** The vision model installed, if any. */
  visionModel: string | null;
  ffmpeg: boolean;
  piper: boolean;
  whisper: boolean;
  /** Picture making (stable-diffusion.cpp and Z-Image) is installed; optional for older callers. */
  pictures?: boolean;
  phoneLink: "linked" | "not-linked" | "missing";
  /** The phone linked in Phone Link, once the user has said which; optional for older callers. */
  phone?: "iphone" | "android" | null;
  /** The address an email account is set up with, if one is. */
  emailAccount: string | null;
  /** Whether AETHQORIN's own window, which prints PDFs, can be started; optional for older callers. */
  pdfPrinter?: boolean;
};

const fileTools = new Set(["list_files", "search_files", "read_file", "write_file", "edit_file", "move_file", "git_status", "git_log", "git_diff", "git_commit", "git_push", "git_branch", "git_init",
  "list_databases", "describe_database", "query_database", "change_database"]);

function readinessOf(name: string, probe: ToolProbe): ToolReadiness {
  const ready = (note: string | null = null): ToolReadiness => ({ state: "ready", note });
  if (name === "run_command") {
    return probe.machineAccess.armed
      ? ready("Machine access is on, which is the permission: commands run without asking while it lasts.")
      : { state: "off", note: "Machine access is off. Switch it on below to let AETHQORIN run commands." };
  }
  if (name === "git_push") return ready("Needs the internet and a remote you set up in the project. Uses the sign-in your own git already has; it never asks for a password.");
  if (name === "run_tests") {
    return ready(probe.machineAccess.armed
      ? "Machine access is on, which is the permission: a project's tests run without asking while it lasts."
      : "Asks first, showing the folder and the exact command. Projects in the workspace only.");
  }
  if (name === "audit_dependencies") {
    return ready("Sends the project's package names and versions to the npm registry to ask about them; projects in the workspace only.");
  }
  if (fileTools.has(name)) {
    return ready(probe.machineAccess.armed
      ? "Reaches anywhere on this PC while machine access is on."
      : "Works in the workspace. Machine access lets it reach the rest of this PC.");
  }
  if (name === "look_at_image") {
    return probe.visionModel
      ? ready(`Uses ${probe.visionModel}, on this PC.`)
      : { state: "needs-setup", note: `Needs a vision model in AETHQORIN's models folder, such as ${visionModelName()}.` };
  }
  if (name === "make_video") {
    if (!probe.ffmpeg) return { state: "needs-setup", note: "Needs ffmpeg installed - it encodes the video." };
    if (!probe.piper) return { state: "needs-setup", note: "Needs a Piper voice installed - it narrates the video." };
    return ready("Narrated with Piper and encoded with ffmpeg, on this PC.");
  }
  if (name === "make_music_video") {
    if (!probe.ffmpeg) return { state: "needs-setup", note: "Needs ffmpeg installed - it draws and encodes the video." };
    return ready("Drawn and encoded with ffmpeg on this PC's processor, with no account. Times the lyrics to the singing when Listening is installed.");
  }
  if (name === "transcribe_file") {
    if (!probe.whisper) return { state: "needs-setup", note: "Needs Listening installed - it does the hearing." };
    if (!probe.ffmpeg) return { state: "needs-setup", note: "Needs ffmpeg installed - it reads the recording." };
    return ready("Heard with whisper.cpp on this PC's processor, with no account, and nothing leaves the PC. The model installed with AETHQORIN hears English.");
  }
  if (name === "make_picture") {
    if (!probe.pictures) return { state: "needs-setup", note: "Needs Pictures installed (Settings, Engine and models) - the picture engine and its model." };
    return ready("Made on this PC's graphics card with Z-Image Turbo, with no account, in about half a minute; nothing leaves the PC.");
  }
  if (name === "speak_to_file") {
    if (!probe.piper) return { state: "needs-setup", note: "Needs a Piper voice installed - it does the speaking." };
    return ready(probe.ffmpeg
      ? "Spoken with a Piper voice on this PC, with no account, as MP3, WAV, M4A, FLAC, Ogg or Opus."
      : "Spoken with a Piper voice on this PC, with no account. WAV works as it is; the other formats need ffmpeg.");
  }
  if (name === "edit_image") {
    return probe.ffmpeg
      ? ready("Edited with ffmpeg on this PC, with no account. Reads what it made back and checks its size; the original is never touched.")
      : { state: "needs-setup", note: "Needs ffmpeg installed - it is what edits a picture." };
  }
  if (name === "convert_media") {
    return probe.ffmpeg
      ? ready("Converted with ffmpeg on this PC, with no account. Reads what it made back and checks its length and sound.")
      : { state: "needs-setup", note: "Needs ffmpeg installed - it changes one kind of file into another." };
  }
  if (name === "make_document") {
    // Word, web page, Markdown and text files are written directly; only a PDF needs the window that prints it.
    return probe.pdfPrinter === false
      ? ready("Makes Word, web page, Markdown and text files. PDFs need AETHQORIN's own window to print them, and it is not here.")
      : ready("Makes Word, PDF, web page, Markdown and text files on this PC, with no account.");
  }
  if (name === "make_spreadsheet") return ready("Makes Excel and CSV files on this PC, with no account; formulas are worked out and written beside their answers.");
  if (name === "make_presentation") {
    // The PowerPoint file is written directly; only the PDF of its slides needs the window that prints it.
    return probe.pdfPrinter === false
      ? ready("Makes PowerPoint files. A PDF of the slides needs AETHQORIN's own window to print it, and it is not here.")
      : ready("Makes PowerPoint files, and PDFs of their slides, on this PC, with no account.");
  }
  if (name === "send_text") {
    if (probe.phoneLink !== "linked") {
      return { state: "needs-setup", note: probe.phoneLink === "not-linked" ? "Link your phone in Phone Link to send texts." : "Needs Phone Link, from the Microsoft Store." };
    }
    return ready(probe.phone === "iphone"
      ? "Copies the text and opens Phone Link: with an iPhone you paste it into a new message and send it."
      : "Opens in Phone Link, to send from your phone.");
  }
  if (name === "send_email") {
    return ready(probe.emailAccount
      ? `Sends from ${probe.emailAccount}.`
      : "Opens your mail app. Add your account in Settings to send directly.");
  }
  if (name === "list_tasks" || name === "add_task" || name === "complete_task" || name === "remove_task") {
    return ready("Kept on this PC with your conversations, as the Tasks screen keeps them.");
  }
  if (name === "web_search" || name === "fetch_url") return ready("Needs the internet.");
  return ready();
}

/** Every registered tool, described; in the catalogue's order. */
export function describeTools(probe: ToolProbe): ToolEntry[] {
  const order = Object.keys(toolCatalogue);
  return toolDefinitions
    .map((definition): ToolEntry => {
      const name = definition.function.name;
      const entry = toolCatalogue[name] ?? { area: "This PC" as const, title: name.replace(/_/g, " "), summary: definition.function.description };
      const level = permissionLevelOf(name);
      return {
        name,
        title: entry.title,
        summary: entry.summary,
        area: entry.area,
        instructions: definition.function.description,
        level,
        levelLabel: permissionLabels[level],
        // Machine access is run_command's permission; it never asks per command.
        // run_tests asks too, unless machine access is on, which authorises it as it does commands.
        asksFirst: requiresConfirmation(name) && name !== "run_command" && !(name === "run_tests" && probe.machineAccess.armed),
        readiness: readinessOf(name, probe),
        usage: toolUsage(name)
      };
    })
    .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
}

let ffmpegCache: { present: boolean; checkedAt: number; program: string } | null = null;
const ffmpegCacheMs = 5 * 60_000;

/**
 * Whether ffmpeg runs, checked the way the video renderer starts it; cached for
 * five minutes. The cache is for one program: once AETHQORIN has installed its own
 * ffmpeg the program changes, and the answer is asked for again at once.
 */
function ffmpegPresent(): Promise<boolean> {
  const program = ffmpegProgram();
  if (ffmpegCache && ffmpegCache.program === program && Date.now() - ffmpegCache.checkedAt < ffmpegCacheMs) return Promise.resolve(ffmpegCache.present);
  return new Promise((resolve) => {
    execFile(program, ["-version"], { windowsHide: true, timeout: 5000 }, (error) => {
      ffmpegCache = { present: !error, checkedAt: Date.now(), program };
      resolve(!error);
    });
  });
}

/** The real checks, for the route. */
export async function probeTools(): Promise<ToolProbe> {
  const config = readLocalModelConfig();
  const [availability, vision, ffmpeg] = await Promise.all([
    checkAvailability(config),
    findVisionModel(config.baseUrl, visionModelName()),
    ffmpegPresent()
  ]);
  return {
    machineAccess: { armed: commandsArmed(), until: armedUntil() },
    model: {
      available: availability.available,
      name: availability.available ? availability.model : null,
      reason: availability.available ? null : availability.reason
    },
    visionModel: vision.model,
    ffmpeg,
    piper: piperStatus().available,
    whisper: whisperStatus().available,
    pictures: pictureEngine().available,
    phoneLink: phoneLinkStatus(),
    phone: linkedPhone(),
    emailAccount: readEmailAccount()?.address ?? null,
    pdfPrinter: resolveElectronBinary().ok
  };
}
