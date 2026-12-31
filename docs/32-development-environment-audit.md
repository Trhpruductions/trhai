# Development environment audit

Written 2026-12-30 against branch `local/fixes` (0.1.26 plus unreleased fixes), for the "local AI
development environment" directive. Read from the code. Where something was not checked, it says so.

## In one paragraph

The app already has most of the hands: it reads, writes and searches files with undo, runs tests,
builds and opens Unreal projects, reads a project's kind and commands, keeps a record per project,
and holds risky actions for a yes. What it does not have is the thing the directive is really about:
**a loop that takes a goal, splits it into small steps, does one, checks it, saves where it is, and
carries on.** One message gets at most 4 rounds of tools (`agentLoop.ts`, `maxToolRounds`), and then
it is over.

## What works, what partly works, what is missing

| Directive | State | Where, and what is short |
|---|---|---|
| 2 Development agent | **Missing** | `workPlan.ts` splits only what the person wrote into steps; it cannot plan a goal. `taskStore.ts` keeps one task per session and "continue" runs the request again from the start. |
| 3 Model orchestration | Partly | `modelRouting.ts`, `modelEngine.ts`: routing by task, one model at a time, idle unload, hardware checks. No second-model code review. |
| 4 Project intelligence | Partly | `projectDetect.ts` reads kind, entry points, dependencies, build and test commands. `projectBrief.ts` shows the model source files ordered by folder until about 9,000 tokens are used, not by what was asked. Search is by words; there is no index. |
| 5 File work | Partly | Write, edit, read, search, per-file undo (`changeJournal.ts`, last 200). No rename or move tool. No undo of a whole multi-file change. No preview before a change. |
| 6A Unreal inspection | Works | Read-only bridge, 6 scopes (`unrealInspectionQueue.ts`, `integrations/unreal`). |
| 6B Unreal development | **Missing** | Only text files. No editor actions, class creation, asset import or log reading. |
| 6C Visual content | **Missing** | Nothing makes levels, materials or animation. |
| 7 Build and debug | Partly | `testRunner.ts`, `unrealProject.ts` build and test. A failed build returns up to 8 error lines to the person. Nothing reads them, fixes and rebuilds. |
| 8 Long-running tasks | **Missing** | No queue, dependencies, checkpoints or recovery for development work. `taskHistory.ts` records what finished. |
| 9 Project memory | Partly | `projectRecord.ts` keeps stack, done, outstanding and decisions in the project's folder. Build and test results are not kept. |
| 10 Permissions | Works | `toolPermissions.ts` already has safe, development, destructive, external. No "yes, for this task in this project" grant. |
| 11 Dashboard | Partly | Home shows activity, tasks and telemetry. No view of a development task. |
| 12 Hardware | Partly | Below-normal priority, one model, context limits. A run does not check spare memory first: today a 2.3 GB model took about 6 GB. |
| 13 CATFIGHT proof | **Not done** | Settings changes and build and test work on `CatfightUE`. No feature has been written by the app. |

## Broken, found today

- Published 0.1.24 and 0.1.25: a scheduled "run the tests" runs with nobody watching. Fixed on `local/fixes`.
- Everyday requests answered with a form letter or nothing useful. The worst are fixed on `local/fixes`.

## What the models on this PC can do

Measured today with `qwen3-4b`: on the processor about 9 words a second with the graphics card
untouched; on the card, about 5 GB of its 8 and 6 GB of memory. Earlier tries could not write the
CATFIGHT pause screen. A loop makes each step smaller. It does not guarantee a step is correct, so
every step has to be checked by a build or a test, and a step that cannot be checked is not "done".

The directive names Ollama. The owner decided against Ollama; the app runs llama.cpp itself and
that stays. The Unreal project is `CatfightUE`; `catfight-game` is the JavaScript game.

## Plan

### New parts

| File | What it does |
|---|---|
| `services/devTaskStore.ts` | A development task: goal, project, steps, each with state, files touched (journal ids), build result, tries. Saved after every change. |
| `services/devPlanner.ts` | Goal to steps. Fixed frame (look, choose files, change, build, test, record); the model only proposes the small changes, and each is validated. |
| `services/devRunner.ts` | Runs one step, verifies it, retries at most twice, then stops and says why. Resumes after a restart. |
| `services/buildErrors.ts` | Compiler and test output to file, line and message. |
| `services/projectIndex.ts` | Files, symbols and includes, so the brief holds what the step needs. |

### Existing files to change

`orchestrator.ts` (hand a development request to the runner), `projectBrief.ts` (choose by relevance),
`unrealProject.ts` and `testRunner.ts` (return structured errors), `agentTools.ts` (rename/move),
`server.ts` (`/v1/dev-tasks`), a Development page in `apps/trhai-web/src/os/views`.

### Saved data

`dev-tasks.json` beside the other data files, written through the same protected writer. An index
cache per project, safe to delete. Build and test results added to the project's own record.

### Safety

One yes at the start covers a named project's edits, builds and tests for that task. Nothing outside
the project, no installs, no network, no deleting without its own yes. A timed run never starts or
continues a task. A step's changes can be undone together.

### Testing

With a scripted stand-in model: a task from goal to done; a failed build that is repaired; one that
is not and stops at the limit; closing part-way and resuming; undoing a step; each refusal. Then one
real feature in `CatfightUE` on the real model, with spare memory checked before it starts.

### Order

1. **Task store and runner**, with only the steps that need no model (look, build, test, record). Proves saving and resuming.
2. **Build errors and the fix step**, with undo of a step.
3. **Project index** and choosing files by relevance.
4. **Unreal:** new C++ class from a template, then editor automation.
5. **Approvals and the dashboard.**
6. **CATFIGHT:** one small feature end to end, for example a setting for the countdown before a round.

Times are not given: none of these parts has been built here before, so there is nothing to base one on.
