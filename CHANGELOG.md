# Changelog

What changed, by release. The text people see on a release page is generated from
`packages/shared/src/releaseNotes.ts` (one entry per version; `required: true` marks a release every
copy installs by itself) - that file is the source for the released sections below, and the app's
"What's new" reads it too. Unreleased work is listed here first, by pull request, newest at the top.
Repository: 370 commits, 2026-08-02 to 2026-11-23, on `master`.

## Unreleased (on master, after v0.1.18)

- **Push to a git remote** (docs/30, the 82nd tool, an external action): "push my changes to GitHub" holds the push for a
  yes to a question that names the remote, its address (any login stripped), the branch and how many commits would go,
  read from the repository without touching the network. It never forces, never deletes a remote branch, sends only
  commits, and refuses a repository whose own settings name a credential helper, an ssh command, an askpass program or
  a proxy (or a remote that is a program, `ext::`). It never asks for, reads or stores a password or token: git is told
  never to ask, so with no saved sign-in it fails plainly and you sign in with your own git tool. Afterwards it asks the
  remote what it holds, so "pushed" means the remote has the commit. A scheduled run never pushes. **The privacy text
  (section 4) and the AI text (what can leave your PC) now name it; both are version 2026-12-11, so accounts are asked
  to read them again.** Tried against a bare repository on disk, not a real GitHub account.

- **Guided game development and project notes** (docs/30): two tools, the 79th and 80th, and a Projects screen.
  `game_project`: say "help me make a game in Godot" and it starts a record in `games/<name>/aethqorin-game.json`,
  takes the game through seven phases (concept, design, prototype, systems, content, testing, release) in 21 small
  steps, each with why it matters and how to test it, writes `GAME_DESIGN.md` from the answers (listing what is still
  undecided, and never over a document you wrote: it writes `GAME_DESIGN.generated.md` beside it), and makes a first
  Godot 4 project (a square that moves with the arrow keys) and checks what it wrote. A step that needs a file or a
  written answer is done only when that is there; running the game and playtesting are yours, and are done only on
  what you say you saw. `project_notes`: a record in any project's folder (`aethqorin-project.json`) of what it is,
  what it is made with, what is still to do, what is known to be wrong, what is done and what was decided; a line
  taken off is not marked done. The record, and a game in progress, come back with a request about that project, so
  it is not explained twice. The **Projects** screen shows both, read-only. Not yet driven by a real model, and the
  Godot project has not been opened in Godot (none is installed here).

- **Package a project** (docs/30, the 81st tool): "zip up my shop app so I can upload it" writes `exports/<name>-<date>.zip`
  (never over an earlier one, files at the top of the zip as a static host expects), opens it again and reads every
  file back with its size and checksum, and says what it left out: `node_modules`, `.git`, caches, and anything that
  looks like a secret (`.env` files, private keys, `.npmrc`, credentials files). Links are not followed, and a folder
  of more than 5,000 files or 200 MB is refused before anything is written. It uploads nothing and deploys nothing
  (that needs an account), and says so. **Fixed:** the Projects screen's meter, phase chips and next-step panel were
  drawn in fixed white and vanished in the light theme; they use the theme's variables now.

- **Voice: interrupt, hold to talk, pause, device pickers, a live conversation** (docs/30): the words *stop*, *pause*
  and *resume* / *I'm back*, said alone, are for the voice and never sent as requests (a request that merely begins
  with one, such as "stop the timer", still goes through); "Let me interrupt" (off until chosen) stops a reply when
  the person talks over it, loud and held so a cough does not; hold Alt+M or the Voice button to talk, and a tap
  under 350 ms sends nothing; Pause and Resume; Escape also quiets a reply being read; microphone and speaker
  pickers (a missing microphone falls back to the system's and says so); a Conversation panel and a "just heard"
  line. **Fixed:** hands-free kept every sample until a sentence was sent and stopped capturing at 60 seconds, so a
  minute of quiet, or one long spoken reply, left the microphone open but deaf; it now keeps a rolling pre-roll
  (`CaptureBuffer`) and cuts each sentence from slightly before it was noticed. The scene switch (`trhai.scene.v1`)
  had been missing from the optional-storage list and the storage text; both now name it and the new voice setup
  (`trhai.voice.setup.v1`), and the storage text is version 2026-12-10. Not tried on a real microphone.

## v0.1.18 - 2026-12-10 (required)

- **Business, picture-editing and growth tools, and two screens** (#252, tools 68 to 78): `manage_contacts`,
  `manage_invoices` (quotes too), `manage_ledger`, `track_time` and `remove_business_record`; `edit_image`
  (resize, cut to a shape, turn, black and white, another format or smaller, always to a new file, read back and
  checked); `manage_goals`, `study_cards` (a Leitner schedule), `career_log` and `remove_growth_record`. Each family
  is offered only when the request is about it; the deletes ask first. Money is whole cents. The privacy screen
  counts, exports and erases both record sets. The **Business** and **Growth** screens (Work group, after Music
  video) draw the same records: month income, expenses and profit, what is owed and overdue, hours and a running
  timer, a six-month chart, invoices, contacts; goals with tickable milestones, a flip-card study mode, decks,
  skills and the career log. Writes from the screens go through the tools' own code. `edit_image` says what is
  wrong with the file (none, a folder, empty, not a picture) before it asks for ffmpeg.
- **Jarvis scene, voices at their trained pace, lit-glass core and a room that answers it** (#251).
- **The web tools are offered for live facts asked by name**: weather, prices, scores, near me (#250).
- **Early versions, stage 1**: a license key can carry an `early` claim (`issue.mjs --early`; owner and
  administrator keys have it already). A copy holding one is offered release candidates (GitHub
  pre-releases) before everyone, in the API's update check; ordinary copies see full releases only.
  `compareVersions` now sorts `0.1.18-rc.1` below `0.1.18` (it sorted above). The desktop shell's own
  updater does not yet install a candidate by itself (docs/24, "Early versions").

## v0.1.17 - 2026-12-10 (required)

- **Security updates** (#245): `audit_dependencies` run on this repository found 25 known vulnerabilities in 928
  packages, 2 critical (`next` 16.3.8, an unauthenticated remote-code flaw in the image optimisation API; and
  `cross-spawn` 7.0.6, command injection on Windows). `next` and `eslint-config-next` 16.3.8 to 16.5.1, `electron`
  44.5.1 to 44.12.2 (same major) and 36 packages by `npm audit fix` without `--force`. After: 12, none critical;
  the one high (`tar`) and eleven moderates are all inside `electron-builder`, which builds the installer and is not
  shipped, and are fixable only by a major downgrade (KNOWN_ISSUES #44).
- **`audit_dependencies`** (#244, tool 68, level 1): runs `npm audit --json` in a workspace project and lists the
  worst ten with how each is mended; changes nothing; only package names and versions go to the npm registry.
- **Memory by category** (#242, TASKS P3-1): `search_memory` and `list_memories` take a `category`; an unknown one
  lists the real ones.
- **Plan steps check what they add** (#243, TASKS P2-2): a task, calendar event or schedule a step reports adding
  must be in its list before the step counts as done.
- **A second license signing key** (#246): `additionalLicensePublicKeysBase64` in `licenseConfig.ts`; a key signed by
  either is accepted. Copies older than 0.1.17 refuse the second key's keys (docs/28).

## v0.1.16 - 2026-12-09 (required)

- **Project recall** (TASKS P3-4, #237): a request that names one of the person's own memory categories
  ("add a shop to Free City RP"), or that is about the project the conversation is working in, reaches the
  model with up to five of their memories about that project, pinned first, then newest, each cut at 300
  characters. Under the reply: "Recalled 3 memories about Free City RP". Not for a writing-only request.
- **Updates reach a running copy within the quarter hour** (#238): the desktop looked for a release every
  six hours; now every 15 minutes, and 15 s after the PC wakes. When the API's reading of the release page
  (kept six hours) is of another version than the one found, it is read again before deciding whether the
  release is required, so a required release is no longer offered and left waiting.
- **Copies built during the rename take required updates** (#239, KNOWN_ISSUES #42): a copy built from
  master on 2026-12-02 looks for "Required update: AETHQORIN downloads..."; every published page said
  "TRH AI", so to it 0.1.13 to 0.1.15 were ordinary releases. A required page carries both lines now.

## v0.1.15 - 2026-12-09 (required)

- **Database servers** (TASKS P4-4, MySQL and MariaDB): Settings > Databases adds a server under a short name
  ("game-server"), with the person's own password, kept encrypted on the PC and never sent back. The same four
  database tools then take that name, or `name/database`, wherever they take an SQLite file: `list_databases`
  lists what is on it, `describe_database` its tables and columns (row counts are the server's own estimate, so
  it is quick on any size), and `query_database` runs one reading statement inside `START TRANSACTION READ ONLY`,
  reading at most 200 rows off the wire. `change_database` is held as before; the confirmation says that no copy
  is kept on a server, and a yes runs the statements in one transaction. Refused in a change: anything that ends
  the transaction, `SET`, `USE`, `LOAD` (the driver also has local files switched off), `GRANT`/`REVOKE`, users
  and roles, `INTO OUTFILE`, `CALL`. A time limit is kept on the server (MariaDB `max_statement_time`, MySQL
  `MAX_EXECUTION_TIME`) and on this side. On a shared copy, adding or changing servers is the owner's, and the
  assistant reaches a server only while machine access is on. A copy of your data lists the servers without
  passwords; erasing the copy removes them (the databases stay). Driver: `mysql2` 3.26 (MIT), loaded only when a
  server is used. "what's in game-server?" is answered with no model.
- **Database tools** (TASKS P4-4, SQLite): the assistant can find the SQLite databases in a folder
  (`list_databases`), show what is in one (`describe_database`: tables, views, columns, row counts) and query it
  (`query_database`: one statement that reads, at most 200 rows, the file opened read-only). `change_database`
  runs INSERT, UPDATE, DELETE, CREATE, ALTER or DROP only after a yes to the exact SQL and the database's full path;
  the yes runs the held call as shown, never a fresh one from the model. A whole copy is kept first (SQLite's own
  `VACUUM INTO`, listed with the other file backups for 30 days) and every statement runs in one transaction, so a
  failure changes nothing. Each piece of work runs in a child process of its own at below-normal priority and is
  stopped after 15 seconds: Node's SQLite is synchronous and would otherwise hold every request behind a slow
  query. Outside the workspace needs machine access; a scheduled run cannot change a database. Offered only when a
  request is about a database; a plain "add ... to the ... table" holds the turn to `change_database`.
  "list databases", "what's in shop.db?" and "query shop.db: SELECT ..." are answered by the tools themselves,
  with no model. The Tool Center has a Databases area. 67 tools now.

## v0.1.14 - 2026-12-08 (required)

- **Nothing AETHQORIN was asked to do is forgotten**: the Tasks screen kept the last 40 finished tasks per
  person ("the oldest make room"), a guest moved out of it (past 50) lost all of theirs, and each schedule
  kept its last 20 runs. Now what falls out goes to an archive instead, through one shared module
  (`monthlyArchive.ts`: one encrypted file per person, or schedule, per month, written a batch at a time,
  the folder named by a hash so a session id never names a path); the activity record uses it too. The
  Tasks screen has "Show older" for finished work (`/v1/agent-tasks/history?before=…&shownAtBefore=…`),
  and a schedule's log has "Show every run" (`/runs?all=1`). Removing one finished task, clearing the
  history and erasing the person's data take the archive too, and a copy of their data includes it;
  deleting a schedule deletes its archived runs with it.
- **Nothing AETHQORIN was told is forgotten**: past 2,000 memories the oldest unpinned were deleted, and a
  guest session moved out of the store (past 500) lost every memory it had. Now they move to an archive
  (`assist-memory-archive.json` beside the memory file, encrypted like it, written only when it changes, so
  the file every save rewrites stays the size it was). The newest 2,000 are still what each reply ranks;
  the Memory screen, its search, "what do you know about me" and the memory tools list the archive too,
  marked "archived". Pinning, renaming or filing an archived memory brings it back, and so does saying the
  fact again (kept once, not twice); a correction replaces an archived value as it does a live one.
  Forgetting one, forgetting everything and erasing the person's data take the archive too, and a copy of
  their data includes it. The Memory screen no longer says "the oldest unpinned make room", and draws 200
  memories at a time with "Show more": seen live with 2,474 it put 67,000 elements on the page at once.
- **Nothing AETHQORIN did is forgotten**: Settings > Activity kept the latest 300 actions per person and
  dropped the rest, and a person not seen for a while (past 200) was dropped whole. The owner (2026-12-08):
  "it should save everything they ask to do and remember everything". Now the newest 300 stay in the record
  the screen reads, and older ones move, a hundred at a time, into monthly archive files per person
  (`activity-archive/<hash of the person>/<YYYY-MM>.json`, encrypted like the record; the folder is named by a
  hash, so a session id never names a path). A person moved out of the record is archived, not erased. The
  screen has "Show older", which pages back through the archive (`/v1/activity?before=…&shownAtBefore=…`:
  actions made in the same millisecond are never skipped or repeated across pages). A copy of the person's
  data includes all of it, the count under Privacy counts all of it, and erasing removes the archive too.
  TASKS P3-2 (proposed memories, kept only after a yes) is dropped, by the owner's decision.
- **Reading the drives no longer holds the app**: the free space on each drive is read with PowerShell, at
  most once a minute, and the set-up screen asks every second while it downloads. Each read after the first
  ran synchronously, holding the whole API while PowerShell started and answered: a second or two on a
  quiet PC, up to the 20 s limit on a busy one. Now only the first read, at start, is waited for; after that
  the last answer is given at once and a fresh one read in the background, and a read that fails keeps
  the drives as they were. Found while fixing the same kind of hold in `buildInfo.ts`. (`storagePlacement.ts`.)
- **The app no longer stalls while it says which build it is**: the 0.1.14 release check failed. After the
  0.1.13 -> 0.1.14 update, a request from the window got no answer for 20 s, and the API log showed
  `/v1/build-info` taking 73 s. Every call ran five `git` commands one after another, synchronously, and
  that holds the whole API until they end; an installed copy has no repository, so it was all waste.
  Now an installed copy never starts git, and a checkout reads git in the background, all five at once,
  at most once a minute; a request is answered from what was last read. The update check, which also
  asked, no longer runs git at all. (`buildInfo.ts`.)

- **A piece of writing is as long as was asked for**: in the card check of 2026-12-08, "a 3000-word essay on
  the history of the printing press" came back as a good essay of 891 words. Nothing cut it short (a reply may
  run to the model's whole window); the 7B model simply concludes there, as small models do, whatever the
  prompt says. Now a writing request that names a length in words ("a 3000-word essay", "3,000 words", "2.5k
  words", "two thousand words"; not "under 500 words", which is a limit) is written in parts: over 1,200
  words the model is told up front it writes in parts of about 700 words and not to conclude early, each
  next part carries on from exactly where it stopped, and the part that reaches the length ends the piece.
  A part that overshoots mid-flow gets a short ending. The parts stream one after another and are given back
  as one piece (a repeated sentence or a "continuing:" preface at a join is taken off, and so is a note
  about the parts where two meet: on the card the 4B model ended its parts with "This first section of the
  essay provides…" and "The next section will explore…", though told not to). Checked on the card on
  2026-12-08: the essay that came back as 891 words came back as 3,081, in three steps at 56-59 tokens a
  second, with a proper ending. Bounded: at most 10
  parts, and a part that adds under 60 words ends it. Only for requests routed as writing, not steps of a
  plan and not once a tool has run. (`writeToLength.ts`; `writeInParts` set in `orchestrator.ts`; the parts
  in `agentLoop.ts`.)
- **Every file a new copy downloads is checked before a release and every week**: a new copy has nothing
  until set-up downloads the engine and a model from their makers, and each file is pinned to a tag or a
  commit with its size. A maker moving or removing one would break set-up for every new copy, and no test
  would notice. `npm run verify:links` asks for each (57 links: the engine, every model, the optional parts
  and their licence pages) without downloading it, and fails naming any that does not answer with its
  pinned size. It runs in the Release workflow before the installer is built and every Monday
  (`.github/workflows/links.yml`). (`downloadLinks.ts` finds the links by walking the catalogues, so a
  new file is checked without being listed.)

## v0.1.13 - 2026-12-08 (required)

- **New copies prefer a solid-state drive with room**: the owner chose "Prefer SSD if roomy". The models,
  the workspace and big jobs' working files go on a solid-state drive with at least 100 GB free when
  there is one, and otherwise on the drive with the most room, as before; a drive whose kind Windows does
  not report is never taken for a solid-state one. A copy already on a hard disk is offered a move to such
  a drive in Settings (never moved by itself); a copy on one is no longer offered a roomier hard disk. On
  the PC this was built on nothing changes: C: is solid-state but has 37 GB free, so the models stay on
  D:. (`roomySsd` and `betterDrive` in `storagePlacement.ts`.)

- **Settings says when the models are on a hard disk**: a model loads from a hard disk far more slowly
  than from a solid-state drive (on the PC this was built on, the models are on a 4 TB hard disk, D:, and
  the first answer after a model loads waits on it). The storage line in Settings now says which kind of
  drive the models are on and, on a hard disk, that this is why a model takes longer to load the first
  time; a roomier drive it offers is named with its kind too. (`storagePlacement.ts` reads each drive's `MediaType` with
  `Get-PhysicalDisk` and `Get-Partition`; a PC where those are missing still gets its drives, without a
  kind. `storageText` in `lib/setup.ts`.)

- **A model keeps 2 GB of the graphics card free, not 1 GB**: the card is shared with the browser,
  Discord and Discord Clips, and they grow after a model has loaded. In the card check of 2026-12-07,
  beside Discord Clips, Windows moved part of a model fitted with 1 GB to spare into system memory: one
  answer came at 1.8 tokens a second and another stalled for over five minutes, where the same model did
  43 a second with room. With 2 GB to spare a model takes a somewhat shorter window (never under 8,192
  tokens) or leaves a few layers to the processor: slower, but steady. (`fitMarginMiB` in
  `modelEngine.ts`, the engine's `fit-target`.)

- **Behind another window, the app goes quiet**: the 3D core and its particles already dropped to a few
  frames a second when another program was in front, but the backdrop kept drawing 24 times a second (and
  reading the page's layout on every frame), 34 endless CSS animations (spinning rings, drifts, breathing
  glows, status dots) kept the graphics card redrawing at the screen's full rate, and the live readings
  started `nvidia-smi` every four seconds. Now, while the browser or a game is in front, the backdrop draws
  about 10 times a second, the decorative animations pause, and the live readings come every 20 seconds;
  in front again, everything is back at once. What shows work in progress (thinking dots, the typing
  cursor, a spinner, the microphone, speaking) keeps moving. (`lib/frameRate.ts` `trackWindowFront` and
  `pollDue`; `html[data-window="back"]` sets `--ambient-motion` in `globals.css`; a test holds every
  stylesheet to it. Measured live: backdrop 17 draws a second in front, 9 behind.)

- **The graphics card is shared politely too**: below-normal processor priority does nothing for the
  graphics card, where a model, a picture or a video competes with the browser, Discord, a game and the
  desktop itself. Windows has a GPU scheduling priority as well, and the model engine (with every model
  process it starts), picture making and the video frame renderer are now put below normal there, so
  everything else on the PC is drawn first. That priority is not passed on to child processes, so a small
  helper (below normal itself) watches the program, puts anything started under it below normal too, and
  ends when the program ends. Windows only; `TRHAI_GPU_PRIORITY=normal` turns it off. (`gpuPriority.ts`;
  a test checks a real program and one it starts later, and that the helper ends by itself.)

- **Downloads share the internet connection**: a model is gigabytes, and fetched flat out it took the whole
  connection for as long as it lasted, so every other device in the house (a game, a call, a stream, a phone)
  slowed down with it. A download now measures what the connection gives it for a few seconds, then keeps to
  70% of that and leaves the rest for everyone else, measuring again every minute so a busier or quieter
  connection is followed. Nothing to set; `TRHAI_DOWNLOAD_PACE=full` turns it off. (`downloadPace.ts`, used
  by every model, engine and tool download in `modelSetup.ts`.)

- **The PC stays usable while the app works**: every heavy program the app starts now runs below normal
  priority, as the model engine already did: ffmpeg (narrated videos, music videos, recordings), the frame
  renderer, whisper, Piper, picture making, a project's tests, and a command the assistant runs (a build or
  an install, and what it starts in turn). Windows serves a game, the browser or a stream first and the app
  takes the time left over; on a quiet PC nothing is slower. (`apps/api/src/services/politeProcess.ts`; a
  test fails if a heavy program in those files is ever started without it, and one runs a real project's
  tests and reads the priority they were given.)

- **Big working files go on the drive with the most room**: a narrated video is drawn frame by frame as
  pictures before it is encoded (ten minutes at 60 frames a second is 36,000 of them, gigabytes), a music video
  and a long recording being written out have working files too, and all of them were made in the system's
  temp folder, on the system drive. They now go where the models go: on the PC's roomiest fixed drive when it
  has at least 10 GB more free, in `<drive>:\TRHAI-Storage\work`, and in the temp folder otherwise. Each job
  removes its own folder; one a crash left behind is removed at the next start once it is a day old (only
  folders named `trhai-…`, never through a link). (`apps/api/src/services/workFolders.ts`)

- **The workspace goes on the drive with the most room too**: the workspace (the pictures, the music videos
  and the apps the assistant builds) is made under the home folder, `~\Vexora\workspace`, on the system drive. A
  new copy now makes it on the PC's roomiest fixed drive, as the models are, in `<drive>:\TRHAI-Storage\workspace`,
  and the usual path is a junction to it, so the app, Explorer and anyone looking for it find it where it always
  was. Only a workspace that does not exist yet: one that does, even empty, is someone's and stays where it is,
  and one `ASCEND_WORKSPACE` names is left alone. The workspace's checks that keep a path inside it work
  through the junction (tested), and the System screen reads the drive its files are really on.

- **The models go on the drive with the most room**: the engine and the models (28 GB on the PC this is
  built on) were always kept under the user's app data folder, on the system drive, which is often the fullest.
  Now a new copy's first download goes to the PC's roomiest fixed drive (not a USB stick or a network share)
  when it has at least 10 GB more free, in `<drive>:\TRHAI-Storage\runtime`, and the usual path becomes a
  junction to it, so every version of the app, the engine and a second copy on the same PC still find
  everything where they always looked. A copy that has its models already can move them from Settings,
  Engine and models: everything is copied and checked first, the engine stops for a moment while the path is
  switched over, and then the old copy is removed. A move refuses, and says why, while a download runs,
  while another copy of the app has the engine, or when the drive is short of room; one that fails leaves the
  models where they were. The System screen reads the drive the files are really on.
  (`apps/api/src/services/storagePlacement.ts`; the tests never read or move anything on the PC they run on.)

- **The System screen checks the drive the models and updates are on**: it read free space only where the
  workspace is. The models, downloaded updates and the app's own data are under the user's app data folder,
  on the system drive, and the workspace is often somewhere else. On the PC this is built on the workspace
  drive had 1,317 GB free and the system drive 1.9 GB, too little for an update to install, and the screen
  said all was well. Now, when they are different drives, each has its own row and a warning under 5 GB
  says what is kept there; on one drive the one row says it holds both.

- **The tests take their temp folders away**: the API tests make a throwaway folder wherever they need
  one and almost none removed it. A full run left about seven hundred; the PC this is built on held 145,000
  of them. Now a run's temp folder is its own (`apps/api/tests/setup/isolate-state.ts` points `TEMP` at a
  folder made for the run) and that one folder is removed when the run ends, with everything the tests and
  the programs they start put in it. A test's data folder (`dataRoot`) goes the same way when one test file
  is run on its own, and both removals come after the activity record is saved as the process ends
  (`atProcessEnd`), which otherwise put the folder back. The desktop tests, which left seventeen a
  run, have the same set-up (`apps/desktop/tests/setup/own-temp.ts`). Nothing in the app changes. The
  folders already left on a PC are not touched.

- **What's new opens at its top**: the whole dialog scrolled, and opening it puts the keyboard on "Got it"
  at the end, so a long list of notes opened at its last lines with the title out of sight - in the app's
  own default window (1360 by 860), with the eleven notes 0.1.13 will carry. Found while showing the app
  live. Now the title stays at the top and "Got it" at the bottom, and only the notes scroll between them.
  The list takes the keyboard too (Shift+Tab from "Got it"), so the arrow keys scroll it; the keyboard
  still starts on "Got it". A short list looks as it did. And when a dialog closes, the keyboard goes back
  to where it was without scrolling what is behind: first-run setup, behind What's new, was thrown to its
  end (past everything it explains) because its last button is where the keyboard had been.

- **One dialog at a time**: on a fresh install two notices open by themselves within a moment of each
  other - first-run setup and What's new. Whichever opened last had the keyboard and the mouse, but they were
  drawn in the order they sit in the page, so the one on top could be the one out of reach: "Got it" did
  nothing, the click went to the setup dialog hidden underneath (where it could tick a box unseen), and
  Escape closed both at once. Found while showing the app live. Now the dialog opened last is the only one
  seen and used; the one behind comes back when it closes, and the page comes back when the last one has
  closed, whichever closes first. Escape closes the one in front only. The same holds for every dialog
  built on `useDialogFocus` (the required update, the paywall, the consent prompt, the legal texts, the
  command palette).

- **A required update is required again to the copies people have**: a required release's page carries one
  fixed line, and every version from 0.1.8 to 0.1.12 looks for it letter for letter: "Required update: TRH AI
  downloads this one by itself and restarts to install it." The rename to AETHQORIN (2026-12-02) changed the
  name inside that line. Nothing in the tests noticed, because the code that writes the line and the code that
  reads it changed together; but a copy already installed still reads it the old way, and 0.1.13's page would
  have been an ordinary release to it - offered, and never installed by itself. The check that the published
  version takes the new one with nothing asked caught it on GitHub before 0.1.13 was published. The line is back
  to its words and no longer follows the product's name; a test pins it and reads every required page the way
  0.1.12 does. The app shows the line to nobody: the notes on screen leave it out, and the screen says
  *Required update* itself. `scripts/verify/release-check.mjs` had its own copy of the wrong wording and now
  uses the app's. Also here: the packaged-app check that the window keeps its page reported a second load
  that had not happened, once, on this change's own run. The list of open windows names a window by the
  address it is still loading, so on a start where the web server's answer took a moment longer the check
  marked the empty page before the app's. It now waits for the page itself to say where it is, and compares
  the moment the page began.

- **Memories are sorted into categories** (TASKS P3-1): the Memory screen can be narrowed to one part of your
  life. Three categories come with the app - *Personal*, *Business*, *Technical configuration* - and you make
  the rest yourself: a project, a place, a client. A memory you have not filed is placed by what it says: one
  that names a category of yours goes under it, so a project named today gathers the memories that already
  mention it, and memories saved before this needed no rewriting. Choose another category on any memory to move
  it, or take it out of every category; removing a category removes no memory. The filter sits beside the
  search, which also finds a memory by its category's name. Nobody's project names are built in. The
  assistant's own memory tools are unchanged.

- **The window loads the app once, not twice**: when the app's own web server came up within four seconds of
  the window opening - a quick start - the window loaded the app's page, and about a second and a half later
  loaded it again. On a slower start it did not happen, which is why it went unseen. The timer that keeps trying while the page is not there yet was started even after the page had
  loaded, and its first try was that second load. Whatever the page was doing was thrown away: the start-up
  checks ran twice, and anything typed in that first moment was lost. It was found when the check that starts
  the packaged app had a request cut off by the second load. The timer now starts only when the page did not
  load, and that check has a tenth step: the window keeps the page it loaded.

- **A scheduled question that could not be answered is logged as Failed, not Ran**: with no model running, a
  schedule that asks something ("Summarise my notes" every morning) got the reply "I couldn't answer that just
  now. No local model..." and its run was logged as *Ran*, in green, with that reply beside it. A reply is not
  the work. A run is now *Failed* when the assistant could not answer or finish, when it stopped to ask for a
  yes nobody is there to give, or when a request in several steps did not finish them all; the reply is kept as
  the reason, and the notification reads "This didn't run: ...". Reminders and flows are unchanged. The Tasks
  screen's run log is the same to look at; how each line reads (a run in progress is *Running*, never *Didn't
  finish*) now has its own tests.

- **One question is one question**: "Explain the difference between artificial intelligence, machine learning,
  and large language models. Give me a clear explanation with examples." was cut at its list's last "and" into two
  "steps", each sent to the model alone, and came back as *Done 0 of 2 steps*. An "and" that ends a list of things
  is no longer a step boundary, and the half after an "and" has to open as a request itself. An explanation now
  goes to the model that writes best (Qwen3 8B, or the small Qwen3 4B when the graphics card is busy) instead of
  the coding model; a model you picked yourself still answers. "run system_status" is answered from the machine's
  own readings, the same as "Is my computer running hot?", and the readings now come one to a line instead of as one
  run-on paragraph. "list my files" is answered by the app itself, with no model needed.
- **How often each model is loaded, and how long a load takes** (TASKS P2-3): with one model on the graphics card at
  a time, every change of model is a load, and a slow load is time taken from the reply that waited for it. The
  System screen's *How each model has done* now says, for example, "Loaded 5 times, typically in 4.2 s", and counts
  loads that failed. A load is counted when the engine takes this request's ask for it: a model already loaded is
  not a load, and one another request had begun is counted once, by that request. `/v1/metrics` carries them as
  `trhai_model_loads_total{model,outcome}` and `trhai_model_load_ms`. A record written before loads were counted is
  read as it was. A model loaded but not yet asked anything reads "Not asked yet".
- **A memory that contradicts an older one is asked about** (TASKS P3-3): "remember that my api port is 8080" and later "remember that my api port is 9090" used to keep both, so the answer to "what is my api port?" depended on which ranked first. Now the new one is saved and the reply asks whether it replaces the old: yes drops the old one, no keeps both (for things that really have two values, like two children's names). A correction ("actually, it's 9090") still replaces the old one by itself, and a message that also asks for work is not interrupted.
- **Git from chat** (TASKS P4-1): "what's changed in my-app", "show the last commits", "show me the diff", "commit the login fix", "make a branch called redesign", "put my app under git". Six tools - `git_status`, `git_log`, `git_diff`, `git_commit`, `git_branch`, `git_init` - that say what git actually did. A new repository gets a .gitignore leaving out node_modules and .env when it finds them, and is never started inside another. A commit takes exactly the files named (or every change when asked), never pushes, and with nothing staged and nothing named commits nothing and lists what changed. A branch switch that would overwrite uncommitted work is refused, never forced. Git is kept from running a repository's own programs: its fsmonitor, pager and hooks are switched off for these calls, diffs never run external drivers, and a repository whose own settings name a filter or signing program is refused. They reach the workspace, or the whole PC while machine access is on, like the file tools. A reply that says the work was pushed, after a commit and with nothing run that could push, has that sentence taken out. A request that is only a lookup - "git status", "the last 5 commits in my-app", "list the branches", "staged changes" - is answered by git itself, with no model in between.
- **A file changed outside the workspace can be put back** (TASKS P4-3): with machine access on, AETHQORIN can write and edit files anywhere - a project, a server's config - and until now nothing could undo that (the Files screen's undo is for the workspace). Now, before such a file is overwritten, edited or appended to, the version there is copied into the data folder (`file-backups`, by day) and the reply says where. If no copy can be made, the file is not changed. Copies are kept 30 days, at most 500. Settings, Data and privacy lists them; erasing the whole copy removes them, together with the record of file changes, which until now an erasure left behind. The files themselves are never touched by either.
- **Settings, Activity: what AETHQORIN did for you** (TASKS P6-3): every tool it ran, every action it held for
  your yes, and whether you said yes or no, newest first and grouped by day, with filters for *Asked you first*
  and *On a schedule*. Only the tool, how it went, how long it took and when are kept - never what a tool was
  given or what it found - so nothing on it is private to show. Each person sees their own; the schedules' runs,
  which happen with nobody watching, are shown to whoever may handle the whole copy. The latest 300 per person
  are kept, encrypted, in `activity-record.json`; the data export includes it and erasing your data removes it.
- **"Run the tests" works, and says what happened** (TASKS P4-2): a project's own test command - its npm `test`
  script, node's test runner, or pytest - is found, shown, and run once you say yes (or straight away while machine
  access is on), and the answer is the runner's own count and the names that failed: *Tests FAILED: 2 passed, 1
  failed (3 in all). Failed: divides by zero*, not "exit code 1". Counts are read from node, Jest, Vitest, Mocha,
  pytest and a built app's own check. A yes is to that folder and that command: if the project's test command has
  changed since, nothing runs. Workspace projects only; never on a scheduled run; stopped after 10 minutes.
- **No spreadsheet made of stand-ins**: a model asked for a spreadsheet could send rows like "..." for the ones it
  left out, or "[your data here]" in place of data, and a workbook was made, checked and reported as done. Now
  nothing is made, and the model is told which cell holds the gap or the stand-in, to send every row or to ask for
  the real values. Values that only look like it - "1..10", "<5", "[kg]", "Wait... then go" - are data as before.
  And "read notes.txt", "show me todo.md" or "what's in notes.txt?" shows that text file from the workspace as it is, with no model
  needed; a file that is not there is said so.
- **A schedule can be changed from chat**: "move my 9am reminder to 10", "make the water reminder weekdays only",
  "change the backup to every 30 minutes", "change my water reminder to say drink tea", "rename it to Hydrate". The
  model's answer to "move" was to add a second reminder and keep the first; now the one there is changes in place
  (its history of runs stays with it) and the reply says what it was and what it is. A bare "10" is read as the
  nearer of 10 am and 10 pm (and asked about when both are as near); a one-time reminder keeps its day. Anything worded differently reaches the model with
  only the new `change_schedule` tool in reach, never `add_schedule`.
- **A step's report reads cleanly**: a step that answered with a file or code ("read notes.txt" in a plan) was
  summed up with stray backticks around its first words; its fence marks are left out of the summary now.
- **A step is done only when its file is really there** (TASKS P2-2): in a request done as steps, a step's own
  reply was the only evidence that it happened. Now each file a step's tools report writing (a written or
  edited file, a document, spreadsheet, presentation, picture, audio file, transcript or converted file) is
  looked for on disk before the step is called done. A file that is not there, or one a maker left empty,
  makes the step "not done", with "It reported writing notes.txt, but that file is not there (or is
  empty)", and the plan stops there, to be carried on with "continue". A step that ran a command is not
  judged this way: a command may move or remove a file on purpose (`services/stepWorld.ts`).
- **A light theme** (KNOWN_ISSUES #20): Settings, Appearance, Theme - *Dark* (the default, unchanged), *Light*
  (dark words on a pale field, no key art) or *Match Windows*, which follows Windows' own light or dark setting
  and changes with it while the app is open. Applied before the first frame, like the accent. Every text and
  status colour in it is measured at 4.97:1 or more in all four accents, and Windows' high-contrast themes still
  win over it.
- **Invitations on a copy other people sign in to** (KNOWN_ISSUES #9): in Settings, People and access, the owner
  or an administrator makes an invitation - a one-time code for one email address or for anyone holding it,
  shown once, good for a week - and passes it on (there is no mail service; *Copy a message to send them* writes
  the words). The owner can make sign-up invitation-only; the sign-up form then asks for the code. Whoever uses
  one comes in as an ordinary member. Invitations can be withdrawn, stay listed once used, and every step is in
  the record of changes. Only on a copy with `TRHAI_AUTHORITY=on`; on your own PC nothing changes.
- **A built app is not called broken because the PC was busy**: the check every built app runs on itself waited
  only 4 seconds for its server to start, so on a loaded PC a working app could be reported as "failed its own
  checks". It now waits up to 20 seconds (the whole check still has 60). Apps built before keep their old check.
- **Automations make pictures** (KNOWN_ISSUES #6): the GENERATE IMAGE step, until now shown in a dry run only,
  makes the picture on this PC - from the Automation window and from a schedule - with the same make_picture
  tool a chat request uses, into Documents. The next step can branch on whether it worked (`ok`) and read where
  it went (`picture`). Without Pictures installed the step fails with that reason and the run stops there; it
  is never reported as made. A step with no description is refused before the flow runs.
- **An administrator can let a locked-out person back in** (KNOWN_ISSUES #9): People and access has *Give a
  reset code*. The owner or an administrator gets a one-time code, shown once, to pass on in person or by
  message (there is no mail service); the person enters it where a recovery code goes, with a new password, and
  is signed out everywhere else. It works once, for a day; a newer one replaces it, and setting a password of
  their own cancels it. Only its hash is kept, and the record of changes says a code was given, not what it was.
  Nobody resets the owner, their own account or a suspended one.
- **Told to do something, it gets a second model before it says it could not** (KNOWN_ISSUES #3): the 7B coder
  answers "Task added." with no tool called in about a third of requests. It was already reminded once and then said
  plainly "That did not get done". Now, before that, the request is given once to the next installed model for the
  task (the 4B model called the tool 20 times in 21), and the chat window clears what the first one streamed. Not
  when something was already changed on the way, and never a third model; with one model installed nothing changes.
- **It remembers much more, and finds old things again**: each person now keeps up to 2,000 saved memories
  (it was 50, and the 51st quietly deleted the oldest), and every one of them is searched for a reply, not
  only the 25 newest. Conversations keep 5,000 messages each (was 200) and 3,000 conversations (was 300),
  and a long message is kept whole (it was cut at 8,000 characters, the end of a 3,000-word piece). Asked
  about something said before, it now searches every earlier conversation too, and says which one and
  when. Facts said in passing are saved without "remember": "I live in...", "I work at...", "I'm 34 years
  old", "I'm allergic to...", "I have a dog named...".
- **How each model has done** (KNOWN_ISSUES #8): the System screen lists every model used on this PC, with how
  often it answered, how often it ran out of time, was cut off or was refused, how often it declined, how its
  tool calls went, how long its first word typically takes and how fast it writes. Counts and times only:
  nothing that was asked or answered is kept. Also at `GET /v1/models/usage`, and labelled by model in
  `/v1/metrics`.
- **A required update can be postponed** (KNOWN_ISSUES #11): the two-minute restart countdown has *Postpone 30
  minutes*, up to four times. The window steps aside and comes back for the last two minutes, and the desktop
  shell's own restart is moved with it. Quitting installs the update too.
- **It makes pictures** (KNOWN_ISSUES #6): "make me a picture of a lighthouse at sunset" makes a PNG on this PC's graphics
  card with stable-diffusion.cpp and Z-Image Turbo (both free to use, no account), about 23 seconds for 1024 by 1024 on an 8 GB
  card, read back and checked before it is reported, and shown in the reply. Install Pictures in Settings, Engine and models
  (NVIDIA cards; 4.8 GB, or 7.2 GB with its own Qwen3 4B to read the words). It is not part of the first-run download.
- **Mute voice playback from any screen**: a speaker button in the top bar, beside notifications, turns
  reading aloud off and on. Muting stops anything being read at once; replies and reminders are not read
  while it is off. It is the same switch as "Read replies aloud" on the Voice screen, and it is kept with
  the person's other choices when they have said to remember them.
- **A model that declines is asked again, told to do it in full**: on the card on 2026-12-03 a request for
  "a very long, detailed 3000-word history of the printing press, chapter by chapter" was answered "I'm
  sorry, but I'm unable to write a 3000-word history..." and that was the reply. A short reply that only
  declines (`services/declines.ts`) is now asked once more - by the next writing model when there is one -
  with the request to do it in full; the chat window clears the streamed decline first. A declined piece
  of writing is asked again as a writer: no tools, and none of the assistant's rules about brevity. A
  longer reply that opens "I cannot write..." counts as a decline too. Long writing requests ("a
  history... chapter by chapter", "a 2,000-word piece", "tell me a long story") now count as writing, so
  they go to the models that write, and are no longer taken for file work (which ended "nothing was
  written"). The assistant's rules now say a request to write something needs no source, document or
  URL: both models had declined with "no such document exists in your knowledge base".
- **The installer lists every open-source package it carries** (KNOWN_ISSUES #14): `THIRD-PARTY-NOTICES.txt`
  in the installed program's resources folder names each package the service, the screens and the desktop
  shell ship - 163 of them, the libraries next carries compiled included - with its version, licence and
  licence text. `scripts/third-party-notices.mjs` writes it at packaging, from what the API bundle took in
  and what Next's build traced.
- **Every part the app downloads shows its licence** (KNOWN_ISSUES #14): the install screen lists llama.cpp
  (MIT) and, with the graphics-card build, NVIDIA's CUDA runtime under the model engine, and eSpeak NG
  (GPL 3, inside Piper) among the voice tool's parts. The "Services and licences" text no longer says the
  records lack them, and a test keeps the two the same.
- **The engine's key is off its command line** (KNOWN_ISSUES #16): the key that keeps web pages from using
  the model engine is handed to it in a file of its own (`engine.key`, read with `--api-key-file`), so it no
  longer shows in every program that lists processes, nor on the command line of each model the engine
  starts. The pid file holds only process ids; a copy that finds an engine an older copy started still
  reads that one's key from its pid file.
- **A forgotten memory is forgotten on disk too** (KNOWN_ISSUES #17): the note that keeps a forgotten fact
  from being quoted back out of the conversation holds one-way fingerprints, not the fact; the record of
  changes says only that a memory was forgotten; a memory file from before is converted the first time it
  is read. Stale comments about machine access (#30) and two README lines (#21) are corrected.
- **A model given up on is let go** (KNOWN_ISSUES #41): the engine does not stop a model's work when a
  request is dropped, so a warm-up or a reply given up on beside OBS went on holding the card for a quarter
  of an hour, and the small model a stalled turn falls back to could not be loaded. On a PC with a card the
  model is now unloaded when that happens, the warm-up gets the same allowance as a reply's first word, and
  there is no warm-up for ten minutes after the card was found busy.
- **Tools say when they cannot read what they were given** (KNOWN_ISSUES #18, #12, #25): reading this
  PC, the task list and the calendar understand "the D drive", "pending", "past", "today" and "tomorrow",
  and refuse anything else instead of quietly answering a different question. Settings > About shows one
  version, and a legal text's address reads `#settings/legal/privacy`. A tool that does not exist is no
  longer named to the model.
- **A copy that needs an account works whole** (KNOWN_ISSUES #40): a copy run with `TRHAI_AUTHORITY=on`
  answers only a signed-in account. Its sign-in screen no longer offers to go on without one (`/v1/build-info`
  says `signInRequired`); speaking a request and hearing the reply now send the account like every other
  request (they were refused every time); and music videos, thumbnails and file previews carry a media
  pass in their address, good only for reading a file, since a picture or video sends no headers.
- **A busy graphics card no longer stalls the app or the PC** (KNOWN_ISSUES #38, #39): a model that has
  not written a word long after it should have is stopped and a small model answers instead, the next ten
  minutes start with a small model, the reply says the card is busy and what to do, the engine reads a
  prompt 512 tokens at a time, the engine runs below normal priority, and the animations
  drop to 10 frames a second while the window is behind another program.
- **Keep me signed in lasts while the app is used**: a session past half of its 30 days is given a
  fresh 30 days when it is used, and the window saves the new date; one left unused for 30 days still
  ends.

- **CI starts the two services the way the installed app does** (TASKS P7-2, the service half): every test
  ran the API from its sources and none started the web server, while the installed app runs the API as one
  bundled file and loads its window from Next's standalone build; nothing started either until a release.
  CI now bundles the API and starts both once with an empty data folder and no model
  (`npm run verify:bundle`): `/health`, a request from the installed window's own origin (refused from
  0.1.10 to 0.1.11, which locked every copy out), a request from another site (must be refused), a
  two-step request, the app's page, and a script and a stylesheet the page names.
- **The packaged app is started before it is published** (TASKS P7-2, the window half): nothing ran the
  program an installer carries until someone installed it, and a release whose app could not start or
  could not reach its own API has reached every copy before (0.1.10). A second CI job builds the
  installer and starts the unpacked app it leaves (`npm run verify:packaged`): the app must start its
  own API and web server from its own resources, open its window on the app's page with its desktop
  bridge, reach the API from inside the window, finish the start-up screen, and stop both services
  when the window is closed. The Release workflow runs the same check on the files it has just built,
  and publishes nothing if it fails. A picture of the window is kept with each run.
- **The Setup file is installed over the published release before it is published**: every copy that
  takes an update runs the new Setup over the version it has, and nothing did that before a release
  went out. CI and the Release workflow now fetch the published release (its Setup's SHA-512 must be
  the one its `latest.yml` names), install it, install the Setup just built over it, check the
  installed program is the build's own (version, and `app.asar` byte for byte) with its API, web
  server and modules in place, and start the installed program through the same nine checks
  (`npm run verify:setup`). It runs on GitHub's build machines only: it installs for the current
  user. A release that fails it is not published.
- **An update is taken by an installed copy before the version is published**: a version whose own
  updater is broken can never be repaired by an update (0.1.10 and 0.1.11 cannot see a release), and
  nothing checked that path before a version went out. CI and the Release workflow now start the
  installed app with its update feed pointed at a folder on the build machine and drive its own
  updater through the window: it must see the newer version, download it, accept its checksum, quit
  into the installer, become the new version and come back by itself, and the updated program must
  start (`npm run verify:update`). Every build updates to itself under the next version number; on
  the release branch the published release also updates to the new build. A release that fails it is
  not published.
- **A required update is taken with nobody asking, before the version is published**: a required
  release reaches every copy only if each copy downloads it and restarts into it by itself, and that
  was seen for the first time on people's PCs. The update check now serves the release page its API
  reads as well, with the required-update line, and asks nothing of the app: it has to find the
  update, download it, restart into the installer after its two-minute countdown and come back. On
  the release branch the published release takes the new version this way when the new version is
  required.
- **Installers only from current code**: `npm run package:win` refuses a checkout that does not
  contain origin/master, after a build from a two-month-old checkout crashed at start and replaced
  the working app (KNOWN_ISSUES #35). The installed app's log no longer carries git's errors.

- **The name sweep** (P8-5): every screen, prompt, document the assistant writes (author and
  application fields), the data export, the legal texts and the release notes say AETHQORIN; the
  user-facing places read `PUBLIC_BRAND.name`. The legal texts changed, so their versions are
  2026-11-29 and accounts are asked to read them again. The installer identity stays TRH AI (P8-6).
  In the same change, the owner's answers of 2026-11-16 are in the texts: the minimum age is 18 (the
  sign-up form asks for it), business use and passing copies on are allowed (Terms section 3).

- **AETHQORIN**: the product's name (DECISIONS #17), a silver/platinum theme, `PUBLIC_BRAND` in the
  shared package; the installer identity stays TRH AI until a planned release. Brought up to date from
  the work of 27-28 November in the main checkout, together with: a change journal with **Undo** in the
  Files view, screen share, the messaging panel, a linter for the API, and the files routes and tests.

- **Steps** (`workPlan.ts`): a request that asks for several things in order is done as steps, each
  checked, the plan stopped at the first that did not happen (the rest resumes with "continue"), and the
  reply is the report of each step. Phase 2 of the 2026-11-27 directive, first cut.

- **#163** The right model for the task: each request is read as a kind of task (pictures, code,
  actions, research, creative, reasoning, quick, general) and goes to the installed model that suits
  it; a chosen model stays first; a loaded model is kept for a task any model does well; the credit
  line says why. Not yet run on the graphics card with several models installed.

## v0.1.12 - 2026-11-24 (required)

- The installed app reaches its own service again: since 0.1.10 the window (127.0.0.1:3210) calling
  the API at localhost:4000 was refused as cross-site, so every installed copy sat on "Checking local
  service". A request with an Origin is now judged by that Origin alone; the window uses the API's
  spelling of this PC; refusals are logged once.
- The main process takes a required update by itself when the window cannot ask for it.
- Copies on 0.1.10 or 0.1.11 install this one by hand from the release page.

## v0.1.11 - 2026-11-16 (required; most copies never got to run it)

- When a request plainly asks for an action it gets done, or the person is told it did not.
- Reminders and appointments land on the day said ("tomorrow at 3 pm" is once, tomorrow).
- Calendar and to-do questions are read from the list, not recited from the conversation.
- One model by default for new copies: Qwen3 VL 4B talks and reads pictures (about 3 GB instead of
  7.6 GB); the 8B picture model only for a 12 GB card; a copy that already has a picture model is
  asked for no model.
- The assistant keeps its own name in replies; a bare file name is read from the workspace.

## v0.1.10 - 2026-11-05

- Free for everyone: no trial, no key. Replies without medical/legal/financial caveats.
- A calendar, reminders at a date and time, the to-do list from the chat, recordings written out,
  text read into audio files, media conversion, a song attached opens the Music video screen.
- Models load only when needed on a PC with a card. Legal and Privacy sections in Settings; logs
  keep less; the service refuses requests from other websites (the rule 0.1.12 corrects for the
  app's own window); keyboard and screen-reader work; People and access for multi-person copies.

## v0.1.9 - 2026-10-27

- Open a website or a music service by asking; a straight answer when no model can reply; a
  required update restarts the app by itself once.

## v0.1.8 - 2026-10-26

- Five voices including Jarvis; models that answer what you ask (no refusals); the post-update
  install that finishes itself; required updates possible from this version on.

## v0.1.7 and earlier

See `packages/shared/src/releaseNotes.ts` (0.1.5 - 0.1.7: the installer, the music video maker,
documents, spreadsheets and presentations) and `docs/23-install-story.md`.

## Keeping this file

Add a line under *Unreleased* when a pull request merges; move the block under the version when it
ships and give the release note (`releaseNotes.ts`) the same facts in plain words. A fix nobody
would notice does not need a line; a change in behaviour always does.
