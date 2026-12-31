# Tool inventory

Every tool the assistant can call, read from the code on 2026-11-29 and counted again on 2026-12-06
(`apps/api/src/services/agentTools.ts`: definitions in `toolDefinitions`, handlers in `runToolUncounted`; levels
in `toolPermissions.ts`). **85 tools**: the 39 of the older list at the same levels, 15 that came by 2026-11-29
(calendar, to-do, documents, spreadsheets, presentations, audio files, transcripts, media conversion, music
video), 9 by 2026-12-06 (six git tools, `run_tests`, `change_schedule`, `make_picture`), and the four database
tools of 2026-12-07 (`list_databases`, `describe_database`, `query_database`, `change_database`), and
`audit_dependencies` of 2026-12-09, and the five business tools of 2026-12-10 (`manage_contacts`,
`manage_invoices`, `manage_ledger`, `track_time`, `remove_business_record`) `edit_image`, and the four growth tools (`manage_goals`, `study_cards`, `career_log`,
`remove_growth_record`) of the same day, and `game_project` (guided game development) and `project_notes` (a project's record) and `package_project` (a project into one checked zip) and `git_push` (the one git tool that leaves the PC, chosen by the owner on 2026-12-11) after 0.1.18, `unreal_inspect` (a read-only look at an open Unreal Editor), and `inspect_project` (what a project is and how it is built), and `move_file` (rename or move, never over
anything, and undoable) of 2026-12-30.
`tests/tool-permissions.test.ts` checks that the registry and the permission map hold exactly the same names.

Permission levels: **1 safe** (34) read and report; **2 development** (39) create and change in the workspace;
**3 destructive** (9) ask the person first; **4 external** (3) ask the person first and leave the PC.
A tool missing from the map would count as level 3 (`permissionLevelOf`, "unknown tools are treated as
destructive"); none is missing. `run_command` is level 3 but skips the prompt while machine access is on
(`commandsArmed()`), and is refused outright on a scheduled (unattended) run.

Gating: `availableTools(armed, options)` offers everything unless an option is `false`; "always" tools are never
withheld. Only `run_command` needs machine access ("armed"). `requiredAction.ts` narrows the offer to one family
when a request plainly asks for it.

| # | Tool | Level | Confirm | Offered by | Handler delegates to | Arg validation | Tests mentioning it | Leaves the PC |
|---|---|---|---|---|---|---|---|---|
| 1 | search_memory | 1 | no | always | memoryRelevance.ts; with `category`, memoryByCategory.ts | yes | 10 | no |
| 2 | search_documents | 1 | no | always | memoryRelevance.ts (knowledge) | yes | 3 | no |
| 3 | search_conversation | 1 | no | always | memoryRelevance.ts (conversation) | yes | 2 | no |
| 4 | list_memories | 1 | no | always | context.memories; with `category`, memoryByCategory.ts | yes | 3 | no |
| 5 | list_documents | 1 | no | always | context.documents | n/a | 2 | no |
| 6 | read_document | 1 | no | always (not when `readers` false) | findDocument, contextBudget.ts | yes | 2 | no |
| 7 | list_files | 1 | no | always | workspace.ts | yes | 6 | no |
| 7a | git_status | 1 | no | git (asksAboutGit) | gitTools.ts | yes | 1 | no |
| 7b | git_log | 1 | no | git (asksAboutGit) | gitTools.ts | yes | 1 | no |
| 7c | git_diff | 1 | no | git (asksAboutGit) | gitTools.ts | yes | 1 | no |
| 7d | git_commit | 2 | no (never pushes; hooks not run) | git (asksAboutGit), writes | gitTools.ts | yes | 1 | no |
| 7e | git_branch | 2 | no (lists, creates, switches; never deletes or discards) | git (asksAboutGit), writes | gitTools.ts | yes | 1 | no |
| 7f | git_init | 2 | no (a folder already in a repository is left alone) | git (asksAboutGit), writes | gitTools.ts | yes | 1 | no |
| 7g | list_databases | 1 | no (also the saved MySQL/MariaDB servers, or the databases on one) | databases (asksAboutDatabases, a saved server named) | sqliteDatabases.ts, serverDatabases.ts | yes | 2 | a saved server only |
| 7h | describe_database | 1 | no (SQLite opened read-only in a child process with a time limit; a server through information_schema) | databases (asksAboutDatabases, a saved server named) | sqliteDatabases.ts, serverDatabases.ts | yes | 2 | a saved server only |
| 7i | query_database | 1 | no (read-only file, or START TRANSACTION READ ONLY on a server; one statement; 200 rows) | databases (asksAboutDatabases, a saved server named) | sqliteDatabases.ts, serverDatabases.ts | yes | 2 | a saved server only |
| 7j | change_database | 3 | yes (exact SQL shown; a yes replays it as shown; one transaction; an SQLite file is copied whole first, a server is not and the confirmation says so) | databases (asksAboutDatabases, a saved server named), writes, changes | sqliteDatabases.ts, serverDatabases.ts | yes | 3 | a saved server only |
| 8 | read_file | 1 | no | always (not when `readers` false) | workspace.ts, documentText.ts | yes | 23 | no |
| 9 | search_files | 1 | no | always | searchFiles (in file) | yes | 2 | no |
| 10 | calculate | 1 | no | arithmetic | arithmetic.ts | yes | 11 | no |
| 11 | current_datetime | 1 | no | time | context.now | n/a | 13 | no |
| 12 | days_between | 1 | no | dates | dateMath.ts | yes | 2 | no |
| 13 | shift_date | 1 | no | dates | dateMath.ts | yes | 2 | no |
| 14 | shift_time | 1 | no | clock | clockMath.ts | yes | 2 | no |
| 15 | plan_app | 1 | no | scaffolding | @ascend/shared planProject | yes | 4 | no |
| 16 | fetch_url | 1 | no | web | webFetch.ts (pinned fetch) | yes | 7 | **yes** |
| 17 | web_search | 1 | no | web | webSearch.ts (DuckDuckGo html) | yes | 3 | **yes** |
| 18 | list_schedules | 1 | no | always | scheduleStore.ts | n/a | 2 | no |
| 19 | list_tasks | 1 | no | tasks | todoTools.ts, taskListStore.ts | yes (toolArguments.ts) | 5 | no |
| 20 | list_events | 1 | no | calendar | calendarTools.ts, calendarStore.ts | yes (toolArguments.ts) | 3 | no |
| 21 | system_status | 1 | no | status | systemTelemetry.ts | yes (toolArguments.ts) | 3 | no |
| 22 | summarize_document | 1 | no | summaries | summarize.ts (local model) | yes | 2 | no |
| 23 | look_at_image | 1 | no | images | vision.ts (local picture model) | yes | 3 | no |
| 24 | stop_app | 1 | no | always | appRunner.ts | yes | 2 | no |
| 24b | audit_dependencies | 1 | no (runs `npm audit`, which runs none of the project's scripts and changes nothing; workspace projects only) | audit (`asksForDependencyAudit`) | dependencyAudit.ts | yes | 1 | **yes** (package names and versions, to the npm registry) |
| 25 | music_video_status | 1 | no | musicVideo | musicVideoJob.ts | n/a | 2 | no |
| 26 | remember | 2 | no | memory, writes | context.saveMemory | yes | 7 | no |
| 27 | pin_memory | 2 | no | writes | context.pinMemory | yes | 2 | no |
| 28 | write_document | 2 | no | documents, writes | context.saveDocument | yes | 7 | no |
| 29 | update_document | 2 | no | documents, writes | context.updateDocument | yes | 4 | no |
| 30 | make_document | 2 | no | fileMaking, changes, writes | documentMaker.ts | yes | 6 | no |
| 31 | make_spreadsheet | 2 | no | spreadsheets, changes, writes | spreadsheetMaker.ts | yes | 1 | no |
| 32 | make_presentation | 2 | no | presentations, changes, writes | presentationMaker.ts | yes | 1 | no |
| 33 | convert_media | 2 | no | media, changes, writes | mediaConverter.ts (ffmpeg) | yes | 3 | no |
| 34 | speak_to_file | 2 | no | speech, changes, writes | speechFileMaker.ts (Piper) | yes | 2 | no |
| 34a | make_picture | 2 | no | pictures, changes, writes | pictureMaker.ts (stable-diffusion.cpp `sd-cli`, an optional part for NVIDIA cards; the chat model is let go of first) | yes | 2 | no |
| 35 | transcribe_file | 2 | no | transcripts, changes, writes | fileTranscriber.ts (whisper) | yes | 2 | no |
| 36 | add_event | 2 | no | calendar, writes | calendarTools.ts, calendarStore.ts | yes | 3 | no |
| 37 | add_task | 2 | no | tasks, writes | todoTools.ts, taskListStore.ts | yes | 6 | no |
| 38 | complete_task | 2 | no | tasks, writes | shares remove_task's body | yes | 4 | no |
| 39 | add_schedule | 2 | no | schedules, writes | scheduleStore.ts, onceTime.ts, dayWords.ts | yes | 7 | no |
| 39b | change_schedule | 2 | no | schedules, writes; the only schedule tool offered when a request asks to change one (`asksToChangeASchedule`) | scheduleChange.ts, scheduleStore.ts `updateSchedule` | yes | 1 | no |
| 40 | write_file | 2 | no | files, changes, writes | workspace.ts | yes | 22 | no |
| 41 | edit_file | 2 | no | files, changes, writes | fileEdit.ts | yes | 13 | no |
| 41b | move_file | 2 | no | files, changes, writes; only when a file or folder is to be renamed or moved (`asksToMoveAFile`), and while a development task writes code | workspace.ts `moveFileAt` | yes | 2 | no |
| 42 | build_app | 2 | no | scaffolding, changes, writes | appAuthor.ts, buildVerification.ts | yes | 15 | no |
| 43 | change_app | 2 | no | changes, writes | amendProject, buildVerification.ts | yes | 2 | no |
| 44 | run_app | 2 | no | launch, changes | appRunner.ts | yes | 2 | no |
| 45 | make_video | 2 | no | video, changes, writes (not when a music video is wanted) | videoRender.ts | yes | 6 | no |
| 46 | make_music_video | 2 | no | musicVideo, changes, writes | musicVideoJob.ts | yes | 2 | no |
| 47 | render_mockup | 2 | no | render | renderMockup.ts | yes | 3 | no |
| 48 | forget | 3 | **yes** | writes | context.forgetMemory | yes | 10 | no |
| 49 | delete_document | 3 | **yes** | documents, writes | context.deleteDocument | yes | 3 | no |
| 50 | remove_task | 3 | **yes** | tasks, writes | todoTools.ts | yes | 4 | no |
| 51 | remove_event | 3 | **yes** | calendar, writes | calendarTools.ts | yes | 3 | no |
| 52b | run_tests | 3 | **yes** (shows the folder and the exact command), skipped while machine access is on; never on a scheduled run | tests (`asksToRunTests`) | testRunner.ts | yes | 2 | no (the project's own tests may) |
| 52 | run_command | 3 | yes, skipped while machine access is on | **armed only**, changes | commandRunner.ts | yes | 10 | possible (any command) |
| 53 | send_text | 4 | **yes** | messaging | messaging.ts | yes (messageProblem) | 4 | **yes** |
| 54 | send_email | 4 | **yes** | messaging | messaging.ts (SMTP, nodemailer) | yes (messageProblem) | 5 | **yes** |
| 55 | manage_contacts | 2 | no | business, writes (`wantsBusiness`) | businessTools.ts | yes | 1 | no |
| 56 | manage_invoices | 2 | no | business, writes | businessTools.ts | yes (every line, the tax, the dates) | 1 | no |
| 57 | manage_ledger | 2 | no | business, writes | businessTools.ts | yes | 1 | no |
| 58 | track_time | 2 | no | business, writes | businessTools.ts | yes | 1 | no |
| 59 | remove_business_record | 3 | **yes** | business, writes | businessTools.ts | yes | 2 | no |
| 60 | edit_image | 2 | no | pictureEdits, changes, writes (`wantsImageEdited`) | imageEditor.ts (ffmpeg) | yes (every size, turn, shape, format; read back and checked) | 1 | no |
| 61 | manage_goals | 2 | no | growth, writes (`wantsGrowth`) | growthTools.ts | yes (dates, percent, which milestone) | 1 | no |
| 62 | study_cards | 2 | no | growth, writes | growthTools.ts | yes (the schedule is checked by hand in the tests) | 1 | no |
| 63 | career_log | 2 | no | growth, writes | growthTools.ts | yes | 1 | no |
| 64 | remove_growth_record | 3 | **yes** | growth, writes | growthTools.ts | yes | 2 | no |
| 65 | game_project | 2 | no | gameDev, writes (`wantsGameDev`; a plain ask for the design document or a project forces it, `asksForGameFiles`) | gameDevTools.ts, gameDev.ts | yes (real files in a temp folder: the record, the design document never over the person's own, a Godot project that is checked, steps done only when their file is there) | 1 | no |
| 66 | project_notes | 2 | no | projectNotes, writes (`wantsProjectNotes`; forces the tool ahead of the to-do family) | projectRecordTools.ts, projectRecord.ts | yes (real files in a temp workspace: lines numbered across the record, never repeated, finish moves to done, an unclear word asks, a bad folder makes nothing, recalled with the request) | 1 | no |
| 67 | package_project | 2 | no | packaging (`wantsProjectPackaged`; forces the tool for "zip up my app") | packageProject.ts | yes (real files in a temp workspace: the standard CRC32, secrets and rebuilt folders left out and named, never over an earlier zip, a damaged zip is refused, links not followed, too many files refused, read back by Python's zipfile and Expand-Archive once) | 1 | no |
| 68 | git_push | 4 | yes (held for a yes that names the remote, its address with any login stripped, the branch and the commit count; never forced; never in a scheduled run) | git, `asksToPush` (forces the tool for "push my changes to GitHub") | gitPush.ts, gitTools.ts | yes (real repositories with a bare repository as the remote: held without a yes, pushed with one and the remote asked afterwards, never forced when the remote moved, no remote / detached HEAD / credential helper / ssh command / ext:: refused and nothing held, login never shown, unreachable remote and no sign-in fail plainly, scheduled run refused) | 1 | no |
| 69 | unreal_inspect | 1 | no | unrealRead (`wantsUnrealRead`; forces the tool, and the scope the question asks for) | unrealInspectionQueue.ts, the AETHQORIN Bridge plugin in `integrations/unreal/` | yes (scope from a fixed list, query up to 500 characters) | yes (the queue, the bridge routes and their key, the connection check, the loop with a stand-in model); not yet run against an editor | no (the editor on this PC) |
| 70 | inspect_project | 1 | no | inspection (`wantsProjectInspected`; forces the tool for "how do I build shop-app") | projectDetect.ts | yes (real folders in a temp workspace) | yes (kinds, commands only when declared, a secret file never read, a folder that is not there) | no |

"Tests mentioning it" counts files under `apps/api/tests` that name the tool; it says the tool is exercised, not
that every branch is. Four tools reach the internet by design (`fetch_url`, `web_search`, `git_push` to the remote the person set up, the two senders through
the person's own SMTP/text account); the model downloads in Settings do too. Everything else stays on the PC.

## Rules the loop applies on top

- **Once per turn** (`agentLoop.ts` `oncePerTurn`): add_schedule, change_schedule, git_commit, build_app, change_app, make_video,
  make_music_video, render_mockup.
- **Counted as a change** (`mutatingTools`, used to catch a reply that claims work it did not do): every level-2
  and level-3 tool except `edit_file` (left out on purpose; see `toolPermissions.ts` ~177) and `run_command`.
- **One family when plainly asked** (`requiredAction.ts`): tasks, calendar, schedules, transcripts, audio files,
  media conversion, made files, a change to a database; the general writers are withheld for that turn; a reply with none run is not
  allowed to say it was done; a plain list question is read for the model (`readInstead`).
- **Confirmation flow**: the gate in `runToolUncounted` refuses a level-3/4 call with `needsConfirmation`; the
  orchestrator holds it as `pendingConfirmation`; the next "yes" in that session runs it once (`confirmedActions`).

## Found while auditing (tracked in KNOWN_ISSUES.md)

- Fixed 2026-12-02 (KNOWN_ISSUES #18, #25): `run_script`, which is not a tool, is no longer named; the
  level-3 comment lists all five; `system_status`, `list_tasks` and `list_events` check their arguments.
- `complete_task` has no body of its own and falls through into `remove_task`'s (intended, one handler for both).
- Thin test coverage, counted again 2026-12-06: the six git tools, change_schedule, make_spreadsheet and
  make_presentation are each named by one test file, one written for them (`git-tools`, `schedule-change`,
  `make-spreadsheet-tool`, `make-presentation-tool`). list_memories, list_documents,
  pin_memory, shift_time, music_video_status and change_app, thin on 2026-11-29, are now also run through the
  agent loop (`tests/thin-tools-agent.test.ts`).

## Not tools (asked for, absent)

GitHub (pull requests and issues need a token or account; pushing is `git_push`), Postgres and other database servers (the database
tools reach SQLite files and MySQL/MariaDB servers), deployment and health checks,
project management, test generation, dependency auditing, code-quality analysis: none exists as a tool.
`run_command` can run `gh`, `npm audit` and the like when machine access is on, which is how such work happens
today, without the structure, verification or audit a dedicated tool would give. See ROADMAP.md.

Asked for on 2026-11-29 and built since: git (`git_status` to `git_init`), running a project's tests
(`run_tests`), picture making (`make_picture`), and a per-model record (not a tool: the System screen and
`/v1/metrics`).
