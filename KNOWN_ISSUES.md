# Known issues

What is broken, incomplete, unverified or decided-against, as of the audit of 2026-11-29. Each line says
which it is, with its source. Fixing one moves it to CHANGELOG.md; deciding one moves it to DECISIONS.md.
Severity: **S1** people lose the product or data; **S2** a feature does not do what it says; **S3** rough edge;
**S4** housekeeping.

## S1 - affects every installed copy

| # | Status | Issue | Source |
|---|---|---|---|
| 1 | BROKEN until reinstalled | Copies on 0.1.10 and 0.1.11 cannot reach their own API (cross-site refusal) and cannot see 0.1.12; they have to install 0.1.12 by hand from the release page. The owner's PC is on 0.1.12. Nobody else is known to be on those versions. | docs/21 "The installed app could not reach its own service"; #162 |

## S2 - a feature that does not do what it says

| # | Status | Issue | Source |
|---|---|---|---|
| 2 | UNVERIFIED | Task-to-model routing (#163) has not run on the graphics card with several models installed; proven with a fake engine only. | docs/21 "The right model for the task" |
| 3 | INCOMPLETE | The 7B coder model answers in words instead of calling a tool in a third of requests even when only the right tools are offered (15/21 on 2026-11-16). The honest "That did not get done" reply shows; the work does not happen. The 4B picture model does 20/21. | docs/21, run of 2026-11-16 |
| 4 | INCOMPLETE | Hands-free voice (microphone, voice activity) has never been tested against real hardware. | docs/21 Task 4 |
| 5 | UNVERIFIED | Transcription not tried on a long recording or a real microphone. | docs/27 l.305 |
| 6 | INCOMPLETE | `generate-image` automation node is permanently disabled ("needs a provider credential"); there is no local image generation anywhere. Owner chose on 2026-11-16 that picture making should be included for everyone; no engine or model has been chosen. | packages/shared/src/automation.ts:72; DECISIONS #15 |
| 7 | INCOMPLETE | Several models on one task (plan with one, execute with another) is not built; one card, one model at a time. | docs/21 |
| 8 | INCOMPLETE | No per-model statistics: metrics count per tool and stage, nothing is labelled by model, so "monitor model performance" has no data. | metrics.ts, toolUsage.ts |
| 9 | INCOMPLETE | Accounts on a shared copy: no email verification, no password reset, no invitations, no usage limits; an administrator cannot issue a reset or an invitation. | docs/28 "Not built yet" |
| 10 | BY DESIGN, OPEN | Machine access is on by default, so `run_command` runs without a confirmation and `fetch_url`/`web_search` text can steer the assistant into it. The security review lists it as the owner's decision. | docs/25 l.78-106; DECISIONS #7 |
| 11 | OPEN | A required update restarts the app on a two-minute countdown with no postpone. | docs/29 R9 (M9) |

## S3 - rough edges

| # | Status | Issue | Source |
|---|---|---|---|
| 12 | OPEN | The About section shows three version numbers; a legal text opened from Settings shows `legal%2Fprivacy` in the address. | docs/21 QA pass |
| 13 | OPEN | The installed icon still reads "Ascend AI"; the background picture and logo carry AI-generator metadata. | docs/29 R19 |
| 14 | OPEN | No LICENSE file in the repository; no third-party notices file in the installer; llama.cpp, the CUDA runtime and eSpeak NG are missing from the install records; the ffmpeg build is GPL. | docs/29 R8, R19; legal/services.ts:83 |
| 15 | OPEN | The installer is not code-signed (SmartScreen warns). A certificate is a purchase: the owner's call. | docs/25 l.89 |
| 16 | OPEN | The engine key is passed on the command line and written to the pid file. | docs/25 F21 |
| 17 | OPEN | A deleted memory's text stays in the "forgotten" note; a licence payload holds the buyer's email. | docs/29 R7 |
| 18 | OPEN | `system_status` does not validate its `drive` argument; `list_events` and `list_tasks` validate only partially. | TOOL_INVENTORY.md |
| 19 | OPEN | Four voices of five and two models are not cleared for commercial use (Ryan non-commercial, Alan all rights reserved, Jarvis fan-made); the app downloads them from their makers and shows each licence. Owner's decision pending. | docs/23 l.176-196 |
| 20 | OPEN | No pass with a real screen reader; no light theme. | docs/29 l.98 |

## S4 - housekeeping and stale text

| # | Status | Issue | Source |
|---|---|---|---|
| 21 | STALE | `README.md` is titled "Vexora AI", still describes the professional-advice caveat (removed in #154) and lists Email and Browser as not built (both exist). | README.md |
| 22 | STALE | docs/01-12 describe the August 2026 "Ascend AI" cloud/investor vision (hybrid compute, billing, multi-tenant, a nine-person team), which contradicts the product's hard constraints. docs/04 withdrew three epics; the rest have no status. | docs/01-12 |
| 23 | STALE | docs/21 says "expect ~2,429 tests" (about 3,600 `test(` calls today); docs/29 says thirteen business facts are unset (the code has 12); docs/20 predates llama.cpp. | docs/20, 21, 29 |
| 24 | STALE | Three product names in the tree: Vexora (README, docs/13, Launch-Vexora.bat), AETHQORIN (product), Ascend (`@ascend/*` package names, installed icon). Root `package.json` is 0.1.3 while the product is 0.1.12. | repo |
| 25 | STALE | `machineChangingTools` names `run_script`, which is not a tool; `toolPermissions.ts`'s header comment names only forget and delete_document as unrecoverable (five tools are level 3). | agentTools.ts:1435; toolPermissions.ts:32 |
| 26 | OPEN | Only `apps/trhai-web` has a linter; the API, desktop and shared workspaces echo "No linter configured yet". | package.json scripts |
| 27 | OPEN | `apps/web` (the superseded Vite client) is still a workspace; `localCalendar.ts` and part of `knowledgeImport.ts` have no consumer. Owner's decision whether they go. | docs/21 Task 3-4 |
| 28 | OPEN | The graphics-card battery (`gpu-eval.mjs`), the release check and the installed-window reader live in a session scratchpad, not in the repo. | TESTING.md |
| 29 | OPEN | The main checkout `D:\trhai` is on a commit from 2026-10-06; its Desktop shortcut "VEXORA" starts that old stack on ports 4000/3210/4040 and clashes with the installed app. Work happens in the worktree. | this audit |

## The rename (2026-11-29)

| # | Status | Issue | Source |
|---|---|---|---|
| 33 | FIXED 2026-11-29 | The product is AETHQORIN (DECISIONS #17); the prompts, screens, legal texts, release notes and these documents now say so (P8-5). docs/13-29 keep the old name as history. The installed program's identity is #34. | TASKS P8-5 |
| 34 | OPEN | The installer, its folder (`Programs\trh-ai`), the appId and the release file names keep the TRH AI identity on purpose until an update from a 0.1.12 copy to the renamed build has been tested (P8-6). | DECISIONS #17 |

## The stale installer (2026-12-02)

| # | Status | Issue | Source |
|---|---|---|---|
| 35 | FIXED 2026-12-02 | An installer named "AETHQORIN 0.1.13" was built in the main checkout, which was 69 commits behind master (October code, Electron 37, its own appId `com.trh.ascend.desktop`). It crashed at start ("Named export 'autoUpdater' not found") and installing it removed the working 0.1.12. The owner's data was untouched. Fixed by installing a build of the current branch (`D:TRHAI-Installerlocal-builds`), moving the main checkout to the current code (its work is on `backup/uncommitted-2026-11-29` and `backup/uncommitted-2026-12-02`), and `package-win.ps1` now refuses a checkout that does not contain origin/master (AGENTS.md rule 9). | this incident |
| 36 | OPEN | The broken "AETHQORIN 0.1.13" install is still on the owner's PC beside the working one, with its own desktop shortcut that crashes. Removing it is the owner's call. | this incident |
| 37 | FIXED 2026-12-02 | An installed copy wrote "fatal: not a git repository" to its log five times at every start (build info asks git; stderr was inherited). | `buildInfo.ts` |

## The busy graphics card (2026-12-02)

| # | Status | Issue | Source |
|---|---|---|---|
| 38 | FIXED 2026-12-02 | With OBS open, qwen2.5-coder 7B took about seven minutes to read a 2,048-token prompt (it reads over 3,000 tokens a second on that card). The turn ran out its whole three minutes, the reply said only "the local model did not manage to carry it out", and the engine held the card for four more minutes after it was stopped. Now: a model on a card that has not written a word in a minute (plus a second per 200 prompt tokens) is given up on, one small model gets the turn, new requests go to a small model first for ten minutes, the reply says the card is busy and to close the other program, the engine reads 512 tokens at a time so a stop lands quickly, and it runs below normal priority. Why the card crawled (memory spilled to the PC, or OBS taking the card's time) was not measured: that needs a run on the card with OBS open (ask first). | `modelRouting.ts`, `agentLoop.ts`, `orchestrator.ts`, `modelEngine.ts` |
| 39 | FIXED 2026-12-02 | The core and the particle field drew 30 frames a second while the window sat behind another program, on the card a game or OBS was using. They now draw 10 while the window is not in front. | `frameRate.ts` |

## A copy that needs an account (2026-12-02)

| # | Status | Issue | Source |
|---|---|---|---|
| 40 | FIXED 2026-12-02 | On a copy run with `TRHAI_AUTHORITY=on` (the owner's), three things were refused for want of the account: "Continue without an account" was offered and led to an app that refused everything; the microphone's and the speaker's requests were plain `fetch()` calls without the token, so voice in and spoken replies failed every time; and music videos, thumbnails and file previews are `<img>`/`<video>`/`<audio>` addresses, which send no headers. Fixed with `signInRequired` in build-info, `requestHeaders()` on the voice calls (a test now reads every call to the service), and a media pass (`mediaTicket.ts`) good only for `GET /v1/files/raw`. | `access.ts`, `useSpeech.ts`, `useMicrophone.ts`, `mediaPass.ts` |

## Not issues (checked)

- No TODO/FIXME/XXX/HACK markers in `apps/` or `packages/` source.
- No test is skipped or marked flaky today; two historical flakes were fixed. Under heavy load the `build_app`
  self-check and the x264 render have failed once each and passed alone.
- All 54 tools have a definition, a handler and a permission level; none would fall to the "unknown is destructive"
  default.

## Added from the architecture audit (2026-11-29)

| # | Status | Issue | Source |
|---|---|---|---|
| 30 | STALE | `toolPermissions.ts:26` says machine access is off by default and `tests/setup/isolate-state.ts` says "access starts off"; `commandRunner.ts:132` makes it on unless `TRHAI_MACHINE_ACCESS=off`. The test isolation should set it off explicitly. | commandRunner.ts, toolPermissions.ts |
| 31 | S4 | Piper and whisper default to `~/Vexora/piper` and `~/Vexora/whisper` (an old name) rather than the runtime folder; Settings installs them to the runtime folder, so the default only matters for a checkout. | piperSpeech.ts:88, whisperTranscribe.ts:41 |
| 32 | S4 | The trial-start marker and `required-setup.json` are plain files; everything else is encrypted. Neither holds personal data. | licensing.ts:106, requiredSetup.ts:78 |
