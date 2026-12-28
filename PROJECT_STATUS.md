# Project status

**As of 2026-12-09.** Updated at every merge that changes what works. The nine root documents are the
shared truth for everyone working on AETHQORIN (people, Claude, VS Code): read this first, then TASKS.md.

## In one paragraph

**The product is named AETHQORIN** (owner's decision of 2026-11-29, DECISIONS #17). The name is swept
through the app, the prompts, the legal texts, the release notes and these documents (P8-5, done); the
installed program's identity (installer, folder, appId) still reads TRH AI until P8-6 tests an update.
AETHQORIN is a local-first Windows assistant: Electron shell, Express API, Next web app, its own llama.cpp
engine, 83 tools, free for everyone. **Released: 0.1.17 (2026-12-10, required).** Five required releases
shipped in three days: 0.1.13 (2026-12-08: task-to-model routing, steps, the rename, picture making, git and
tests from chat, the light theme, invitations), 0.1.14 (2026-12-08: writing as long as asked, nothing
forgotten), 0.1.15 (2026-12-09: database tools), 0.1.16 (2026-12-09: project recall, updates found
within 15 minutes and after waking, and copies built during the rename taking required updates) and 0.1.17 (2026-12-10: security updates, a
package-audit tool, memory by category, plan steps checked against their lists, and a second license signing
key). CHANGELOG.md
has each by version. Development stage: phases 1, 2, 4, 5, 6 and 7 of the 2026-11-27 directive are done
except the rows TASKS.md still lists (routing proven on the card with several models, the real-stack smoke,
the owner's decisions). The repository has over 400 commits since 2026-08-02. Copies on 0.1.10 or 0.1.11
must install 0.1.12 or later by hand (they cannot reach their own API); a copy on 0.1.8, 0.1.9 or 0.1.12
takes each required release by itself, and from 0.1.16 so does a copy built from master during the rename
(2026-12-02), whose required-update line read AETHQORIN (KNOWN_ISSUES, "The rename-era copies").

## Latest verified results

| Check | Result (2026-12-10, the v0.1.17 release commit, tree 8ad9a98) |
|---|---|
| Master after #252 (2026-12-10, commit ac68f0a) | `npm test` on the tested tree 8b34a11: api 3,151 pass, web 423, desktop 75, shared 329, no failures; lint, typecheck, build, bundle and page 0 errors. CI on the merged head 12596ad: verify and packaged green (one verify re-run for the known privacy.test.ts ECONNRESET, KNOWN_ISSUES #45) |
| `npm test` api | 3,091 pass, 2 skipped; 1 intermittent ECONNRESET in privacy.test.ts (passed 3 of 3 re-runs, KNOWN_ISSUES #45) |
| `npm test` trhai-web | 405 pass |
| `npm test` desktop | 75 pass |
| `npm test` shared | 328 pass |
| `npm run lint`, `npm run typecheck` (all) | 0 errors |
| `npm run build` | passes |
| CI on the last merge | green |
| The v0.1.17 Release run (2026-12-10) | every gate passed; published 02:08 UTC with Setup, Portable, SHA256SUMS, latest.yml and the blockmap; the page carries both required lines |
| The packaged app, built and started on GitHub (2026-12-06) | starts its own API and web server, opens its window, reaches the API from the window, stops its services when closed: 9 of 9 checks |
| The Setup file on GitHub (2026-12-06) | the published 0.1.12 installs, the new Setup installs over it, the installed program is the built one and passes the same 9 checks (so far 0.1.12 over 0.1.12) |
| Installed 0.1.12 on the owner's PC | window reaches the API; zero refusals logged; model answers |
| The owner's installed copy (2026-12-09) | not the published 0.1.12 but a build of 2026-12-02 versioned 0.1.12, whose required-update line reads AETHQORIN: its own API read 0.1.15 as `required: false`, so it offered 0.1.13 to 0.1.15 and took none. A required page carries that wording too from 0.1.16 (#239) |
| Real model on the card, 21 requests (2026-11-16) | Qwen3 VL 4B alone 20/21; Qwen2.5 Coder 7B 15/21 |
| Real model on the card (2026-12-03) | found a model declining long writing (fixed, #176); pictures made in about 23 s each |
| Real model on the card since 2026-12-03 | **none**: routing with several models, steps, the hand-on to the next model and the ask-again after a decline are proven with a stand-in engine only |

## What is operational (verified)

- The installed app: install, start, update check, required updates taken by the app itself (0.1.12+).
- Chat with a local model; streaming; conversations stored with provenance; the reply says how it was
  made and which model, and why that model.
- Tools, all 67 registered, permissioned and handled (TOOL_INVENTORY.md). Proven on the card with the 4B
  picture model: to-do, reminders (once, on the right day), calendar, write/read file, audio file,
  transcript, document, spreadsheet, presentation, reading a picture, memory recall.
- Memory (remember, search, pin, forget on disk too, per account or session; a new memory that
  contradicts an older one asks which to keep), documents/knowledge (add, search, quote with source,
  summarise), the to-do list and calendar on the Tasks screen, machine readings straight from the PC,
  web search and fetch with SSRF defences.
- Schedules (daily, interval, once) with a scheduler; each schedule's run log on the Tasks screen, a run
  that could not be done shown as Failed with the reason; a schedule changed or paused from chat.
- App building: a described app becomes a running zero-dependency Node app, verified by its own smoke
  tests before it is called built; run and stop.
- Development work from chat: git status, log, diff, commit, branch and init, and a push held for a yes (`git_push`, never forced); a project's
  own tests run and reported as passed and failed; a copy kept for 30 days before a file outside the
  workspace is changed.
- Media: motion-graphics videos, music videos from an mp3, media conversion, text to audio in five voices,
  recordings written out (whisper). Pictures from a description on NVIDIA cards (an optional part), from
  chat and from an automation.
- Email through the person's own SMTP account and texts through Phone Link, both always confirmed.
- Security: four permission levels with confirmation at 3 and 4, encrypted stores, loopback-only
  listening, cross-site refusal (now correct for the app's own window), hash-chained audit of account
  actions, secrets kept out of children and logs, the engine key off the command line. Settings,
  Activity lists what ran, what was held for a yes and what was said. Legal texts, consent, export and
  erasure in Settings.
- Accounts and roles on a shared copy (owner/admin never locked out), People and access screen,
  invitations, a one-time reset code from an administrator.
- A per-model record on the System screen and in `/v1/metrics`: answers, cut-offs, declines, first-word
  time, writing speed, loads and how long a load takes.
- A light theme and Match Windows; voice playback muted from any screen; a required update postponed 30
  minutes, up to four times.
- Release gates on GitHub, for every pull request and again before a release is published (TASKS
  P7-2): the bundled API and the standalone web server are started as the installed app starts them;
  the packaged app is started and must open its window, reach its API from the window and stop its
  services when closed; the Setup file is installed over the published release and the installed
  program started; an installed copy takes an update through its own updater and comes back as the
  new version, once when asked and once as a required update with nothing asked. A release that
  fails one is not published. They run on GitHub's machines, not on
  a person's PC.

## Partially operational

- **Task-to-model routing** (#163, #194): built and unit-tested, a model the person picks is always the
  one that answers; not yet run on the card with several models (TASKS P2-4). A short "Explain X" (under
  the quick length) still goes to the fast model; changing that needs a comparison on the card.
- **The 7B coder as the talking model**: answers in words instead of calling a tool in about a third of
  action requests. The request is now handed to the next installed model once (#182), then the honest
  "not done" reply; with one model installed nothing changes. The 4B picture model is the default for new
  copies for this reason.
- **Multi-step work**: a request that asks for several things in order is done as steps, each checked
  and reported (`workPlan.ts`); one question that lists things stays one question (#194). Released in
  0.1.13; stand-in engine only. A step is judged by its reply, by any file its tools report writing being
  on disk, and by any task, calendar event or schedule they report adding being in its list
  (`stepWorld.ts`). Checking that a built app answers, per step, is still to do.
- **Memory organisation**: contradictions are flagged, and memories are sorted into categories (three
  built in, the rest the person's own) with a filter on the Memory screen (TASKS P3-1); the assistant's
  `search_memory` and `list_memories` take a category too. Proposed memories were dropped (TASKS P3-2).
- **Picture making**: NVIDIA cards only (only the CUDA build was proven); AMD and Intel cards are not
  offered it.
- **Accounts on a shared copy**: no email verification, nothing sent by email, no usage limits (each
  needs an outside service).
- **Voice hands-free**: never tested against a real microphone.

## Broken

- Nothing known broken on 0.1.17. Copies still on 0.1.10/0.1.11 are stuck until reinstalled (S1 in
  KNOWN_ISSUES.md).

## Unfinished and not started

- GitHub (pull requests, issues, pushing), deployment, project-management and
  code-quality tools do not exist as tools (the database tools came in 0.1.15) (`run_command` can run the commands when machine access is on).
- One real copy taking the real published release is still checked by hand after a release.
- Several models on one task.
- Owner decisions pending: machine access default, the installer's identity, the logo, voice licences,
  who already paid, code signing, LICENSE file, the fate of `apps/web` and two unused modules, the
  metadata in the background picture and logo (KNOWN_ISSUES #13).
- Legal: business facts unset and a lawyer's review owed; the texts show a draft notice until both are
  done (docs/29).

## Current blockers

| Blocker | Who | Unblocks |
|---|---|---|
| A run on the graphics card with several models installed (owner's go for each run) | owner | TASKS P2-4: routing proven on real models, not only a stand-in engine |
| Machine-access default decision | owner | Phase 6 security tasks |
| Installer identity and the logo | owner | P8-6, P8-7 |
| Lawyer's review and the business facts | owner | legal texts out of draft |

## How to read the rest

ARCHITECTURE.md (what it is), TOOL_INVENTORY.md (every tool), TESTING.md (how to prove a change),
KNOWN_ISSUES.md (what is wrong, with severity), TASKS.md (what to do next, with acceptance tests),
ROADMAP.md (the phases and why), DECISIONS.md (what is settled), CHANGELOG.md (what shipped).
