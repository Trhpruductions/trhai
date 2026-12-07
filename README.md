# AETHQORIN

**Artificial Intelligence Platform** · *Intelligence, Engineered to Create.* · Powered by TRH Development.

A local-first AI assistant: a desktop/web shell that builds working software from a
description, remembers what you tell it, answers from documents you add, keeps your
to-do list and calendar, makes documents, audio and video, and runs automation flows.
Known as TRH AI until November 2026; the installed program, its folders and the release
files keep that identity until the rename ships (see DECISIONS.md #17).

**Working on it?** The shared truth is the set of root documents: `PROJECT_STATUS.md`
(what works, what is partial, what is broken), `TASKS.md`, `ARCHITECTURE.md`,
`TOOL_INVENTORY.md`, `TESTING.md`, `KNOWN_ISSUES.md`, `DECISIONS.md`, `ROADMAP.md`,
`CHANGELOG.md`. Read `PROJECT_STATUS.md` first. (The product was called Vexora and
Ascend AI earlier; some package names and scripts still say so.)

## Read this first

**AETHQORIN runs entirely on your own machine, and costs nothing to run.** No account,
no API key, no third-party service. That is a deliberate constraint, and it is
enforced by tests: the build fails if anyone adds a hosted provider key, a hosted
provider SDK, or a non-loopback URL to the model client.

Answers come from a local model when one is installed. The app runs it in its own
model engine — [llama.cpp](https://github.com/ggml-org/llama.cpp)'s server, which
it starts and stops itself — so opening AETHQORIN is the only thing you have to do,
and there is no second application to install or keep running. The first time
it runs on a PC without them, it offers to download the engine and a model suited
to that PC, each checked against the fingerprint its makers published (Settings,
Engine and models, does the same at any time). The same screen offers the
voice, listening and video tools, ticked, so that everything works from the first
minute. From a checkout, `npm run
setup:engine` still puts the engine in place, and any `.gguf` file in the app's
models folder is a model. With no model installed it still runs, answering from
your saved memory and your documents and saying plainly when it has neither.

## What it needs

| | Smallest that works | Comfortable |
|---|---|---|
| Windows | 10 or 11, 64-bit | |
| Memory | 8 GB, with the Qwen3 4B model. Replies take a minute or more. | 16 GB, or an NVIDIA card with 8 GB, for the 7B models |
| Disk | About 3 GB free for the engine and one small model, and 0.4 GB more for the voice, listening and video tools | 10 GB or more for several models |
| Internet | Only for the first download of the engine, the models and those tools, and for update checks | |

Measured on an i5-3570 with 8 GB and no graphics card: a cold reply takes
between one and five minutes, and a follow-up in the same conversation takes
seconds. With an 8 GB NVIDIA card, replies arrive at about 40 tokens a second.

The assistant has tools it can call and chain, so it can look something up, do
arithmetic exactly, work out a date, write a file, and build a working app. Two rules
hold throughout:

- **A tool that finds nothing reports that it found nothing.** Told an empty result a
  model can say so; told nothing at all it invents. That difference is the whole
  design.
- **Nothing claims to have happened unless it did.** A save reports what was actually
  written; a build that fails partway reports nothing as built.

Every reply is labelled with how it was produced — quoted from your notes, quoted from
a document, or written by the model — and with which tools ran.

## What works today

| Area | What it does |
| --- | --- |
| **Build** | Turns "build a task tracker where projects have many tasks" into a running REST API with JSON persistence, validation, referential integrity and a smoke suite. Reads the request for entities, fields and relations, and adds a dashboard, kanban board or calendar view when the request calls for one. |
| **Assistant** | Answers from saved memory, your documents, or earlier in the conversation — and says plainly when nothing matches. Never invents an answer. |
| **Memory** | "remember that ..." stores a fact; pin, rename and forget from the Memory panel. Survives restarts. |
| **Knowledge** | Paste or import text files; questions are answered by quoting the matching passage with its source. |
| **Automation** | Block canvas — IF / ELSE / WAIT / RUN SCRIPT and more. Dry run performs nothing; a live run executes control flow and scripts, and skips anything needing credentials with the reason stated. |
| **Agents** | Ten agents - programmer, designer, researcher and more - chosen in the settings rail. The active one shapes how the model answers, not what it can do. Since 0.1.10 none adds a professional-advice caveat: the owner chose replies without them. |
| **Machine readings** | Asked how the computer is doing, the assistant answers from the same readings as the dashboard - processor, memory and the programs using it, graphics card and its temperature margin, disk, network, uptime - and never estimates one. |
| **Personalities** | Ten profiles that change tone and suggestions. Since 0.1.10 none appends a professional-advice note: the owner chose replies without caveats. |
| **Widgets** | Draggable, resizable dashboard widgets. Widgets with no real data source say so instead of showing a plausible number. |
| **Calendar** | Local events with live relative times. No connected account needed. |
| **Projects / Files / Terminal** | Real host inventory and command execution, through the desktop shell. |

| **Doing things by asking** | "add buy milk to my list", "remind me tomorrow at 3 pm", "put the dentist on my calendar Friday at 2", "make a Word document / spreadsheet / presentation", "read this into an audio file", "transcribe meeting.mp3", "convert song.wav to mp3", "make a music video from this song". Each really happens or the reply says it did not. |
| **Email and texts** | Through your own email account (Settings) and Windows Phone Link. Nothing is sent without your yes. |

## What does not work, and why

`PROJECT_STATUS.md` keeps the current list. In short: making pictures needs an NVIDIA graphics
card and an optional part (reading pictures works on any); GitHub, database, deployment and
project-management tools do not exist as tools (the assistant can run such commands when machine
access is on; git itself and running a project's tests are tools); plugins need a Plugin SDK that
is not built. Each explains itself in the UI rather than presenting a dead link.

## Quick start

No database and no Docker required — the API defaults to in-memory storage with a
JSON file for anything that must survive a restart.

```bash
npm install
```

```bash
npm run dev:all
```

That starts the API on `http://127.0.0.1:4000` and the web app on
`http://127.0.0.1:3210`. To run them separately use `npm run dev:api` and
`npm run dev:web`; for the desktop shell use `npm run dev:desktop`, which loads
the same web port. To check the whole stack is up and answering:

```bash
npm run smoke:web-stack
```

Set `ASCEND_WEB_PORT` to move the web app; the desktop shell reads the same
variable, so the two stay in step.

Check the API is up:

```bash
npm run health:api
```

## Tests

```bash
npm test
```

Runs the tests of every workspace: the API, the web client, the desktop shell
and the shared packages. Also available: `npm run typecheck`, `npm run lint`,
`npm run build`. To run one API test file, keep the isolation setup - a bare
`node --test` on a file runs against your real data:

```bash
cd apps/api && node --test --import tsx --import ./tests/setup/isolate-state.ts tests/agent-loop.test.ts
```

## Structure

- `apps/api` — API service. Assistant, memory, knowledge, accounts.
- `apps/trhai-web` — the client: a Next.js app, served on port 3210. This is
  what the desktop shell and the launcher open.
- `apps/web` — the earlier React + Vite client. Superseded by `apps/trhai-web`;
  nothing starts it.
- `apps/desktop` — Electron shell providing host telemetry, file and command access.
- `packages/shared` — project planner and generator; the code that writes code.
- `docs` — feature notes (13-15, 22-29) are current; 01-12 are the August 2026 plan, marked as
  history at the top of each. The root documents listed at the top are the current truth.
- `generated-projects` — output of the build engine, deliberately outside the workspaces.

## Configuration

Copy `.env.example` to `.env` at the repository root to change any of these;
it documents every setting.

- `PORT` — API port, default 4000.
- `TRHAI_MODEL` — which local model answers, by its file's name in the models
  folder (`%LOCALAPPDATA%\TRHAI\runtime\models`; `TRHAI_RUNTIME_DIR` moves it).
  Each model runs with the largest context window that fits the graphics card,
  and never less than 8192 tokens, which the assistant's instructions and tool
  list need. `TRHAI_CONTEXT_TOKENS` forces one window on every model instead.
  The window is also the longest a reply may be: a model that runs past it is
  stopped, and the reply is reported as too long rather than shown.
- `CORS_ORIGIN` — which browser origins may call the API. Defaults to this
  machine's own origins on any port. The API listening on localhost does not by
  itself stop a page on a site you visit from calling it, and the assistant,
  memory and knowledge endpoints take no credentials, so the default is
  deliberately not `*`. Accepts a comma-separated list, or `*` to allow all.
- `ASSIST_MEMORY_FILE`, `ASSIST_KNOWLEDGE_FILE` — where assistant memory and knowledge
  documents persist. Set `ASSIST_MEMORY_PERSIST=off` to keep memory in RAM only.

## Desktop packaging

```bash
npm run package:win
```

That builds `TRH-AI-Setup-<version>.exe` and a portable build in
`apps/desktop/release`; they need no Node, npm or source tree on the PC. See
`docs/23-install-story.md` for what goes in and how first-run setup works, and
`docs/24-paywall-and-updates.md` for licences, releases and update notices.

## Notes

- `docs/01` to `docs/12` are the August 2026 "Ascend AI" plan (cloud, billing, a team), kept
  for history; the product as built is local-only and free. Its routes are in `apps/api/src/server.ts` and the `*Routes.ts` beside it,
  its shape in `ARCHITECTURE.md` - not in `docs/08-openapi-v1.yaml`.
