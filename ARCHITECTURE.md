# Architecture

AETHQORIN as it is in the code on 2026-11-29 (master 412aada). This replaces `docs/01-architecture-spec.md`
and `docs/20-architecture-upgrade-plan.md` as the current reference: those describe the August 2026
"Ascend AI" plan (hybrid cloud, billing, multi-tenant), which the product does not do. Feature docs
`docs/13-15` and `docs/22-29` are current and are linked where they go deeper.

## The shape

A Windows desktop app made of three local processes and one engine, all on this PC:

```
Electron shell (apps/desktop)           window at http://127.0.0.1:3210
  ├─ API         (apps/api, Express)    127.0.0.1:4000  ← every tool, store and model call
  ├─ Web app     (apps/trhai-web, Next) 127.0.0.1:3210  ← the screens
  └─ llama.cpp   (llama-server, router) 127.0.0.1:4040  ← one model in memory at a time
```

Nothing listens on another address unless `ASCEND_NETWORK_ACCESS=on`, and then a key is required.
There is no cloud AI, no API key, no account service; the only internet use is model/tool downloads,
update checks, the person's own SMTP account, and the two web tools.

| Workspace | Package | What | Entry | Status |
|---|---|---|---|---|
| apps/api | @ascend/api | Express 5, zod, nodemailer, unpdf; bundled by esbuild into `resources/api/server.mjs` for installs | `src/index.ts` → `createApp` in `src/server.ts` (~112 routes) | live |
| apps/trhai-web | trhai-web | Next 16, React 19, Tailwind 4; `scripts/serve.mjs` serves the standalone build | `src/app`, `src/os` (the screens), `src/components`, `src/lib` | live |
| apps/desktop | @ascend/desktop **0.1.12** ("AETHQORIN") | Electron 44, electron-builder (NSIS per-user + portable), electron-updater | `src/entry.ts` → `main.ts` | live |
| packages/shared | @ascend/shared | types, legal texts, release notes, licensing, project planning, video scripts; compiled to `dist/` | | live |
| apps/web | @ascend/web | the Vite client the Next app replaced | | superseded, still builds |

Names: the product is AETHQORIN; packages are still `@ascend/*`; the root package is `ascend-ai` 0.1.3 (the
product version is the desktop's). See KNOWN_ISSUES #24.

## The installed app's processes

`apps/desktop/src/main.ts` (`ensurePackagedServices`) runs the API and the web server as children of
Electron with `ELECTRON_RUN_AS_NODE=1`, only when their port or `/health` is not already up, with
`PORT=4000`, `TRHAI_DATA_DIR=<userData>\data`, `TRHAI_ENV_FILE=<userData>\.env`, `TRHAI_VERSION`. userData
is `%APPDATA%\AETHQORIN\` (data, .env, logs, temp). Logs rotate at 2 MB and are deleted after 30 days. On quit
it kills only the pids it spawned. A source checkout runs `npm run dev:api` and the web dev or start
script instead.

The engine (`apps/api/src/services/modelEngine.ts`): runtime folder `%LOCALAPPDATA%\TRHAI\runtime`
(`engine\<build>\llama-server.exe` pinned at b11366 in cpu / cuda-12.4 / cuda-13.4 variants, `models\`,
`presets.ini` rewritten at every start, `engine.pid`, `engine.key`, the engine log). Started as a router with
`--models-max 1`, a random API key read from `engine.key` (never on the command line), `fit=on` (the largest window that leaves 1 GB of card memory),
`parallel=1`, idle unload after 300 s (1800 s without a card). A second copy of the app reuses a live
engine; an orphaned one is found through the pid file. `TRHAI_ENGINE_URL` points at an external engine;
`TRHAI_ENGINE=off` starts none.

Boot (`apps/api/src/index.ts`): find `.env` → `hardwareDefaults` fills what `.env` left unset → encrypt any
plain JSON store → listen on loopback → start the scheduler (30 s tick) → start the engine (warm-up only on a
PC with no card) → 15 s later, the required-setup bundle (`requiredSetup.ts`: models and tools this version
needs, once per bundle generation).

## The model side

- **Catalogue and choice** (`modelSetup.ts`): ten pinned GGUF models (Qwen2.5 Coder 7B, Qwen3 4B
  instruct, Qwen3 8B, Qwen3 VL 8B/4B, and the originals), each verified by sha256 on download.
  `oneModelByDefault = true`: a new copy gets the picture model that talks (VL 8B needs a 12 GB card,
  otherwise VL 4B). `TRHAI_MODEL` pins a model; `TRHAI_ONE_MODEL` overrides the default.
- **Routing** (`modelRouting.ts`): a request is read as pictures / code / actions / research / creative /
  reasoning / quick / explanation / general, in that order of checks (so a short "Explain X", 80
  characters or fewer, is a quick one); the installed models are ordered for it (coder for code and
  tools, Qwen3 8B for reasoning, writing and explanations, the 4B for a quick one, picture models for
  pictures); a model the person picked is always the one that answers; a loaded model is kept for a task
  any model does well; a model the PC has no room for is not tried first; the rest follow as fallback.
- **Loading and warming** (`modelEngine.ts`, `warmUp.ts`): `loadEngineModel` asks the engine's router for
  a model and waits until it is loaded; the chat box being focused warms the likely model, and any real
  request stops a warm-up.
- **The record** (`modelUsage.ts`, `model-usage.json`, counts and times only): per model, answers,
  cut-offs, refusals, declines, tool calls, first-word time, writing speed, and how often it was loaded
  and how long a load took (counted by whichever call sees a load finish). `GET /v1/models/usage`, the
  System screen, and `/v1/metrics` under a model label.
- **Pictures** (`vision.ts`): up to 4 images of 20 MB per turn, answered by the vision model on its own
  route and warmed while the person is still typing.
- **The agent loop** (`agentLoop.ts`, `runAgent`): up to 4 tool rounds plus correction rounds, 4 calls per
  round, 2 web gathers. Tool calls are taken from the engine's native `tool_calls` or recovered from text
  (a JSON object anywhere, or in a fence). Corrections are user-role messages: an echoed template, a reply
  that promised an action and ran nothing, a tool misuse. Level-3/4 tools return `awaitingConfirmation`
  instead of running. `requiredAction.ts`: when a request plainly asks for one family (task, reminder,
  event, file, transcript, audio, conversion), only that family is offered until it has run, the general
  writers are withheld, a reply with none run is replaced by "That did not get done", and a plain list
  question is read for the model. `tool_choice: "required"` is deliberately not used (DECISIONS #12).

## One request, start to finish (`POST /v1/assist`, `server.ts` ~726)

1. Host check (421 on a foreign Host), `refuseCrossSite` (403; a request with an Origin is judged by it),
   helmet, CORS, the network key if other devices are allowed, JSON body (40 MB on chat routes), the
   access log (path only), sign-in guards on a shared copy.
2. Feature gate per route (free product: nothing locked; `TRHAI_PAYWALL=on` restores the trial).
3. Validate `message`, mode and history; resolve the memory key (`user:<id>` or the browser's session id).
4. `recordMemoriesFromMessage` (a "remember that" is saved now); retrieve candidate memories.
5. History: the client's, or the stored conversation's turns.
6. `runAssistantOrchestrator` (`orchestrator.ts`) with callbacks for memory, documents, to-do, calendar,
   schedules, apps, the app author, text generation and images.
7. A "yes" consumes a pending confirmation and reruns the held tool once; "continue" resumes a task.
7a. Several things asked for in order ("remember X, then add Y to my list, then what's on it?") become
    steps (`workPlan.ts`): each step is its own turn through everything below, with the earlier steps
    in its conversation; a step that did not happen stops the plan, the rest becomes the resumable
    task, and the reply is the report of each step. Strategy `steps`. A step whose tools report writing
    a file is done only if the file is on disk afterwards (`stepWorld.ts`). One question that lists things
    ("the difference between A, B and C") is not a plan and stays one question.
8. Deterministic resolvers answer without a model where the answer is certain: images to the vision
   model, a message to send, forget/delete/pin, listing memories or schedules or apps, unit conversion,
   arithmetic, weekday and clock maths, save or open a page, summarise, search documents, machine
   readings, plan an app.
9. `composeReply` (`replyComposer.ts`): a quoted answer from saved memory or a document, a plan, or
   "no answer". Questions about the calendar or the list are never answered from history here.
10. Only on no answer, a plan, or a partial answer: `answerWithLocalModel` checks the engine, picks the
    task kind and the model order, and calls `runAgent` for each candidate until one answers. A model
    told to act that still calls no tool hands the request to the next model once; a short reply that
    only declines (`declines.ts`) is asked again once, to do it in full.
11. The agent rounds go to the engine's `/v1/chat/completions` on 4040; tools run through
    `runTool` with the permission gate; corrections and `requiredAction` apply.
12. A held tool becomes `pendingConfirmation`; the task store and history record the turn.
13. The turn is stored in the conversation with its provenance (strategy, model, routing).
14. The reply: `assistantMessage`, `model`, `strategy`, `routing`, `toolsUsed`, `files`, `context`,
    `conversationId`, optional `pendingConfirmation`. `/v1/assist/stream` does the same, streamed.

## Tools

81 tools in `agentTools.ts`, four permission levels in `toolPermissions.ts`; TOOL_INVENTORY.md lists them
all with gating, handlers and coverage. The loop offers tools by intent (`availableTools` options);
`run_command` is offered only with machine access on.

## Persistence (`dataDirectory.ts`, `protectedJson.ts`)

Every store is a JSON file under the data folder (`TRHAI_DATA_DIR`, `apps/api/data` from a checkout),
written as an AES-256-GCM envelope with a key derived (scrypt) from `TRHAI_DATA_KEY` or a random
machine key at `%LOCALAPPDATA%\TRHAI\trhai-data.key`. A file that cannot be authenticated is locked
against overwrite. Plain files from older versions are encrypted at boot (`dataInventory.ts`). Each store
has `ASSIST_*_FILE` and `ASSIST_*_PERSIST=off` overrides for tests.

| Store | File | Holds |
|---|---|---|
| assistMemoryStore | assist-memory.json | memories per session or account |
| conversationStore | conversations.json | conversations and turns with provenance |
| knowledgeStore | assist-knowledge.json | documents and passages |
| taskListStore | assist-tasks.json | the to-do list |
| calendarStore | assist-calendar.json | events |
| scheduleStore | assist-schedules.json | schedules and their runs |
| taskStore / taskHistory | tasks.json / task-history.json | work in progress and finished work |
| toolUsage | tool-usage.json | per-tool counts and times |
| flowStore | assist-flow.json | automation flows |
| preferences | preferences.json | preferences |
| accounts | accounts.json | scrypt password hashes, hashed session tokens, recovery codes |
| emailAccount | email-account.json | the SMTP account |
| commandRunner | command-arm.json | the machine-access decision and any timed grant |
| networkAccess | network-access.json | the key other devices need |
| audit | audit.json | hash-chained audit of account, role, access and plan actions (10,000 max) |
| privacy | privacy-requests.json | export and erasure requests |
| licensing | license.json (+ a plain `trial-started` marker) | key state |

In memory only: files made this turn, a pending confirmation (10 minutes, single use), the activity log
(200 events). Not encrypted: `required-setup.json` in the runtime folder and the desktop's
`connected-project.json`.

## Permissions and safety

- Levels: 1 safe (read, search, web, look), 2 development (writes in the workspace, runs automatically),
  3 destructive (forget, delete_document, remove_task, remove_event, remove_business_record, remove_growth_record, run_command: ask first),
  4 external (send_text, send_email: ask first). An unlisted tool would count as 3.
- Confirmation: the gate returns `needsConfirmation`; the reply carries `pendingConfirmation`; the UI
  shows a dialog; "yes" or "send it" consumes it once within 10 minutes.
- Machine access (`commandRunner.ts`): **on by default** on a personal PC (`TRHAI_MACHINE_ACCESS=off`
  closes it; a timed grant lasts 4 h); while on, `run_command` does not prompt; no allow-list; refused on
  unattended runs; 600 s timeout, 20 KB output; children get an environment without AETHQORIN's keys.
- Paths (`machinePaths.ts`): inside the workspace always; outside it only with machine access; writes
  under Windows, Program Files and ProgramData\Microsoft are refused.
- Origins (`originPolicy.ts`, `requestOrigin.ts`): the app's own loopback origins on the web port, or
  `CORS_ORIGIN`; a foreign Origin or an origin-less cross-site subresource is refused with 403 and logged
  once; the Host header is checked against DNS rebinding.
- Audit and logs: `audit.ts` (account, role, access, plan actions, hash-chained, no secrets); the command
  history; the access log keeps the path only. Secrets never reach children or logs (`childEnv.ts`).
- Details: `docs/25-security.md`, `docs/15-machine-control.md`, `docs/28-accounts-and-access.md`.

## Integrations

| | Module | How |
|---|---|---|
| Email | emailAccount.ts, messaging.ts | the person's own SMTP account through nodemailer (presets for Gmail, Outlook.com, iCloud and others), stored encrypted; always confirmed |
| Text messages | messaging.ts | Windows Phone Link: an `sms:` link with the written message, the person presses send; falls back to the mail app |
| Web | webSearch.ts, webFetch.ts, pageSave.ts | DuckDuckGo (5 results); fetch with SSRF defences (resolve once, check every address, pinned connection) |
| Voices | piperSpeech.ts | Piper, five voices, installed by Settings; default path still `~/Vexora/piper` |
| Transcription | whisperTranscribe.ts, fileTranscriber.ts | whisper.cpp on the CPU; default path `~/Vexora/whisper`; 10 MB audio |
| Video, music video, conversion | videoRender.ts, musicVideo*.ts, mediaConverter.ts | ffmpeg from the runtime tools folder; frames drawn by an Electron child |
| Made files | documentMaker, spreadsheetMaker, presentationMaker | docx/pdf/html/md, xlsx, pptx into the workspace's documents folder |
| Updates | updates.ts, desktop updater.ts | GitHub releases: the API reads the latest release page (a required release carries a fixed line); the desktop downloads and restarts, by itself for a required one |
| Licensing | licenseConfig.ts, entitlements.ts | free (`paidEdition=false`); the signed-key machinery stays behind `TRHAI_PAYWALL` |
| Accounts | accounts.ts, access.ts | local accounts; `TRHAI_AUTHORITY=on` makes a shared copy the system of record |

## Configuration

Environment variables, grouped: `PORT`, `CORS_ORIGIN`, `NEXT_PUBLIC_API_BASE_URL`, `DESKTOP_START_URL`;
`ASCEND_WEB_PORT`, `ASCEND_DESKTOP_HOST`, `ASCEND_WORKSPACE`, `ASCEND_NETWORK_ACCESS(_KEY_FILE)`,
`ASCEND_DISABLE_AUTOSTART`; `ASSIST_*_FILE` / `_PERSIST` per store, `ASSIST_DEBUG`; `SCHEDULER=off`;
`TRHAI_DATA_DIR`, `TRHAI_DATA_KEY(_FILE)`, `TRHAI_ENV_FILE`, `TRHAI_VERSION`; `TRHAI_ENGINE(_URL|_PORT|_EXE|_API_KEY)`,
`TRHAI_RUNTIME_DIR`, `TRHAI_MODEL`, `TRHAI_VISION_MODEL`, `TRHAI_ONE_MODEL`, `TRHAI_CONTEXT_TOKENS`,
`TRHAI_MODEL_TIMEOUT_MS`, `TRHAI_IDLE_UNLOAD_SECONDS`, `TRHAI_WARM_UP(_AT_START)`, `TRHAI_REQUIRED_SETUP`;
`TRHAI_MACHINE_ACCESS`, `TRHAI_ARM_FILE`, `TRHAI_ARM_DURATION_MS`, `TRHAI_COMMAND_TIMEOUT_MS`,
`TRHAI_VERIFY_TIMEOUT_MS`; `TRHAI_FFMPEG_PATH(_TIMEOUT_MS)`, `TRHAI_RENDER_TIMEOUT_MS`;
`TRHAI_PAYWALL`, `TRHAI_LICENSE_*`, `TRHAI_AUTHORITY`; `TRHAI_UPDATE_CHECK`, `TRHAI_UPDATE_FEED_URL`,
`TRHAI_DESKTOP_UPDATE_URL`; `VEXORA_PIPER_DIR/VOICE`, `VEXORA_WHISPER_DIR/MODEL`. The desktop writes the
ones an installed copy needs; `.env` beside the data folder holds the person's own.

## Testing and release

Per-workspace `node --test` suites (api 203 files, trhai-web 53, desktop 11, shared 17), a real HTTP
stand-in for llama-server, every store pointed at temp folders; CI on Windows runs build, lint, typecheck,
tests; a `v*` tag builds and publishes the installers. TESTING.md has the commands and the levels above
unit tests (a real model on the card, the installed program's window).
