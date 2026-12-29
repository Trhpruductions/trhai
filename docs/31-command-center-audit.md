# Command center audit

Written 2026-12-28 against master 552682e, for the visual overhaul's first four tasks. Everything
here was read from the code or measured in a built copy of the web app; nothing is from memory.

## The parts

| Part | Where | What it does |
|---|---|---|
| Desktop shell | `apps/desktop` (14 source files, about 2,600 lines) | Starts the API and the web server, opens the window, updates the app, stops what it started on quit |
| Local service (API) | `apps/api` (about 64,000 lines) | Everything the app does: chat, tools, files, memory, schedules, voice |
| Interface | `apps/trhai-web` (Next.js) | The command center; one shell, 17 pages |
| Shared | `packages/shared` | Types and rules both sides use, including the legal texts |

| System | Files in `apps/api/src/services` |
|---|---|
| Tools | `agentLoop.ts`, `agentTools.ts`, `toolCatalog.ts`, `toolCenter.ts`, `toolActivity.ts` |
| Permissions | `toolPermissions.ts`, `access.ts`, `entitlements.ts`, `commandRunner.ts` |
| Live readings | `systemTelemetry.ts`, `systemCapabilities.ts`, `networkAccess.ts`, `modelUsage.ts` |
| Voice | `piperSpeech.ts` (speaking), `whisperTranscribe.ts`, `fileTranscriber.ts` (listening) |
| Schedules | `scheduler.ts`, `scheduleStore.ts`, `scheduleRequest.ts`, `flowStore.ts` |
| Models | `modelEngine.ts`, `localModel.ts`, `modelRouter.ts`, `modelRouting.ts`, `modelSetup.ts` |
| Unreal | `unrealBridgeAuth.ts`, `unrealBridgeCredential.ts`, `unrealInspectionQueue.ts`, `gameDevTools.ts` |

## The pages and what feeds them

| Page | Data | Gap |
|---|---|---|
| Home | telemetry, capabilities, tasks, schedules, activity | none known |
| AI Chat | assistant stream, conversations, models | none known |
| Voice | transcribe, speech, the voice setup panel | states not seen with a real microphone |
| Memory | memory, categories, knowledge | none known |
| Files | workspace browse, search, preview, undo | none known |
| Browser | web search and page reading | needs the internet by nature |
| Code | built apps, commands, Unreal panel | Unreal panel not tried against a real editor from this page |
| Tasks | to-dos, schedules, agent history, calendar | none known |
| Automation | the flow builder | none known |
| Tools | the tool list and permission levels | none known |
| Music video | the maker | no real render since the restyle |
| Business | invoices, ledger, time | none known |
| Growth | goals, cards, career log | none known |
| Projects | project records | not in the directive's page list; kept |
| System | runtime, operations, model memory | none known |
| Network | connections and a reachability check | none known |
| Settings | accounts, assistant, permissions, privacy, updates | none known |

## The design system

Tokens live in `os/os.css`: 8 text sizes (10.5 to 32px), a 4px spacing scale, four corner sizes
plus a pill, and named colours for surfaces, lines and states. The newer pages use them.

Where it differs:

- **Text sizes.** The pages' hand-set sizes now use the eight values, which moves some by half a
  pixel or a pixel. Kept by hand: the brand name, the two small number badges and the two sizes
  that follow the window's width. `components/gate.css` (sign-in and start-up, 36 sizes) and
  `app/globals.css` (7) are outside the pages and were left.
- **Corners.** The pages had 22 corners set by hand (4 to 12px); they now use the four values,
  which moves some by 1 or 2px. Bar ends and meters (1 to 3px) and the sign-in screen keep theirs.
- **Buttons.** One family, `os-btn`. The account, databases, documents and messaging panels had
  their own (`account-button`); they were moved over during this audit. The sign-in screen keeps
  its single large button (`gate-primary`).
- **Light theme** is a separate override file (`os/light.css`, 235 lines) over the dark one.
- Two stylesheets that nothing loaded (`app/dash.css`, `app/trhai.css`, 2,233 lines) were
  removed during this audit. So were two parts no page used (`LiveOperations`, `Subsystems`).

## What the redesign builds on

Use the `--os-*` tokens in `os/os.css` and the `os-` parts (panel, button, chip, view header,
empty state). New work adds no new colours, sizes or button families. Still to move over: the sign-in screen's sizes (it is seen rarely and works).
