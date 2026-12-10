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
| 3 | PARTLY FIXED (2026-12-03) | The 7B coder model answers in words instead of calling a tool in a third of requests even when only the right tools are offered (15/21 on 2026-11-16). Now, when a model is told to act, reminded once and still calls no tool, the request is given to the next installed model for the task once (the 4B model did 20/21) before the honest "That did not get done" reply. Still open: proven with a stand-in engine only, not yet on the card; with one model installed nothing changes. | docs/21, run of 2026-11-16; orchestrator.ts, tests/hand-on-not-done.test.ts |
| 4 | INCOMPLETE | Hands-free voice (microphone, voice activity) has never been tested against real hardware. | docs/21 Task 4 |
| 5 | UNVERIFIED | Transcription not tried on a long recording or a real microphone. | docs/27 l.305 |
| 6 | PARTLY FIXED (2026-12-03) | Chat makes pictures on this PC: the make_picture tool runs stable-diffusion.cpp with Z-Image Turbo (Pictures, in Settings, Engine and models; NVIDIA cards only, about 23 seconds a picture on an 8 GB card). The automation step GENERATE IMAGE runs too, from the Automation window and from schedules, through the same make_picture tool (2026-12-03). Still open: AMD/Intel cards are not offered it (only the CUDA build was proven). | apps/api/src/services/pictureMaker.ts, flowPicture.ts; DECISIONS #15 |
| 7 | INCOMPLETE | Several models on one task (plan with one, execute with another) is not built; one card, one model at a time. | docs/21 |
| 8 | FIXED 2026-12-03 | No per-model statistics. Each model's record is now kept on disk (`model-usage.json`, counts and times only): answered, cut off, no reply, refused, stopped, declined, its tool calls, median first word and writing speed. Shown on System, "How each model has done"; `GET /v1/models/usage`; Prometheus `trhai_model_calls_total{model,outcome}`. Since 2026-12-06 also how often each model is loaded and how long a load takes (`trhai_model_loads_total`, `trhai_model_load_ms`). | apps/api/src/services/modelUsage.ts |
| 9 | PARTLY FIXED (2026-12-03) | Accounts on a shared copy. Fixed: an owner or administrator gives someone locked out a one-time reset code (People and access, "Give a reset code"; works once, for a day, entered where a recovery code goes), and makes invitations - a one-time code for one address or anyone, a week, once - which can be withdrawn; the owner can make sign-up invitation-only. Still not built: email verification, sending anything by email, usage limits. | docs/28 "People and access", "Not built yet"; accessRoutes.ts, invitations.ts |
| 10 | BY DESIGN, OPEN | Machine access is on by default, so `run_command` runs without a confirmation and `fetch_url`/`web_search` text can steer the assistant into it. The security review lists it as the owner's decision. | docs/25 l.78-106; DECISIONS #7 |
| 11 | FIXED 2026-12-03 | A required update restarted the app on a two-minute countdown with no postpone. *Postpone 30 minutes* now puts it off, up to four times (two hours); the desktop shell's own restart moves with it. | docs/24; lib/requiredUpdate.ts restartPlan; apps/desktop updater.ts |

## S3 - rough edges

| # | Status | Issue | Source |
|---|---|---|---|
| 12 | FIXED 2026-12-02 | The About section showed three version numbers; a legal text opened from Settings showed `legal%2Fprivacy` in the address. About now shows the app's one version (the service and interface are listed only when they differ, which is a copy running from source) and hides an empty Build line; an address encodes each part on its own, so a slash stays a slash. | `settings.ts` `aboutVersion`, `views.ts` `hashFor` |
| 13 | OPEN | The installed icon still reads "Ascend AI"; the background picture and logo carry AI-generator metadata. | docs/29 R19 |
| 14 | PART FIXED 2026-12-03 | No LICENSE file in the repository; no third-party notices file in the installer; the ffmpeg build is GPL. Fixed: llama.cpp (MIT), the NVIDIA CUDA runtime and eSpeak NG (GPL 3, inside Piper) are in the install records and on the install screen (#174); the installer carries `resources/THIRD-PARTY-NOTICES.txt`, every package the app ships (163 at 2026-12-03: the bundled service, the screens with what next carries compiled, the desktop shell) with its version, licence and licence text, written at packaging by `scripts/third-party-notices.mjs`. Left: the LICENSE (which licence is the owner's), and the GPL and LGPL questions (a lawyer's). | docs/29 R8, R19; legal/services.ts |
| 15 | OPEN | The installer is not code-signed (SmartScreen warns). A certificate is a purchase: the owner's call. | docs/25 l.89 |
| 16 | FIXED 2026-12-03 | The engine key was passed on the command line (shown to every program that lists processes, and passed on to each model the engine starts) and written to the pid file. It is now handed over in `engine.key` with `--api-key-file` (supported by the bundled b11366), and the pid file holds only process ids; a copy that finds an engine an older copy started reads its key from the pid file as before. Tested with a stand-in engine; not yet seen with the real engine loading a model (needs the card, so not while OBS is open). | modelEngine.ts, engineKey.ts |
| 17 | PART FIXED 2026-12-02 | A deleted memory's text stayed in the "forgotten" note and in the record of changes. The note now holds one-way salted fingerprints that still keep the fact from being quoted back (`fingerprintFact`, `statesFingerprint`), records say only that a memory was forgotten, and a file from before is converted and written again the first time it is read. Left: a licence payload holds the buyer's email (changing it needs the signing key, which is on the other PC). | factWording.ts, assistMemoryStore.ts |
| 18 | FIXED 2026-12-02 | `system_status`, `list_tasks` and `list_events` dropped a value they could not read without a word: "the D drive" measured the workspace's drive, "pending" listed every task, "past" listed only what was to come. They now read the forms a model writes ("the D drive", "D:\games", "pending", "completed", "past", "today", "tomorrow") and refuse anything else with what they take. | `toolArguments.ts` |
| 19 | OPEN | Four voices of five and two models are not cleared for commercial use (Ryan non-commercial, Alan all rights reserved, Jarvis fan-made); the app downloads them from their makers and shows each licence. Owner's decision pending. | docs/23 l.176-196 |
| 20 | PARTLY FIXED (2026-12-03) | No pass with a real screen reader. A light theme now exists: Settings, Appearance, *Dark*, *Light* or *Match Windows* (follows Windows while the app is open); dark stays the default and is unchanged. | docs/29 l.98 |

## S4 - housekeeping and stale text

| # | Status | Issue | Source |
|---|---|---|---|
| 21 | FIXED 2026-12-02 | `README.md` was titled "Vexora AI", described the professional-advice caveat (removed in #154) and listed Email and Browser as not built. The title and features were corrected in #167; the agents' caveat line and the former name ("Known as AETHQORIN until November" - it was TRH AI) are corrected now. | README.md |
| 22 | FIXED 2026-12-02 | docs/01-12 describe the August 2026 "Ascend AI" cloud/investor vision, which contradicts the product's hard constraints. The Markdown ones carry a "plan, not the product" banner since #164; the SQL and OpenAPI drafts (07, 08) now carry it as a comment; the README no longer calls 08 the routes or 12 the product vision. The two CSVs (09, 10) are tracker import files, which a banner line would break. | docs/01-12, README |
| 23 | FIXED 2026-12-02 | docs/21 said "expect ~2,429 tests"; docs/29 said thirteen business facts were unset; docs/20 predates llama.cpp. docs/21 now gives the count as of 2026-12-02 and points at TESTING.md, docs/29 says eleven (the minimum age was supplied), and docs/20 is marked historical. | docs/20, 21, 29 |
| 24 | STALE | Three product names in the tree: Vexora (README, docs/13, Launch-Vexora.bat), AETHQORIN (product), Ascend (`@ascend/*` package names, installed icon). Root `package.json` is 0.1.3 while the product is 0.1.12. | repo |
| 25 | FIXED 2026-12-02 | `machineChangingTools` and the "check" action verbs named `run_script`, which is not a tool (the second reached the model: "Call run_script or run_command now"); `toolPermissions.ts`'s header named only forget and delete_document as level 3. Both corrected. | agentTools.ts; actionIntent.ts; toolPermissions.ts |
| 26 | FIXED 2026-12-02 | Only `apps/trhai-web` had a linter. The API, desktop and shared workspaces lint with its config since #166; the twelve warnings left were all names starting with an underscore (unused on purpose), which the config now allows, so `npm run lint` reports nothing. `apps/web` still has none: whether it stays is #27. | package.json scripts, eslint.config.mjs |
| 27 | OPEN | `apps/web` (the superseded Vite client) is still a workspace; `localCalendar.ts` and part of `knowledgeImport.ts` have no consumer. Owner's decision whether they go. | docs/21 Task 3-4 |
| 28 | FIXED 2026-11-29 | The graphics-card battery (`gpu-eval.mjs`), the release check and the installed-window reader lived in a session scratchpad. They are in `scripts/verify/` since #164, run by `npm run gpu-eval`, `npm run release:check` and `npm run verify:window` (TESTING.md); this row was not updated then. | scripts/verify |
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
| 36 | FIXED 2026-12-03 | The broken "AETHQORIN 0.1.13" install sat beside the working one, with a desktop shortcut that crashed. On the owner's word it was removed with its own uninstaller, after a backup of its folder, both shortcuts and its uninstall entry (D:\TRHAI-Backups\2026-12-03-broken-aethqorin-0.1.13); it had no data of its own, and the working TRH AI 0.1.12 was untouched. | this incident |
| 37 | FIXED 2026-12-02 | An installed copy wrote "fatal: not a git repository" to its log five times at every start (build info asks git; stderr was inherited). | `buildInfo.ts` |

## The busy graphics card (2026-12-02)

| # | Status | Issue | Source |
|---|---|---|---|
| 38 | FIXED 2026-12-02 | With OBS open, qwen2.5-coder 7B took about seven minutes to read a 2,048-token prompt (it reads over 3,000 tokens a second on that card). The turn ran out its whole three minutes, the reply said only "the local model did not manage to carry it out", and the engine held the card for four more minutes after it was stopped. Now: a model on a card that has not written a word in a minute (plus a second per 200 prompt tokens) is given up on, one small model gets the turn, new requests go to a small model first for ten minutes, the reply says the card is busy and to close the other program, the engine reads 512 tokens at a time, and it runs below normal priority. (That a stop then lands within one 512-token chunk was wrong through the engine's router: see #41.) Why the card crawled (memory spilled to the PC, or OBS taking the card's time) was not measured: that needs a run on the card with OBS open (ask first). | `modelRouting.ts`, `agentLoop.ts`, `orchestrator.ts`, `modelEngine.ts` |
| 39 | FIXED 2026-12-02 | The core and the particle field drew 30 frames a second while the window sat behind another program, on the card a game or OBS was using. They now draw 10 while the window is not in front. | `frameRate.ts` |
| 41 | FIXED 2026-12-02 | Giving up on a request did not end the model's work on it. The engine's router hands each request to the model's own process and does not pass a dropped connection on. Seen on the owner's PC with OBS open: clicking into the ask box started the warm-up on qwen2.5-coder 7B, the API gave up on it after three minutes, and the model went on reading it at 3 tokens a second for over fifteen minutes, the card at 99% and 7.6 of 8 GB. The same held for a reply given up on as too slow (#38): the model read on, and while it did no other model could be loaded, the small one the turn falls back to included. Now a reply given up on for time or a busy card, and a warm-up given up on, on a PC with a card, unload the model (`letGoOfStuckModel`), which ends its work. The warm-up has the same first-word allowance as a reply, notes the card busy, and none runs while the card was found busy in the last ten minutes. Without a card nothing changes: there the model reading on is the warm-up's whole point. Not measured on the card (OBS was open): that the router's unload ends a model that is mid-request, and whether a user's Stop of a reply that has begun streaming reaches the model (Stop does not unload). | `modelEngine.ts`, `agentLoop.ts`, `warmUp.ts` |

## A copy that needs an account (2026-12-02)

| # | Status | Issue | Source |
|---|---|---|---|
| 40 | FIXED 2026-12-02 | On a copy run with `TRHAI_AUTHORITY=on` (the owner's), three things were refused for want of the account: "Continue without an account" was offered and led to an app that refused everything; the microphone's and the speaker's requests were plain `fetch()` calls without the token, so voice in and spoken replies failed every time; and music videos, thumbnails and file previews are `<img>`/`<video>`/`<audio>` addresses, which send no headers. Fixed with `signInRequired` in build-info, `requestHeaders()` on the voice calls (a test now reads every call to the service), and a media pass (`mediaTicket.ts`) good only for `GET /v1/files/raw`. | `access.ts`, `useSpeech.ts`, `useMicrophone.ts`, `mediaPass.ts` |

## The rename-era copies (2026-12-09)

| # | Status | Issue | Source |
|---|---|---|---|
| 42 | FIXED 2026-12-09 (0.1.16) | A copy built from master on 2026-12-02 (the owner's own install among them, versioned 0.1.12) made its required-update line from the product's name, so it looked for "Required update: AETHQORIN downloads..." where every published page said "TRH AI". It offered 0.1.13, 0.1.14 and 0.1.15 and took none by itself. A required page now carries both wordings (`renameEraRequiredLine`); neither wording may ever change. Such a copy still checks only every six hours, so it can take up to that long to see 0.1.16. | #239 |
| 43 | FIXED 2026-12-09 (0.1.16) | A running copy looked for a release only every six hours, and not after the PC woke; a required release found sooner than the API's six-hour reading was offered, not taken. Now every 15 minutes, 15 s after waking, and the API's reading is refreshed when it is of another version. | #238 |
| 44 | OPEN (accepted) | 12 known vulnerabilities remain in the app's packages (none critical): one high (`tar` <=8.0.1) and eleven moderates, all inside `electron-builder`, the installer-building tool, which is not shipped. `npm audit` offers only `electron-builder` 24, a major downgrade. Revisit when `electron-builder` moves to `tar` 8. Found by `audit_dependencies` on 2026-12-10. | #245 |
| 45 | OPEN | `privacy.test.ts` ("erasing the account...") failed once with `ECONNRESET` (fetch failed) on the 0.1.17 release run and passed 3 of 3 re-runs on the same commit: the intermittent network reset this suite has shown before, in a local test server. | |

## Not issues (checked)

- No TODO/FIXME/XXX/HACK markers in `apps/` or `packages/` source.
- No test is skipped or marked flaky today; two historical flakes were fixed. Under heavy load the `build_app`
  self-check and the x264 render have failed once each and passed alone.
- All 74 tools have a definition, a handler and a permission level; none would fall to the "unknown is destructive"
  default.

## Added from the architecture audit (2026-11-29)

| # | Status | Issue | Source |
|---|---|---|---|
| 30 | FIXED 2026-12-02 | `toolPermissions.ts` said machine access is off by default and `tests/setup/isolate-state.ts` said "access starts off"; it is on unless `TRHAI_MACHINE_ACCESS=off`. Both comments now say so. The test isolation was not switched to off: run that way, eleven tests fail, among them the ones that check the default itself. | toolPermissions.ts, isolate-state.ts |
| 31 | S4 | Piper and whisper default to `~/Vexora/piper` and `~/Vexora/whisper` (an old name) rather than the runtime folder; Settings installs them to the runtime folder, so the default only matters for a checkout. | piperSpeech.ts:88, whisperTranscribe.ts:41 |
| 32 | S4 | The trial-start marker and `required-setup.json` are plain files; everything else is encrypted. Neither holds personal data. | licensing.ts:106, requiredSetup.ts:78 |
