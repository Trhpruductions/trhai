// What changed, version by version, in words for the people using the app.
//
// This is what the "What's new" popup shows the first time a version runs on
// someone's PC, and what the Updates section lists. Newest first. Add an
// entry when the desktop app's version is bumped (apps/desktop/package.json
// is the product version; the installer is named after it).

export type ReleaseNote = {
  /** The product version, as in apps/desktop/package.json: "0.1.4". */
  version: string;
  /** ISO date the version was made. */
  date: string;
  title: string;
  /** One change per line, each a plain sentence. */
  notes: string[];
  /**
   * Every copy has to move to this version: an installed copy older than it
   * downloads it by itself and restarts into it, instead of offering it.
   * A copy only does so if its own version knows how (0.1.8 and later), so a
   * note that is the first one such a copy has seen is offered as usual.
   */
  required?: boolean;
};

/**
 * The line a required release's page carries under its title. The installed
 * app reads the page back and looks for exactly this line: a fixed sentence,
 * rather than a hidden marker or a guess from the notes' own words, so that
 * what the page says and what the app does cannot drift apart.
 *
 * THESE WORDS NEVER CHANGE. A copy that has shipped goes on looking for the
 * line it shipped with: every version from 0.1.8 to 0.1.12 looks for this one,
 * letter for letter, and a page without it is to them an ordinary release -
 * offered, never installed by itself. It says "TRH AI" because that was the
 * product's name when 0.1.8 shipped, and it is not taken from PUBLIC_BRAND for
 * that reason. On 2026-12-02 the rename to AETHQORIN took this line with it;
 * 0.1.13's page would then have reached no copy as required. The check that an
 * installed 0.1.12 takes the new version with nothing asked of it
 * (scripts/verify/update-smoke.mjs, run A) caught that before it was published.
 *
 * The app shows this line to nobody: `releasePageToShow` leaves it out, and the
 * screens say "Required update" themselves, in the product's own name.
 */
export const requiredUpdateLine = "Required update: TRH AI downloads this one by itself and restarts to install it.";

/**
 * The same line as copies built during the rename look for: on 2026-12-02 the line was briefly made
 * from PUBLIC_BRAND, so a copy built from master that day reads "AETHQORIN" where every published
 * copy reads "TRH AI". No published release holds it, but such copies are installed - the owner's
 * own among them, versioned 0.1.12 - and to them a page without this line is an ordinary release:
 * offered, never taken by itself. Found on 2026-12-09, when that copy saw 0.1.15 as not required.
 * A required page carries both lines from 0.1.16 on. THESE WORDS NEVER CHANGE either.
 */
export const renameEraRequiredLine = "Required update: AETHQORIN downloads this one by itself and restarts to install it.";

/** Every wording of the line some installed copy looks for. */
const requiredLines = [requiredUpdateLine, renameEraRequiredLine];

/** Whether the text of a release page marks it as required: either wording of the line, on a line of its own. */
export function isRequiredReleaseText(text: string): boolean {
  return text.split(/\r?\n/).some((line) => requiredLines.includes(line.trim()));
}

/**
 * A release page's text as the app shows it: without the required-update line and the empty line
 * after it. That line is there for installed copies to find, in words that cannot change; a person
 * is told the update is required by the screen itself.
 */
export function releasePageToShow(text: string): string {
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (requiredLines.includes(lines[index].trim())) {
      if ((lines[index + 1] ?? "x").trim() === "") index += 1;
      continue;
    }
    kept.push(lines[index]);
  }
  return kept.join("\n");
}

export const releaseNotes: ReleaseNote[] = [
  {
    version: "0.1.30",
    date: "2027-01-02",
    title: "See the work it is doing, and let it make changes in Unreal Editor",
    required: true,
    notes: [
      "The Code screen lists the development tasks you asked for, with each step, the files it changed and the result.",
      "A long brief typed into chat is kept as a file instead of being refused, and \"summarize\" with the file's name reads it.",
      "Unreal Editor: it can add, move and remove things in your level, make an empty Blueprint and undo its own last change. This is off until you switch it on in the Unreal Editor panel, and each change waits for your yes.",
      "Those editor changes need the newer AETHQORIN Bridge plugin copied into your project. The installer does not include it.",
      "Unreal builds no longer start more compilers than your memory can hold, which could stop a whole build.",
      "Fewer code changes are thrown away, and it says so when what you asked for is already in the project.",
      "Saying just \"continue building\" names the next thing on your project's list.",
      "Refresh and Retry now show they were pressed, and Speak says why the microphone did not work.",
      "The small models on this PC manage small changes to code better than large ones. Ask for one piece at a time."
    ]
  },
  {
    version: "0.1.29",
    date: "2027-01-02",
    title: "It tries the buttons before it says an app works",
    required: true,
    notes: [
      "An app it writes now has its buttons pressed before you are told it is ready. A stopwatch whose time never moved used to be called built; now you are told what is wrong with it.",
      "Small tools and games, such as a stopwatch, a converter or a snake game, are written as one page with the app's own server behind it, so there is less to go wrong.",
      "A change you ask for in chat is tried the same way, and a button the change breaks is sent back to be fixed.",
      "A change to a website it built could end with nothing changed, because the model rewrote the app's own server. That server is now left alone.",
      "A second try that comes out worse no longer throws away a better first one, and files sent back unchanged are asked for once more.",
      "It tries the buttons, but it does not check that the numbers shown are right or how a game plays. Try what it makes."
    ]
  },
  {
    version: "0.1.28",
    date: "2027-01-02",
    title: "Ask for a website, and get a website",
    required: true,
    notes: [
      "Asking for a website now writes a web page with what you asked for on it. Before, a coffee shop with a menu and opening hours could come out as a data-entry form.",
      "If something you named is not on the page, it says which, so you can ask for it.",
      "A name you give is kept: a project called trial-coffee is named Trial Coffee.",
      "An app it writes is only called ready when its page really loads, and it says that it has not tried what the page does.",
      "The small models on this PC write simple pages and can get the working parts wrong. Try what they make, and ask for one change at a time."
    ]
  },
  {
    version: "0.1.27",
    date: "2027-01-01",
    title: "Older graphics cards work again, and changes to your projects are safer",
    required: true,
    notes: [
      "GTX 900 and 10 series graphics cards now get a model engine that runs on them. If every model failed to load, you will be shown set-up again after this update. Your models are kept.",
      "When a model cannot load, the app now says why where it can tell, instead of saying it may still be starting.",
      "Changes you ask for in chat to a small project are checked, and put back if they break the page.",
      "Unreal projects: it can change C++ code, including lines that are already there, and refuses many changes that would not compile.",
      "Undoing a change no longer loses files.",
      "Errors from builds and tests are read more reliably.",
      "Asked to continue building a project, it names the next thing on the project's own list.",
      "With machine control off, a server you did not ask to run waits for your yes.",
      "Fixed: numbered lists in replies, the command palette showing your last search, some hard-to-read screen text, and the Voice page while a reply's audio is being prepared.",
      "The small models on this PC can still get a request wrong. Asking for a smaller piece often helps."
    ]
  },
  {
    version: "0.1.26",
    date: "2026-12-31",
    title: "Ask for a change in chat, and it does the work",
    required: true,
    notes: [
      "Ask it to build or change something in a project and it saves a task with steps, checks the result and shows where a build failed. \"continue\" picks it up and \"undo the task\" puts everything back.",
      "Unreal projects: make a new C++ class by asking, read the game's log and crash reports, and change settings such as \"set the round time to 60\".",
      "When there is not enough memory to rebuild your game, it compiles just the changed code and says the game was not rebuilt. \"Open my game\" opens the last built version and says so.",
      "It closes a game it opened before Windows runs out of memory, so your other programs are not taken down.",
      "The small models on this PC can fix simple mistakes, not write large features. It says what its checks do not cover."
    ]
  },
  {
    version: "0.1.25",
    date: "2026-12-30",
    title: "Build, test and open your Unreal game from chat",
    required: true,
    notes: [
      "Say \"build\" and the folder name of an Unreal project in your workspace, and it compiles the project and runs its automation tests, then says what passed or failed.",
      "Say \"open my game\" and it builds the project if needed and opens the game in its own window.",
      "It asks before building, unless machine access is on, and does not start Unreal when less than 6 GB of memory is free.",
      "It needs Unreal Engine installed on your PC. It does not write new game features by doing this."
    ]
  },
  {
    version: "0.1.24",
    date: "2026-12-29",
    title: "Making and finding things, and honest answers about what changed",
    required: true,
    notes: [
      "Ask for a script, a bot, a browser extension or a game mod and it now writes the files into your workspace. It does not run or test those.",
      "Ask where a file or folder is and it searches by name.",
      "Say \"start working on my game\" and it lists what is in the project and asks for one change, instead of promising work.",
      "After a change to your project's code it shows the lines it actually added, and says when a test you asked for was not written.",
      "It no longer puts new code where it can never run, or says it built something when nothing was made.",
      "A very long message it cannot act on in one go is saved in your workspace.",
      "A page-only game is now reported as running, and underscores in names are shown as typed.",
      "Still limited: a larger change, such as adding a pause to a game, may be more than the model on your PC can write. It now says so."
    ]
  },
  {
    version: "0.1.23",
    date: "2026-12-29",
    title: "A request to build something is no longer answered with a list of abilities, or with work it never did",
    required: true,
    notes: [
      "Fixed: a long description of what to build could be answered with the list of what the app can do, because it mentioned tools or capabilities.",
      "When nothing was opened or changed, a reply that says it is building your game, or that it has reviewed your project, is now replaced with a plain statement that nothing was started. A small model cannot build a whole game from one message: give it one step at a time.",
      "A request about a game in an engine such as Unreal or Godot, or about your own game, is no longer handed to the web app builder.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.22",
    date: "2026-12-29",
    title: "Ask what was said in an earlier chat, and old chats are kept instead of deleted",
    required: true,
    notes: [
      "Ask what you said in an earlier chat and your saved chats are searched and quoted with the date. Before, only saved memories were read.",
      "Fixed: asking for something and to be told how it went, such as running the tests and saying how many passed, was split into two jobs and the second was answered with something unrelated.",
      "Very old chats are no longer deleted to make room. They are moved to an archive on this PC, and are searched, exported and erased along with the rest.",
      "Home now lists calendar events with your scheduled items, shows recently finished tasks, and has a Retry button on a health check that fails.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.21",
    date: "2026-12-29",
    title: "No more long wait after a break, and changes you ask for are not reported done when they are not",
    required: true,
    notes: [
      "Fixed: after a few minutes without a message, the next one could sit on Understanding for up to three minutes. The model had gone to sleep to free your graphics card, and the app did not recognise that.",
      "Asking for a change and for the tests in one message no longer runs the tests and drops the rest.",
      "When you name a project in your workspace and ask for a change to it, the model is given that project's code along with your words, and an edit that misses is shown the real lines to try again. A small model can still fail to make a change.",
      "A reply that lists changes which were never made is now caught.",
      "Ask whether it changed any files and the answer comes from its record of what was written, not from your saved notes.",
      "Adding something to your to-do list no longer tells the model to build an app.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.20",
    date: "2026-12-28",
    title: "A new look, one simple chat box, and previews that work again",
    required: true,
    notes: [
      "Pictures, videos and sound previews show again. The Music video player, the Files page and pictures made in chat could come up blank, because the browser engine inside the app was blocking them.",
      "One simple chat box: plus, your words, the microphone and Send. Other conversations are behind History, and the search at the top is now a small icon.",
      "A new look. The startup screen shows eight real checks and, if one fails, lets you try again or carry on without it. Home has glass panels, rings that follow what the assistant is doing, warnings in words as well as colour, what is coming up, and which parts are ready. Sidebar groups fold away and move with the arrow keys.",
      "Settings has a Permissions page: the machine-access switch, the actions that ask first, and what each level means. The switch and the rules are the same as before.",
      "Safer approvals. \"Yes, but change the recipient\" no longer counts as a yes, and after a yes the action that runs is exactly the one you were shown.",
      "Ask about a project: AETHQORIN can say what it is, where it starts, what it depends on, and which build and test commands its files declare. Apps it built have Project details on the Code page.",
      "Unreal Editor, read only: with the AethqorinBridge plugin loaded, it can look at the open project and list what is in a level. The plugin is not part of this installer.",
      "It uses less of your processor while sitting idle.",
      "Fixed: the app could stop answering for over half a minute while a model loaded; asking to turn text into an audio file now offers the voice tool; \"for the project, note that\" goes to that project's record; a save folder the model added by itself no longer gets the whole job refused; \"make an invoice\" and \"start a game\" are no longer cut into two steps; long step answers are no longer cut off; lists show bullets and numbers; buttons that failed now say why; and pages say when the local service is not answering instead of loading forever.",
      "It calls itself AETHQORIN when you ask who it is, and Voice says when it is working on your answer or reading it aloud.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.19",
    date: "2026-12-28",
    title: "Voice you can interrupt, guided game making, project notes, zip and push",
    required: true,
    notes: [
      "Talk to it properly. Say stop, pause or resume and it listens; talk over a reply and it stops (turn on \"Let me interrupt\" in Settings); hold Alt+M or the Voice button to talk; pick the microphone and speakers you want; and hands-free no longer goes deaf after a minute.",
      "Make a game, step by step. Say \"help me make a game in Godot\" and AETHQORIN keeps the plan in the game's own folder, writes the game design document from your answers, makes a first Godot 4 project and checks it, and walks you through each step: why it matters and how to test it. Running the game and playtesting are yours, and a step is done only when you say you saw it work.",
      "Project notes. Every project can keep a record of what it is, what it is made with, what is still to do, what is known to be wrong, what is done and what was decided. It comes back whenever you work on that project, so it is not explained twice. The new Projects screen shows them, and a game in progress.",
      "Zip a project to upload or send: \"zip up my shop app\". It leaves out node_modules, caches and anything that looks like a secret (.env files, private keys), opens the zip again to check every file, and says what it left out. It uploads nothing.",
      "Push your commits: \"push my changes to GitHub\". It first asks, naming the remote, its address and the branch and how many commits would go, and sends nothing until you say yes. It never forces, never deletes a branch and never asks for or stores a password: it uses the sign-in your own git already has, and says so plainly when there is none. Afterwards it asks the remote what it holds, so \"pushed\" means it is there.",
      "The Privacy Policy and \"How AETHQORIN uses AI\" now say that a push is one of the few things that leaves your PC, and only when you say yes. They are version 2026-12-11, so you will be asked to read them again.",
      "The Projects screen's progress bar and step panel were drawn in white and vanished in the light theme; they follow the theme now.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.18",
    date: "2026-12-10",
    title: "Business, growth and picture tools, two new screens, and a room that answers",
    required: true,
    notes: [
      "Run your business from the chat. Say \"add Dana to my contacts\", \"invoice Dana $450 for the logo, due in 14 days\", \"I spent $60 on supplies\" or \"start a timer for the Harbor job\". AETHQORIN keeps your contacts, invoices and quotes, income and expenses, and hours, in whole cents. An invoice can be marked paid, a quote turned into an invoice, and deleting a record asks first.",
      "Edit a picture by asking: \"make photos/cat.png 800 wide\", \"cut it to a square\", \"turn it left\", \"make it black and white\", \"save it as a smaller JPEG\". It always makes a new file beside the original, never overwrites it, and reads the result back to check it. It needs ffmpeg, which Settings, Engine and models installs.",
      "Keep track of your growth. Set goals with milestones, make flashcard decks that bring each card back on a schedule (the ones you miss come back today, the ones you know come back later), and log achievements and skills for reviews and resumes. If a word could mean two milestones, it asks which.",
      "Two new screens in the Work group: Business (this month's income, expenses and profit, what you are owed and what is overdue, hours and a running timer, a six-month chart, best clients, every invoice and quote, your contacts) and Growth (goals as progress rings with milestones you tick, a flip-card study mode with Space and keys 1 to 4, decks, skills and your career log). They show the same records the chat keeps, and the privacy screen counts, copies and erases them with the rest.",
      "A room that answers. The assistant's core is a lit-glass orb, and the scene behind it reacts when it listens and when it speaks. Voices play at the pace they were trained at, so speech no longer drags.",
      "Weather, prices, scores and \"near me\": ask for a live fact by name and the web tools are offered for it.",
      "A license key can ask for release candidates before everyone else; ordinary copies still see full releases only.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.17",
    date: "2026-12-10",
    title: "Security fixes, a packages check, and plans that check their work",
    required: true,
    notes: [
      "Security updates. A check of the app's own packages found 25 known vulnerabilities, two of them critical (a remote-code flaw in the Next.js web server and a command-injection flaw on Windows). Next.js, Electron and 36 other packages are updated; 12 remain, none critical, all inside the tool that builds the installer, which is not part of what you run.",
      "Ask whether a project's packages are safe (\"any vulnerabilities in shop-app?\", \"npm audit my app\") and AETHQORIN runs npm's own check in that project and lists the worst problems, how serious each is and whether npm audit fix mends it. It changes nothing. Only the package names and versions go to the npm registry.",
      "Ask what it remembers about one of your categories (\"what do you remember about Free City RP?\") and it reads exactly what the Memory screen shows under that category, including notes that never say its name.",
      "A request done in steps (\"add buy milk to my tasks, then...\") now checks that each task, calendar event or schedule a step says it added is really in your list before it counts the step as done. One that is missing stops the plan and says which.",
      "Owner and administrator keys can now come from a second signing key, so they can be issued from more than one PC. A key signed by it is accepted from this version on; older copies refuse it and need this update first.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.16",
    date: "2026-12-09",
    title: "It remembers your projects, and updates arrive sooner",
    required: true,
    notes: [
      "Ask about one of your projects and AETHQORIN already knows what you have told it about that project. A request that names one of your own memory categories (\"add a shop to Free City RP\"), or that is about the project the conversation is working in, reaches the model with up to five of your memories about that project, pinned ones first. Under the reply it says so: \"Recalled 3 memories about Free City RP\". Before, it knew only what it thought to search for.",
      "Updates reach an open copy within a quarter of an hour. While open, AETHQORIN looked for a new version every six hours; it now looks every 15 minutes, and again as soon as the PC wakes from sleep. A required update found that way is no longer held back for hours by an old reading of the release page. A copy built during the rename to AETHQORIN, which only offered required updates, now takes them by itself too.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.15",
    date: "2026-12-08",
    title: "Databases, and tables you can read",
    required: true,
    notes: [
      "Ask about a database and AETHQORIN looks into it. SQLite files in your workspace need nothing set up: say \"list databases\", \"what's in shop.db?\", or ask about a table's rows. A MySQL or MariaDB server is added once in Settings > Databases; its password is kept encrypted on this PC and is never shown again. Looking is read-only, and at most 200 rows come back.",
      "A change to a database is shown to you first, as the exact SQL, and runs only when you say yes. It runs in one go: if any part fails, nothing changes. An SQLite file is copied whole before the change, and the copy is listed with your other file backups. On a server no copy is kept, and the question says so.",
      "Tables now show as tables in chat. A query's rows, and any table the assistant writes, used to come out as one long line of | characters. Read aloud, a table is announced (\"a table of 4 rows\") instead of being read cell by cell.",
      "In Settings, a section picked from low in the list now comes into view. Before, it could open out of sight, so the click seemed to do nothing. The port box in Settings > Databases and in Texts and email no longer runs past the edge of its panel, and the chat list keeps the underscores in names like customer_id.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.14",
    date: "2026-12-08",
    title: "Writing as long as you ask for, and nothing forgotten",
    required: true,
    notes: [
      "Ask for a piece of writing with a length in words (\"a 3000-word essay\", \"two thousand words\") and it comes out that long. A long piece is written in parts, one after another, and you watch it grow; the parts become one piece, without repeats or notes about the parts. Before, a model on a home PC wrote about 900 words and stopped, whatever was asked; on the graphics card it was tested on, the same essay now comes out at about 3,000.",
      "Nothing is forgotten. What AETHQORIN did, what you asked it to remember, the work it finished and every run of each schedule used to be kept only up to a limit, and the oldest were deleted. Now the oldest are archived on your PC, encrypted, instead: Show older in Activity and in Tasks, and Show every run in a schedule's log, read them back, and the Memory screen and its search still find archived memories. Pin, rename or file one and it is back in use. Forgetting something, clearing a history or erasing your data removes the archived copies too, and a copy of your data includes them.",
      "The app no longer pauses while it checks which version it is or how much room each drive has. Each check used to hold everything else, for up to a minute on a busy PC.",
      "Before every release, and every week, each file a new copy downloads (the engine, the models and the optional parts) is checked to be still there, so set-up keeps working for everyone who installs AETHQORIN.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or a later version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.13",
    date: "2026-12-07",
    title: "The right model for each request, pictures made on your PC, git and tests from chat, and a light theme",
    required: true,
    notes: [
      "Each request goes to the installed model that suits it: a quick question to the fast one, an explanation or a piece of writing to the one that writes best, code and tools to the coder, a picture to the one that sees. A model you pick yourself is always the one that answers. A busy graphics card no longer stalls the app or the PC: a smaller model takes over, and a reply given up on is stopped in the engine too. The System screen shows how each model has done, and how often it is loaded and how long a load takes.",
      "A request with several things in order is done one step at a time, each checked, with a report of what was done; a step that says it wrote a file counts as done only when the file is really there; one question that lists things (\"the difference between A, B and C\") stays one question.",
      "Make pictures from a description, on this PC (an optional part for NVIDIA graphics cards); automations can make them too.",
      "From chat: see what changed in a project, its last commits and its diff, commit, or make a branch; run a project's tests and hear how many passed and which failed; change a schedule instead of adding a second one.",
      "Before a file outside your workspace is changed, a copy is kept for 30 days, so it can be put back.",
      "AETHQORIN remembers much more and finds old things again, asks before a new memory replaces one it contradicts, and a forgotten memory is gone from disk too. The Memory screen sorts memories into categories: three that come with the app, and any you add.",
      "Settings, Activity lists what AETHQORIN did for you and when: every tool it ran, every action held for your yes, and what you said. In Tasks, a scheduled question that could not be answered shows as Failed, with the reason, where it used to show as Ran.",
      "Your PC's readings (processor, memory, graphics card, drives) come straight from the PC, one to a line; \"list my files\" and \"read notes.txt\" are answered without a model; a spreadsheet is never made from stand-ins like \"...\" or \"[your data here]\". The models and the workspace go on a solid-state drive with plenty of room, or else the drive with the most room; Settings can move the models there and says when they are on a hard disk; the System screen warns when a drive is nearly full. The PC stays usable while the app works: videos, pictures, transcribing, tests and builds run below normal priority (the models, pictures and videos on the graphics card too, and a model leaves room on the card for other programs to grow), so the browser, Discord, a game or a stream comes first, and downloads leave part of the internet connection for the other devices in the house. Behind another window, the app's own screen goes still and its readings slow down.",
      "A light theme, or Match Windows. Voice playback can be muted from any screen. On a quick start the window no longer loads the app a second time a moment after it opens. On a first start, set-up and What's new no longer open on top of each other, where the one in front could not be clicked.",
      "On a copy other people sign in to: invitations, a one-time reset code from an administrator for someone locked out, and Keep me signed in lasting while the app is used.",
      "A required update like this one can be put off 30 minutes, up to four times. A copy on 0.1.10 or 0.1.11 still needs 0.1.12 or this version installed once by hand from this page; the portable build never updates itself, so download the new one."
    ]
  },
  {
    version: "0.1.12",
    date: "2026-11-23",
    title: "The installed app reaches its own service again, and takes a required update by itself",
    required: true,
    notes: [
      "Since 0.1.10 the installed app could sit on \"Checking local service\" for good. Its window and its local service used two spellings of this PC, 127.0.0.1 and localhost; a browser treats those as two different websites, and the security rule added in 0.1.10 refused the window's requests as coming from another site. The service now accepts its own window whichever spelling it uses, and the window uses the service's spelling to begin with.",
      "Because of that, a copy on 0.1.10 or 0.1.11 cannot see this update by itself: install it once by hand from this page (TRH-AI-Setup-0.1.12.exe keeps your data and settings). From now on the app downloads and installs a required update itself, even when its window cannot ask for it.",
      "This version carries everything in 0.1.11, which most copies never got to run: what you ask for gets done or you are told it did not, reminders and appointments land on the day you said, your calendar and to-do list are read when you ask, one model both talks and reads pictures, and AETHQORIN keeps its own name."
    ]
  },
  {
    version: "0.1.11",
    date: "2026-11-16",
    title: "What you ask for gets done, reminders land on the right day, and one model does it all",
    required: true,
    notes: [
      "When you ask AETHQORIN to add a task, set a reminder, put something on your calendar, make a document, spreadsheet or presentation, read text into an audio file, write out a recording or convert a file, it now does that thing. Before, it could answer \"Task added\" having added nothing. If the model will not act, AETHQORIN now says plainly that it did not get done, instead of claiming it did.",
      "A reminder or an appointment lands on the day you said: \"remind me tomorrow at 3 pm\" is once, tomorrow, and \"next Friday\" is next Friday. Before, both could be saved as every weekday, or on the wrong day.",
      "Asked what is on your calendar or your to-do list, AETHQORIN reads the list, rather than repeating what you said earlier in the conversation.",
      "New copies install one model that both talks and reads pictures, Qwen3 VL 4B, about 3 GB instead of 7.6 GB for the pair. Tested on a graphics card with 8 GB, it did more of what was asked than the two models did, and faster. A copy that already has both models keeps them. The larger 8B picture model is now offered only to a card with 12 GB, where it runs well.",
      "AETHQORIN keeps its own name in its replies, whatever the model behind it was trained to call itself.",
      "A plain file name you give, like notes.txt, is read from your workspace; the assistant no longer invents a folder for it."
    ]
  },
  {
    version: "0.1.10",
    date: "2026-11-05",
    title: "Free for everyone, with a calendar, reminders at a time, recordings written out and answers without a caveat",
    notes: [
      "Now free for everyone: no trial, no key, nothing locked. A PC that had been locked opens with this update, and Settings has a Plan section that says so.",
      "Replies no longer end with a note that they are not medical, legal or financial advice, whichever personality or agent you choose, and the Lawyer, Doctor and Financial advisor agents are no longer told to hold back. The Terms of Service still say that answers are not professional advice.",
      "A calendar: ask what you have on, or say \"put the dentist on my calendar on Friday at 3\". It is on the Tasks screen too.",
      "Ask AETHQORIN to write out a recording: \"transcribe meeting.mp3\" makes a text file, and it makes subtitles for a video too. It hears it on your PC and nothing is sent anywhere. The model installed with AETHQORIN hears English, and this needs Listening and Video installed (Settings, Engine and models).",
      "On a PC with a graphics card, no AI model is loaded when AETHQORIN opens: one loads when you go to ask something, and is let go when it has sat idle.",
      "Ask to be reminded once, at a date and time (\"remind me at 3 pm to call the bank\"), and your words show when the time comes. The Tasks screen's schedule form has a Once option too. One due while AETHQORIN is closed fires when it is next opened, if that is within two hours; later than that it is marked missed.",
      "Ask AETHQORIN to add to your to-do list, read it back, tick something off or take it off: \"add buy milk to my list\", \"what's left to do?\", \"tick off the dentist\". It is the list on the Tasks screen, and taking a task off asks first.",
      "Ask for text to be read into an audio file (a voiceover, a narration, an audio version of something written) in one of your installed voices, as MP3, WAV, M4A, FLAC, Ogg or Opus. It needs Voice installed, and Video for anything but WAV (Settings, Engine and models).",
      "Ask AETHQORIN to convert a song, a recording or a video to another format, pull the sound out of a video, or cut it down to a part. It saves a new file and leaves the original alone.",
      "A song attached to a chat, or dropped on it, opens the Music video screen with the song loaded.",
      "Settings has a Legal section and a Privacy and consent section, where you can see what you agreed to, save a copy of your data, or erase it. Creating an account asks for your agreement first, the app asks once before keeping optional settings in the browser, and an existing account is asked to agree to the current Terms and Privacy Policy.",
      "AETHQORIN's own logs keep less: no search words, file names or session ids, a command logged as its program and length, and logs deleted after 30 days.",
      "Security: the local service refuses requests sent by other websites, and a copy shared between several people asks for sign-in before more of what it does.",
      "Keyboard and screen readers: dialogs keep the keyboard inside them, menus and groups of options take the arrow keys, each screen names itself in the window title, faint text is easier to see, Windows contrast themes are followed, and Settings lists every shortcut.",
      "On a copy that keeps accounts for several people, the owner and administrators get a People and access section in Settings: find an account, suspend or reactivate it, sign it out everywhere, and read a record of what was done.",
      "Fixed: a Settings section you may not open showed an empty panel, the storage question covered buttons at the bottom of a screen, and with no AI model running a question was told that nothing saved answers it, instead of that no model was running."
    ]
  },
  {
    version: "0.1.9",
    date: "2026-10-26",
    title: "Open a site or some music by asking, and a straight answer when no model can reply",
    notes: [
      "Ask AETHQORIN to open a website, or to play something on Spotify, YouTube, SoundCloud, Apple Music or another music site, and it opens the page, or that site's search for what you asked for, in your browser. It cannot press play for you, because it has no way into your accounts: you choose the track and press Play.",
      "When AETHQORIN cannot answer because no AI model is running, or none could take the request, it now says so and why, with a Try again button, instead of showing four generic planning steps as if they were an answer.",
      "A required update restarts AETHQORIN by itself once. If the installer did not take and the old version comes back, it no longer restarts again every two minutes: it says the install did not finish, and lets you try again or install it by hand."
    ]
  },
  {
    version: "0.1.8",
    date: "2026-10-26",
    title: "Five voices, models that answer what you ask, and an update that finishes its own install",
    notes: [
      "Five voices to choose from, all installed for you: Alan, Amy, Cori, Ryan and the Jarvis voice. Settings, Engine and models, lists each one's licence beside it, because they are not all the same: only Cori is free to use in anything.",
      "New models that answer what they are asked: Qwen2.5 Coder 7B or Qwen3 4B Instruct to talk with, and Qwen3 VL 8B or 4B to read pictures, screenshots and documents, whichever your PC can run. They are the original models with their refusals taken out, and they still use AETHQORIN's tools. The earlier models stay in Settings, Engine and models, for anyone who wants them.",
      "AETHQORIN's own checks before it changes anything on your PC, the machine-access switch and the confirmations, are not part of a model and are unchanged.",
      "An update now installs what it brings. A little after AETHQORIN opens following this update, it downloads the new models, voices and tools by itself, shows at the top of every screen how far it has got, and carries on after an interruption. Every file is checked against what its makers published, and the AI engine is restarted only when you are not waiting on a reply. It downloads about 11 GB on a PC that runs the larger models and about 6 GB on a smaller one, and says so if the drive does not have room.",
      "A new PC is offered both models and all of the tools, ticked, at the first run.",
      "From this version on, a release can be marked required: AETHQORIN then downloads it by itself and restarts into it, instead of only offering it."
    ]
  },
  {
    version: "0.1.7",
    date: "2026-10-25",
    title: "Make a music video from a song",
    notes: [
      "A new Music video screen turns a song into a finished music video. Drop in an MP3 (or a WAV, M4A or FLAC), paste the lyrics if you have them, and it draws a video the length of the song: a ring of bars that moves with the music, a glow on the beat, the title in the middle (or the song's own cover art), and the lyrics lit word by word as they are sung. Try the first 20 seconds, then make the whole thing in 1080p, or in the quicker 720p.",
      "It is drawn on your PC's processor, with no graphics card, no account and nothing sent anywhere, and the PC stays usable while it works. Finished videos are kept, with the song and the lyrics, in the music-videos folder of AETHQORIN's workspace, and any of them can be changed and made again.",
      "The lyrics are timed to the singing by listening to the song, which needs Listening installed (Settings, Engine and models). Without it, pasted lyrics are spread evenly over the song and the video says so. Singing over a band is hard to hear, so pasting the real lyrics works best.",
      "You can also ask AETHQORIN in a chat to make a music video from a song, and ask how it is getting on. It says when one has started, not that it is made, and the app tells you when it is done."
    ]
  },
  {
    version: "0.1.6",
    date: "2026-10-24",
    title: "Voice, listening and video install themselves",
    notes: [
      "AETHQORIN now installs its own voice, listening and video tools. The first-run screen offers them with the engine and a model, a copy that is already set up is offered them once when it opens after this update, and Settings, Engine and models, installs them at any time. Each file is checked against what its makers published before it is used.",
      "Narrated videos stay in step: each sentence now starts with its own scene, and a video no longer ends early when a scene lasts longer than its sentence.",
      "The first reply in a conversation comes sooner. AETHQORIN has its model read its standing instructions ahead of time, so the model is loaded a little earlier than before: when AETHQORIN starts, and when you click into the chat box. It helps most on a PC without a graphics card.",
      "The microphone says so when nothing is installed to turn speech into text, instead of recording and dropping what you said.",
      "Telling AETHQORIN to forget something now also removes it from the conversation the AI reads, so it is no longer repeated back to you from earlier messages.",
      "Asking for code in a reply (a function, a one-liner, a script) gets you the code; AETHQORIN no longer tries to run it as a command.",
      "Screens now say plainly what leaves your PC (web lookups, update checks, and downloads of models and tools), and Files offers to summarise only PDF, Word (.docx) and PowerPoint (.pptx) files.",
      "Behind the scenes, AETHQORIN's local service moved to Express 5."
    ]
  },
  {
    version: "0.1.5",
    date: "2026-10-16",
    title: "Trial, license keys, self-updating and a safer app",
    notes: [
      "Sums, today's date and the time are answered at once, without waiting for the AI model.",
      "Security: AETHQORIN now runs on Electron 44 with its window sandboxed. Its local services answer only this PC, and its AI engine only AETHQORIN.",
      "A trial record changed by hand ends the trial, and reinstalling no longer starts a new one.",
      "AETHQORIN now starts a 14-day free trial on a new PC. After that it asks for a license key; everything it holds stays readable, and a key unlocks it again.",
      "Settings has a Plan and billing section: where to buy, your plan, your key.",
      "A What's new notice like this one appears the first time a new version runs, and AETHQORIN tells you when a newer version is out. The installed app downloads it, installs it when you say so and opens again by itself.",
      "The Windows installer: AETHQORIN installs like any program, with no Node, npm or source tree needed.",
      "On a new PC, AETHQORIN offers to download its engine and a model suited to the PC, checks each against what its makers published, and carries on if the download is interrupted. Settings, Engine and models, adds and removes models later."
    ]
  },
  {
    version: "0.1.4",
    date: "2026-10-12",
    title: "Faster replies on small PCs and a full operations view",
    notes: [
      "Replies reuse what the model has already read, so a follow-up in the same conversation starts answering sooner.",
      "The System view shows everything AETHQORIN needs to run and whether each part is ready.",
      "The agents' world moved out into its own app, TRH World."
    ]
  }
];

/**
 * Compare two dotted versions: negative when a < b, 0 when equal, positive when a > b.
 *
 * A pre-release part after a hyphen ("0.1.18-rc.1") sorts BELOW the same version without one, as
 * in semantic versioning, so a release candidate never outranks its own final release. Among
 * pre-releases, numbers compare as numbers and words as words ("rc.2" is above "rc.1", "rc" above "beta").
 */
export function compareVersions(a: string, b: string): number {
  const split = (value: string) => {
    const text = value.trim().replace(/^v/i, "");
    const dash = text.indexOf("-");
    const core = (dash < 0 ? text : text.slice(0, dash)).split(".").map((part) => Number.parseInt(part, 10)).map((n) => (Number.isFinite(n) ? n : 0));
    const pre = dash < 0 ? [] : text.slice(dash + 1).split(".").filter((part) => part !== "");
    return { core, pre };
  };
  const left = split(a);
  const right = split(b);
  const length = Math.max(left.core.length, right.core.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left.core[index] ?? 0) - (right.core[index] ?? 0);
    if (difference !== 0) return difference;
  }
  // Same numbers: the one with no pre-release part is the later.
  if (left.pre.length === 0 || right.pre.length === 0) return right.pre.length - left.pre.length;
  const count = Math.max(left.pre.length, right.pre.length);
  for (let index = 0; index < count; index += 1) {
    const x = left.pre[index];
    const y = right.pre[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const difference = Number(x) - Number(y);
      if (difference !== 0) return difference;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/** The notes for `version` and every version before it, newest first, at most `limit` of them. */
export function notesUpTo(version: string, limit = 5, notes: ReleaseNote[] = releaseNotes): ReleaseNote[] {
  return notes
    .filter((note) => compareVersions(note.version, version) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
    .slice(0, limit);
}

/**
 * The text of the GitHub release page for `version`, made from its note.
 *
 * An installed copy shows this text as it stands when it offers the update
 * (apps/api/src/services/updates.ts keeps the first 4,000 characters), so it
 * is plain sentences for the people using the app: no list of pull requests,
 * and no markdown that would show as symbols. Null when the version has no
 * note, which the Release workflow refuses to publish without.
 */
export function releasePageText(version: string, options: { candidate?: boolean } = {}, notes: ReleaseNote[] = releaseNotes): string | null {
  const note = notes.find((entry) => entry.version === version);
  if (!note) return null;
  return [
    note.title,
    "",
    // Not on a release candidate's page: it is a pre-release, which no installed copy is offered or downloads.
    ...(note.required && !options.candidate ? [requiredUpdateLine, renameEraRequiredLine, ""] : []),
    ...note.notes.map((line) => `- ${line}`),
    "",
    ...(options.candidate ? ["This is a release candidate, published for testing. Installed copies of AETHQORIN are not offered it.", ""] : []),
    `Windows only. TRH-AI-Setup-${version}.exe installs it; TRH-AI-Portable-${version}.exe runs without installing. SHA256SUMS.txt lists each file's SHA-256 checksum.`,
    // Until the installer is signed (docs/23-install-story.md).
    "The installer is not code-signed yet, so Windows SmartScreen may warn the first time it runs."
  ].join("\n");
}
