# Tasks

The actionable list, with status. Statuses: NOT STARTED, IN PROGRESS, BLOCKED, NEEDS REVIEW, TESTING,
COMPLETED, FAILED. Every task has an acceptance test; a task without one is not ready to start. Phases are
ROADMAP.md's. Who: **Claude** plans, audits and reviews; **VS Code** implements and tests; **Owner** decides.
Keep COMPLETED tasks for one release, then drop them (CHANGELOG.md keeps the record).

## Phase 1 - audit and shared truth

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P1-1 | Audit all tools, architecture, gaps; write the nine shared documents | COMPLETED (the nine files; brought back in line with the code on 2026-12-06, when they said 54 tools and the code had 63; `tests/tool-inventory-doc.test.ts` now fails when a tool has no row, a row has the wrong level or a document gives another count) | Nine files at the repo root, each true to the code on the day; PROJECT_STATUS names what is operational, partial, broken, unfinished | Claude |
| P1-2 | Fix the stale README (name, caveat line, "not built" list) | COMPLETED (#172, #173: README says AETHQORIN) | README says AETHQORIN; its tables match TOOL_INVENTORY and PROJECT_STATUS | VS Code |
| P1-3 | Mark docs/01-12 as the August 2026 vision (a one-line banner each) so nobody builds from them | COMPLETED (banner on docs/01-08, 11, 12; the two CSV imports cannot carry one) | Banner at the top of each; ARCHITECTURE.md is the current reference | VS Code |
| P1-4 | Move the graphics-card battery, the release check and the installed-window reader into `scripts/` | COMPLETED (`scripts/verify/`: gpu-eval, release:check, verify:window; TESTING.md) | `npm run gpu-eval -- <model>`, `npm run release:check -- vX`, documented in TESTING.md; nothing writes outside its own folders (TRHAI_MACHINE_ACCESS=off) | VS Code |

## Phase 2 - central orchestration (what exists first, then what is missing)

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P2-1 | Document the request path as it is (deterministic composer, intents, agent loop, requiredAction, routing) in ARCHITECTURE.md | COMPLETED (ARCHITECTURE.md, "One request, start to finish": steps 1 to 14 and 7a, with the hand-on, the ask-again after a decline, loading and the per-model record) | A reader can follow POST /v1/assist to a reply in 15 steps | Claude |
| P2-2 | Multi-step plans: a request that asks for several things in order is split into steps (`workPlan.ts`), each run as its own turn through the ordinary path with the steps before it in the conversation, each checked, the plan stopped at the first step that did not happen, the rest resumable with "continue", and a report of done / not done / not started | TESTING (a step's file is looked for on disk before the step is called done, `stepWorld.ts`, `tests/step-world.test.ts`, 2026-12-06) | Fake-engine tests pass (`work-plan.test.ts`); owed: a real run on the card with the 4B model on three-step requests | Claude built the first cut and the file check; since 2026-12-09 a task, calendar event or schedule a step's tool reported adding is looked for in its list too (`goneAfterStep`); still open: checking per step that a built app answers |
| P2-3 | Per-model statistics (answers, failures, tokens/s, loads) exported with the existing metrics and shown in Settings | COMPLETED (#180 and the load counts after it: answers, timeouts, failures, first-word time, writing speed (characters a second, not tokens), tool calls, declines and loads per model; in `/v1/metrics` under a model label (`trhai_model_calls_total`, `trhai_model_first_word_ms`, `trhai_model_declines_total`, `trhai_model_loads_total`, `trhai_model_load_ms`) and at `/v1/models/usage`; shown on the System screen, not Settings) | `/v1/metrics` carries a model label; Settings shows the table; tests | VS Code |
| P2-4 | Routing proven on the card with several models installed; then 0.1.13 | BLOCKED (owner's go; OBS closed) | 21-request battery per model, numbers in docs/21; release note | Claude |

## Phase 3 - memory and context

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P3-1 | Memory categories and project tags (personal, business, TRH Development, Retreats Community, Nexus Forge, AETHQORIN, Free City RP, Ruin Gate Studios, active projects, technical configuration, decisions) with a filter in the Memory view | DONE 2026-12-06 (`memoryCategories.ts`, the store's `listFiledMemories`/`setMemoryCategory`/`addMemoryCategory`, the Memory screen's filter and Categories panel; tests/memory-categories.test.ts). Three categories come with the app (Personal, Business, Technical configuration); every other one, a project for instance, is the person's own, made on the Memory screen - no one's project names are built in. Decisions are already a kind. The assistant's memory tools narrow too since 2026-12-09: `search_memory` and `list_memories` take an optional `category` (memoryByCategory.ts, tests/memory-by-category.test.ts); before that, narrowing by category was on the Memory screen | A memory carries a category; search can be narrowed; migration keeps old memories | Claude |
| P3-2 | Proposed memories: the assistant proposes what to keep from a conversation; the person accepts or declines | DROPPED | The owner, 2026-12-08: "it should save everything they ask to do and remember everything". Nothing waits for a yes before it is kept; what a store can no longer hold is archived, never dropped | - |
| P3-3 | Conflicting or outdated memories flagged when a new one contradicts an old one | DONE (conflictingMemories + resolveMemoryConflict; tests/memory-conflicts.test.ts) | The newer one asks which to keep; test | VS Code |
| P3-4 | Project-aware recall: when a request is about one of the person's projects (a category of their own that it names, or the workspace project the conversation is in), what is known about that project goes to the model with the question | DONE 2026-12-09 (`projectRecall.ts`: up to 5 memories, pinned then newest, the archive last; the reply's label says "Recalled N memories about X"; tests/project-recall.test.ts, tests/project-recall-route.test.ts) | A request naming "Free City RP" sends the memories filed under it, and none about anything else; test | Claude |

## Phase 4 - development workflows

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P4-1 | Git tools: `git_status`, `git_log`, `git_diff` (safe), `git_commit`, `git_branch` (development), nothing that force-pushes or resets without confirmation | DONE (gitTools.ts, tests/git-tools.test.ts) | Tools in TOOL_INVENTORY with levels; refuse outside a repository; tests with a temp repo | VS Code |
| P4-2 | `run_tests` tool that runs a project's own test command and reports pass/fail counts, not exit codes alone | DONE | npm test, node --test and pytest found and run; counts read from node, Jest, Vitest, Mocha, pytest and smoke.js; level 3, shown and approved first (tests/run-tests.test.ts) | VS Code |
| P4-3 | Backups before an edit outside the workspace: `edit_file`/`write_file` keep a `.bak` or a git stash note when the target is not under version control | DONE (fileBackups.ts: every overwrite outside the workspace, in the data folder rather than a .bak beside the file; tests/file-backups.test.ts) | Test proves the backup exists and the original is restorable | VS Code |
| P4-4 | Database tools (SQLite/MariaDB discovery, schema read, read-only query; writes level 3) | DONE 2026-12-07: SQLite files and MySQL/MariaDB servers (Settings > Databases): list, describe, read-only query, change only after a yes to the exact SQL, in one transaction (an SQLite file copied whole first) | Owner chose the scope 2026-12-07: "the best" (SQLite and MariaDB/MySQL; reads free, every change shown and run only after a yes); owner OK'd the mysql2 driver the same day | Claude |

## Phase 5 - automation

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P5-1 | Schedules get an execution history view and error reporting in the Tasks screen | COMPLETED (each schedule's run log in Tasks, newest first, `/v1/schedules/:id/runs`; a run the assistant could not do is logged as Failed, with the reason; tests: API task-center, schedule-once, schedule-failed-runs, and web task-center for how each line reads) | Last five runs with status visible; test | VS Code |
| P5-2 | Edit and disable a schedule from the chat (`change_schedule`, `pause_schedule`) | DONE | Pause/resume/cancel were already answered in chat; changing the time, days, words or name is `resolveChangeSchedule` + the `change_schedule` tool (tests/schedule-change.test.ts) | VS Code |

## Phase 6 - security

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P6-1 | Owner decides: machine access default on, or off with a one-click grant | BLOCKED (owner) | DECISIONS.md updated; code follows | Owner |
| P6-2 | Engine key off the command line and out of the pid file | COMPLETED (#174: `--api-key-file`; the pid file holds only the two process ids; a pid file left by an older copy may still hold its key) | Key passed through environment or a file with tight permissions; test | VS Code |
| P6-3 | Audit log view: a page that lists tool runs, confirmations and refusals with time, from the existing records | DONE (Settings, Activity: `activityRecord.ts`, `/v1/activity`; no arguments or results kept) | Settings shows it; no secrets in it; test | VS Code |
| P6-4 | A postpone on the required-update countdown (once, 30 minutes) | COMPLETED (#179: 30 minutes, up to four times; web required-update tests) | Test in the web suite | VS Code |

## Phase 7 - testing

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P7-1 | A linter for the API, desktop and shared workspaces (the same eslint config as trhai-web) | COMPLETED (api, desktop and shared run eslint with the trhai-web config; `npm run lint` covers all four) | `npm run lint` covers all; CI green | VS Code |
| P7-2 | One real-stack smoke that drives the installed build's window (the DevTools reader) in CI or as a release gate | COMPLETED 2026-12-06 (two checks. The services: CI bundles the API and starts it and the standalone web server as the desktop shell does, `npm run verify:bundle`. The program itself: a second CI job builds the installer and starts the unpacked app, which must start its own services, open its window, reach the API from inside the window, leave the start-up screen and stop its services on close, `npm run verify:packaged`; the Release workflow runs the same check before it publishes. The Setup file: installed over the published release on GitHub's build machine, and the installed program started, `npm run verify:setup`, in the same two places. The update: an installed copy takes one through its own updater from a folder served on the build machine, `npm run verify:update`, in the same two places. A required update is taken with nothing asked, from a release page served the same way. Not covered: the published files themselves and one real copy taking the real release, both checked by hand after a release) | The 0.1.10 lock-out would be caught | VS Code |
| P7-3 | Thin-coverage tools get tests: change_app, make_spreadsheet, make_presentation, search_files, shift_time, pin_memory, music_video_status, list_memories, list_documents, search_conversation | COMPLETED (make_spreadsheet, make_presentation, search_files, search_conversation already had a loop test; tests/thin-tools-agent.test.ts runs the other six through the loop; #195 added stand-in checks to make_spreadsheet) | Each named by at least two test files, one of them through the agent loop | VS Code |

## Phase 8a - the rename to AETHQORIN (DECISIONS #17)

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P8-5 | Sweep the visible name: prompts ("You are TRH AI" in `agentLoop.ts`/`localModel.ts`, `inOwnName`), the window title, Settings and screens still saying TRH AI, release notes going forward, the nine root documents, docs/13-29 headings, the legal texts' product name (`legalFacts`/`legal/*`) - all from `PUBLIC_BRAND.name`, never a second hard-coded string | DONE 2026-11-29 (the sweep PR): prompts, `inOwnName`, document metadata, the export, the legal facts and the required-update line read `PUBLIC_BRAND.name`; the rest is plain text; docs/13-29 keep their history and still say TRH AI | `grep -rn "TRH AI" apps packages --include=*.ts --include=*.tsx` finds only the installer identity and history; tests updated; the installed app shows AETHQORIN on every screen | VS Code |
| P8-6 | Installer identity: decide and test the move of productName/appId/file names, with a real update from a 0.1.12 copy on this PC, before any release carries it | BLOCKED (owner + update test) | An installed 0.1.12 copy (TRH AI identity) updates to the renamed build and keeps its data | Claude plans, owner decides |
| P8-7 | Brand assets: the transparent logo for `/brand/aethqorin-logo.svg` (slot reserved in `publicBrand.ts`), icon, loading shell, installer graphics | BLOCKED (owner supplies the logo) | Assets in `apps/trhai-web/public/brand` and the desktop icon; no stretched or inferred logo | owner + VS Code |

## Briefs for VS Code (next three, in order)

**VS-1 (P2-3) Per-model statistics.**
*Objective:* every reply records which model answered, how long it took, tokens per second if the
engine reports it, and whether it failed or fell back; Settings shows a table per model.
*Current problem:* `metrics.ts` and `toolUsage.ts` count per tool and stage only; nothing is labelled
by model, so routing (`modelRouting.ts`) cannot be judged.
*Files:* `apps/api/src/services/metrics.ts`, `orchestrator.ts` (`answerWithLocalModel`, where `candidates`
are tried and `result.model` is known), a new `modelStats.ts` (encrypted JSON store like `toolUsage.ts`),
a route `GET /v1/models/stats` in `server.ts`, a panel in `apps/trhai-web/src/os/views` Settings (Engine
and models). *Requirements:* no secrets, no request text; counts and timings only; survives restart.
*Acceptance:* a fake-engine test that answers twice records 2 answers for that model with durations;
the route returns them; the panel renders them; `npm test`, typecheck, build green. *Risks:* none to
behaviour; keep the store small (cap rows).

**VS-2 (P7-3) Tests for the thinly covered tools.**
*Objective:* change_app, make_spreadsheet, make_presentation, search_files, shift_time, pin_memory,
music_video_status, list_memories, list_documents, search_conversation each exercised through the
agent loop with the fake engine (a scripted tool call, then the real handler) and asserted by effect.
*Files:* `apps/api/tests/*.test.ts` (new files per tool or one `thin-tools.test.ts`), helpers in
`tests/helpers`. *Acceptance:* each tool named by at least two test files; the suite stays green.
*Risks:* make_* tools need their makers' fixtures; follow `make-document-tool.test.ts`.

**VS-3 (P5-1) Schedule history on the Tasks screen.**
*Objective:* each schedule shows its last five runs (time, status, what it said) and its last error;
a failed run is visible without opening logs. *Current problem:* `scheduleStore.ts` records runs
(`recordRun`, `listScheduleRuns`) but the screen does not show them. *Files:* `apps/api/src/server.ts`
(`GET /v1/schedules` or a `/v1/schedules/:id/runs` route), `apps/trhai-web/src/os/views` (the Tasks
screen's schedule list). *Acceptance:* an API test for the route; a web test for the rendering helper;
a run recorded by `tick()` in a test appears in the route's answer. *Risks:* none; read-only.

## Phase 8 - release and owner decisions

| ID | Task | Status | Acceptance | Who |
|---|---|---|---|---|
| P8-1 | Write the answered legal facts into `legalFacts.ts` (age 18, business use allowed, copies allowed); lawyer review still owed | DONE 2026-11-29 (the sweep PR): `minimumAge: 18`, Terms section 3 says business use and passing copies on are allowed; the sign-up form now has the age box; texts at version 2026-11-29 | Texts regenerated; shared tests pass | VS Code |
| P8-2 | Picture making: choose an engine (stable-diffusion.cpp or similar) and a model within the download budget; owner approved "for everyone" | COMPLETED (owner approved the engine and model 2026-12-03: stable-diffusion.cpp with Z-Image Turbo, an optional part for NVIDIA cards, about 23 seconds a picture on an 8 GB card; `make_picture` #178, in automations #184; AMD and Intel cards not offered it, KNOWN_ISSUES #6) | A plan with sizes and speed on an 8 GB card | Claude |
| P8-3 | Voice licences (Ryan, Alan, Jarvis), who already paid, LICENSE and notices files, code signing | BLOCKED (owner) | Decisions recorded | Owner |
| P8-4 | Decide the fate of `apps/web`, `localCalendar.ts`, the unused import helpers | BLOCKED (owner) | Removed or wired in | Owner |
