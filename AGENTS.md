# Working on AETHQORIN as an agent

For any coding agent (VS Code's, Copilot, Claude Code) and for people. Read in this order:
`PROJECT_STATUS.md`, `TASKS.md`, then the file for what you are touching. These nine root documents are
the shared truth; `docs/13-15` and `docs/22-29` are current feature notes; `docs/01-12` are history.

## Roles (the owner's directive of 2026-11-27)

- **Claude** plans, audits, reviews, keeps the roadmap and the decisions.
- **VS Code's agent** implements: inspects, makes the smallest change, runs the tests, reports what
  actually happened (changes, files, tests run, results, errors, what is left, what needs review).
- **AETHQORIN itself** is the product; where it can safely test its own tools, use it.
- The owner decides product rules; bring them a decision only when one is really needed.

Neither agent assumes the other's claim is true: verify independently; read the code, run the test.

## Rules that are not negotiable

1. No cloud AI, no API keys, no accounts for AI; everything runs on this PC (DECISIONS #1-2).
2. Never claim work that did not happen. A tool reports what it did; a reply with nothing done says so.
3. Keep existing working behaviour; no rewrite without a documented reason in `DECISIONS.md`.
4. Smallest change that does the job; targeted edits, not file replacements.
5. Confirmations before destructive and outward actions stay (levels 3 and 4 in `TOOL_INVENTORY.md`).
6. Tests: run `npm test` in the workspace, or `node --test --import tsx --import ./tests/setup/isolate-state.ts <file>`
   from `apps/api`. **Never a bare `--test` on one file** (it runs against real data).
7. Do not run a model on the graphics card, start the installed app, or leave any server running
   without the owner's go; nothing while OBS or a game is open. Test stacks set `TRHAI_MACHINE_ACCESS=off`.
8. A feature is done only when it is implemented, connected, tested, verified in the app where it can
   be, and documented (`TESTING.md` has the levels). Otherwise mark it INCOMPLETE or UNVERIFIED.
9. **Installers are built only with `npm run package:win`, from a checkout that contains
   `origin/master`** (the script refuses otherwise), and never installed on the owner's PC without
   their go. Start work by pulling: on 2026-12-02 an installer built from a checkout two months behind
   crashed at start and replaced the working app. Do not change `electron-builder.json`'s appId or
   productName: that is task P8-6, which needs an update test.

## The loop for every task

1. Review the implementation; name the actual problem. 2. Put the task in `TASKS.md` with acceptance.
3. Plan files, dependencies, risks. 4. Implement. 5. Test (unit, then the suite, then real where safe).
6. Review (Claude). 7. Fix. 8. Regression: the full suite, typecheck, lint, build. 9. Document:
`CHANGELOG.md` (unreleased), `PROJECT_STATUS.md`, `KNOWN_ISSUES.md`, the feature doc. 10. Report honestly.

## Where things are

| Need | Look in |
|---|---|
| A tool's handler, its level, what offers it | `apps/api/src/services/agentTools.ts`, `toolPermissions.ts`, `TOOL_INVENTORY.md` |
| The request path | `ARCHITECTURE.md` "One request, start to finish"; `server.ts` → `orchestrator.ts` → `agentLoop.ts` |
| Which tools a request gets | `actionIntent.ts` (intents), `requiredAction.ts` (one family when plainly asked), `workPlan.ts` (steps) |
| Which model answers | `modelRouting.ts`, `localModel.ts`, `modelSetup.ts` |
| Stores | `ARCHITECTURE.md` "Persistence"; every store is encrypted JSON under the data folder |
| Screens | `apps/trhai-web/src/os/views`, components in `src/components`, API calls in `src/lib` |
| The installed app | `apps/desktop/src/main.ts`; updates in `updater.ts` |
| How to prove it | `TESTING.md`; `scripts/verify/README.md` |

## Reporting back (VS Code → Claude)

Changes made; files modified; tests executed with counts; errors met; what is outstanding; what needs
review. Put the summary in the pull request; update `TASKS.md` status; add a `CHANGELOG.md` line.
