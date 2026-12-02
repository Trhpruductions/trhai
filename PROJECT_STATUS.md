# Project status

**As of 2026-11-29.** Updated at every merge that changes what works. The nine root documents are the
shared truth for everyone working on AETHQORIN (people, Claude, VS Code): read this first, then TASKS.md.

## In one paragraph

**The product is named AETHQORIN** (owner's decision of 2026-11-29, DECISIONS #17). The name is swept
through the app, the prompts, the legal texts, the release notes and these documents (P8-5, done); the
installed program's identity (installer, folder, appId) still reads TRH AI until P8-6 tests an update.
AETHQORIN is a local-first Windows assistant: Electron shell, Express API, Next web app, its own llama.cpp
engine, 54 tools, free for everyone. **Released: 0.1.12 (2026-11-24, required).** The owner's PC runs it.
Everything merged after it (task-to-model routing #163, steps #165, the rename) is unreleased and
unproven on the graphics card. Development stage: **Phase 1 of the 2026-11-27 directive (audit and shared truth), finishing;
Phase 2 (central orchestration) next.** The repository has 370 commits since 2026-08-02; the last
release that every copy could take was 0.1.9 (0.1.10 and 0.1.11 locked the window out of the API;
0.1.12 fixes it but those copies must install it by hand).

## Latest verified results

| Check | Result (2026-11-29, master 412aada) |
|---|---|
| `npm test` api | 2,737 pass, 0 fail, 2 skipped |
| `npm test` trhai-web | 347 pass |
| `npm test` desktop | 71 pass |
| `npm test` shared | 320 pass |
| `npm run typecheck` (all) | 0 errors |
| CI on the last merge | green |
| Installed 0.1.12 on the owner's PC | window reaches the API; zero refusals logged; model answers |
| Real model on the card (2026-11-16, 21 requests) | Qwen3 VL 4B alone 20/21; Qwen2.5 Coder 7B 15/21 |

## What is operational (verified)

- The installed app: install, start, update check, required updates taken by the app itself (0.1.12+).
- Chat with a local model; streaming; conversations stored with provenance; the reply says how it was
  made and which model, and why that model.
- Tools, all 54 registered, permissioned and handled (TOOL_INVENTORY.md). Proven on the card with the 4B
  picture model: to-do, reminders (once, on the right day), calendar, write/read file, audio file,
  transcript, document, spreadsheet, presentation, reading a picture, memory recall.
- Memory (remember, search, pin, forget, per account or session), documents/knowledge (add, search, quote
  with source, summarise), the to-do list and calendar on the Tasks screen, schedules (daily, interval,
  once) with a scheduler, machine readings, web search and fetch with SSRF defences.
- App building: a described app becomes a running zero-dependency Node app, verified by its own smoke
  tests before it is called built; run and stop.
- Media: motion-graphics videos, music videos from an mp3, media conversion, text to audio in five voices,
  recordings written out (whisper).
- Email through the person's own SMTP account and texts through Phone Link, both always confirmed.
- Security: four permission levels with confirmation at 3 and 4, encrypted stores, loopback-only
  listening, cross-site refusal (now correct for the app's own window), hash-chained audit of account
  actions, secrets kept out of children and logs. Legal texts, consent, export and erasure in Settings.
- Accounts and roles on a shared copy (owner/admin never locked out), People and access screen.

## Partially operational

- **Task-to-model routing** (#163): built and unit-tested; not yet run on the card with several models.
- **The 7B coder as the talking model**: answers in words instead of calling a tool in about a third of
  action requests; the honest "not done" reply shows. The 4B picture model is the default for new copies
  for this reason; existing copies keep the coder unless they change it.
- **Multi-step work**: a request that asks for several things in order is now done as steps, each
  checked and reported (`workPlan.ts`, unreleased, fake-engine tests only). Per-step verification is
  the step's own reply; checking the world (a file exists, an app answers) per step is still to do.
- **Memory organisation**: no categories, project tags, proposed-memory review or contradiction flags.
  Phase 3.
- **Automation operations**: schedules run, but there is no history/error view or chat-side edit/pause.
- **Accounts on a shared copy**: no email verification, reset or invitations.
- **Voice hands-free**: never tested against a real microphone.

## Broken

- Nothing known broken on 0.1.12. Copies still on 0.1.10/0.1.11 are stuck until reinstalled (S1 in
  KNOWN_ISSUES.md).

## Unfinished and not started

- Picture generation (owner: for everyone) has no engine or model chosen.
- Git/GitHub, database, deployment, project-management, test-running, dependency-audit and code-quality
  tools do not exist as tools (`run_command` can run the commands when machine access is on).
- Per-model statistics; several models on one task.
- Owner decisions pending: machine access default, voice licences, who already paid, code signing,
  LICENSE/notices files, the fate of `apps/web` and two unused modules.
- Legal: 11 business facts unset (names, addresses, emails, governing law, venue, key retention) and a
  lawyer's review owed; the texts show a draft notice until both are done.

## Current blockers

| Blocker | Who | Unblocks |
|---|---|---|
| A run on the graphics card (OBS closed, owner's go) | owner | routing release 0.1.13; any new model placement |
| Machine-access default decision | owner | Phase 6 security tasks |
| Picture-making engine and download size | owner + design | Phase 8 |
| Lawyer's review and 11 business facts | owner | legal texts out of draft |

## How to read the rest

ARCHITECTURE.md (what it is), TOOL_INVENTORY.md (every tool), TESTING.md (how to prove a change),
KNOWN_ISSUES.md (what is wrong, with severity), TASKS.md (what to do next, with acceptance tests),
ROADMAP.md (the phases and why), DECISIONS.md (what is settled), CHANGELOG.md (what shipped).
