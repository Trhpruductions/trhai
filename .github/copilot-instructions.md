# Instructions for the coding agent in VS Code

Read `AGENTS.md` at the repository root first; it is the contract for every agent working here, and it
points at the nine shared documents (`PROJECT_STATUS.md`, `TASKS.md`, `ARCHITECTURE.md`,
`TOOL_INVENTORY.md`, `TESTING.md`, `KNOWN_ISSUES.md`, `DECISIONS.md`, `ROADMAP.md`, `CHANGELOG.md`).

Then:

- Take tasks from `TASKS.md` in order of phase; each has an acceptance test. Set its status as you go
  (IN PROGRESS, TESTING, NEEDS REVIEW, COMPLETED, FAILED, BLOCKED).
- Smallest change that passes the acceptance test; keep every existing behaviour unless `DECISIONS.md`
  says otherwise; no new dependency, no cloud service, no API key.
- Run the workspace's `npm test` (never a bare `node --test` on one file: use the `--import` setup
  shown in `TESTING.md`), then `npm run typecheck`, then `npm run build`, before you call it done.
- Do not start the installed app, run a model on the graphics card, or leave a server running; the
  owner says when (see `TESTING.md`, "A real model, on the graphics card").
- Report in the pull request: changes made, files modified, tests executed with counts, errors met,
  what is outstanding, what needs Claude's review. Add a line to `CHANGELOG.md` under Unreleased.
