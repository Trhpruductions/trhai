# Roadmap

Where AETHQORIN is going, in the order the work can actually be done. Written from the audit of 2026-11-29;
the owner's directive of 2026-11-27 set the aim: one assistant that takes a request in plain words,
decides the tools, does the work, checks it, and reports what is true. TASKS.md holds the pieces with
acceptance tests; this file holds the shape and the reasons.

## Where it stands

A local-first assistant that runs its own llama.cpp engine, with 81 tools (files, documents, memory,
to-do, calendar, schedules, web, media, audio, transcripts, pictures, app building, git, tests, commands,
messages), a desktop
shell that installs and updates itself, free for everyone, every reply labelled with how it was produced.
Shipped as 0.1.16 on 2026-12-09, after 0.1.13 to 0.1.15 in the two days before it: the right model for
each request, steps, pictures, git and tests from chat, writing as long as asked, nothing forgotten,
database tools, and project recall. Every one was a required update, and from 0.1.16 updates reach a
running copy within the quarter hour, the rename-era copies included. 0.1.17 followed on 2026-12-10: security
updates, a package-audit tool, memory by category, plan steps checked against their lists and a second license
signing key.

## Principles that order the work

1. Reliability before reach: a tool that lies about having worked is worse than no tool.
2. Measured on the card before it ships: a fake-engine test proves the request path, not a model.
3. Smallest change, kept functional: no rewrite of a working system without a documented reason.
4. The owner decides product rules; everything else is engineering.

## Phases

**Phase 1 - Audit and shared truth** (now). The nine root documents, true to the code. Stale README and
August docs marked. The test harnesses move into the repo.

**Phase 2 - Central orchestration.** What exists: intents choose the tools on offer, `requiredAction`
narrows and enforces, `modelRouting` picks the model, the loop corrects a reply that claims more than it did.
What is missing: a plan for a request that needs several tools in sequence with verification between
steps ("build it, run it, test it, document it"), and a report of done / not done at the end. Build it on
the existing loop as a planner that emits steps the loop already knows how to run, not a second agent.
Per-model statistics so routing can be judged. Routing released (0.1.13); proven on the card with several
models still to do (P2-4).

**Phase 3 - Memory and context.** Categories and project tags, proposed memories the person approves,
contradictions flagged, project-aware retrieval when a related task starts. The stores exist
(`assistMemoryStore.ts`, conversations, knowledge); this is organisation and judgment, not storage.

**Phase 4 - Development workflows.** Git tools (read first, then commit and branch, never a force without
confirmation), a `run_tests` tool that reports results rather than exit codes, backups before edits outside
the workspace, then database tools by design and approval. The app builder already verifies that what it
built runs; the same standard applies to every new tool: it verifies what it did.

**Phase 5 - Automation.** Schedules get history, error reporting, editing and pausing from the chat; the
Tasks screen shows them. The scheduler exists; the operator's view of it does not.

**Phase 6 - Security.** The owner's decision on machine access by default; the engine key off the command
line; an audit view of what ran, what asked and what was refused; a postpone on the required-update
countdown. The three-level model the owner described (read / modify / execute) already exists as four
levels (safe / development / destructive / external) with confirmation at the top two; it stays.

**Phase 7 - Testing.** A linter for every workspace; a real-stack smoke that drives the installed window;
tests for the thinly covered tools; the graphics-card battery as a repo script.

**Phase 8 - Release and the owner's decisions.** Legal facts written in, picture making planned within the
download budget, licences and signing decided, superseded code removed or kept on purpose, then a stable
release with the documentation complete.

## Progress (2026-12-06; released 2026-12-08 and 2026-12-09)

Everything below was released in 0.1.13 to 0.1.16; since this was written, phase 3 has categories (P3-1)
and project recall (P3-4), proposed memories were dropped on the owner's word (P3-2), and phase 4 has the
database tools (P4-4). As of 2026-12-06: phase 2 has steps
(`workPlan.ts`), the per-model record with loads, and routing that respects a picked model, and is open
only on the card run (P2-4); phase 3 has contradictions flagged, with categories and proposed memories
still to do; phase 4 has git, `run_tests` and backups, with database tools waiting on a design the owner
approves; phase 5 is done (run history, failures shown as failures, change and pause from chat); phase 6
has the key off the command line, the Activity view and the postpone, with the machine-access default
still the owner's; phase 7 has the linters, the thin-tool tests and the card battery as a script, with
the real-stack smoke still to do; phase 8 has picture making built (chat and automations) and the legal
facts the owner answered written in.

## Not planned

- Cloud AI, API keys, paid features: the product's constraints (DECISIONS #1, #9).
- Generative video on this hardware (motion graphics only; measured).
- Several models on one task on one card, until it can be measured to help.

## How this file changes

A phase closes when its TASKS.md rows are COMPLETED and PROJECT_STATUS.md says so with test results. A
new idea goes to TASKS.md with an acceptance test first; it comes here only if it changes the shape.
