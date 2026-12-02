# Decisions

Architectural and product decisions that are settled, so that no assistant or person reverses one
without knowing it was made. Each has a date, who decided, and where it is enforced. Newest last.
The owner's standing rules are also in `docs/21-handoff.md` ("Hard constraints").

| # | Date | Decision | Decided by | Enforced in |
|---|---|---|---|---|
| 1 | 2025 | **No cloud AI, no third-party API keys, no accounts for AI.** General AI processing is local; the build fails on a hosted provider key, SDK or non-loopback model URL. | owner | tests in apps/api (model client), `docs/21` |
| 2 | 2026-10-02 | **No Ollama.** AETHQORIN runs llama.cpp's `llama-server` itself (starts, stops, presets, idle unload). | owner | `modelEngine.ts` (PR #84) |
| 3 | 2026-10 | **Generated apps have zero npm dependencies** and run with `node server.js`. | owner | `appAuthor.ts` `findForeignImport` |
| 4 | 2026-10 | **Never claim work that did not happen.** A reply may not say a file was saved, a task added, a message sent unless the tool ran and said so. | owner | `contradictedClaims.ts`, `fabricatedOutput.ts`, `requiredAction.ts` (notDoneReply, readInstead) |
| 5 | 2026-10 | **App data is key-protected at rest**; a file that cannot be authenticated is locked against overwrite. | owner | `protectedJson.ts`, `TRHAI_DATA_KEY` / machine key |
| 6 | 2026-10-26 | **Releases are the owner's call**; a required release restarts the app by itself once per version. | owner | `release.yml`, `releaseNotes.ts` `required`, `RequiredUpdate.tsx` |
| 7 | 2026-11-01 | **Machine access is on by default** on a personal PC (the switch stays and persists when turned off); `TRHAI_MACHINE_ACCESS=off` restores the closed default. Noted as a deliberate open point in the security audit. | owner (audit) | `commandRunner.ts` `machineAccessDefault`, `docs/25` |
| 8 | 2026-11-05 | **No refusals and no lectures** from the assistant (abliterated models by default, caveats removed); **confirmations before destructive and outward actions stay**. | owner | PR #154, `toolPermissions.ts` |
| 9 | 2026-11-05 | **Free forever**: no trial, no key; the licensing code stays behind `paidEdition=false` / `TRHAI_PAYWALL`. Legal texts rewritten to match. | owner | `licenseConfig.ts`, PR #155 |
| 10 | 2026-11-05 | **Models load only when needed**, never at start on a PC with a card; one in memory at a time; idle unload. | owner | PR #153, `modelEngine.ts` |
| 11 | 2026-11-16 | **One model by default** for new copies: the picture model talks too. Measured on the card: the 4B VL did 20/21 requests, the coder 15/21. An 8 GB card gets the 4B; the 8B needs a 12 GB card. A copy that already has a picture model is asked for no model. | owner (after the run) | `modelSetup.ts` `oneModelByDefault`, `requiredSetup.ts` (#159, #161) |
| 12 | 2026-11-16 | **Not `tool_choice: "required"`** with llama.cpp: a model that writes calls as text never ends. Narrowing the offered tools is the mechanism. | measured | `requiredAction.ts`, `docs/21` |
| 13 | 2026-11-23 | **A request with an `Origin` is judged by that Origin alone**; `Sec-Fetch-Site` is read only without one; the window addresses the API by its own host spelling. The 0.1.10-0.1.11 lock-out. | fix | `requestOrigin.ts`, `lib/api.ts` (#162) |
| 14 | 2026-11-23 | **A model the person chose wins over routing**, for code work too; otherwise the task kind picks the model, a loaded model is kept for a task any model does well, and a model the PC has no room for is not tried first. | owner's brief | `modelRouting.ts` (#163) |
| 15 | 2026-11-16 | **Picture making is for everyone** (not an optional download), **minimum age 18**, **business use and passing copies on allowed** - answered by the owner, written into the product on 2026-11-29 (P8-1); a lawyer's review is still owed. | owner | `legalFacts.ts` `minimumAge`, `legal/terms.ts` section 3 |
| 16 | 2026-11-27 | **Claude plans, audits and reviews; VS Code implements; AETHQORIN tests itself where it safely can.** Shared truth is the set of root documents (PROJECT_STATUS, ROADMAP, TASKS, ARCHITECTURE, CHANGELOG, TESTING, KNOWN_ISSUES, TOOL_INVENTORY, DECISIONS), which reuse `docs/` rather than duplicate it. | owner's directive | this file and its siblings |
| 17 | 2026-11-29 | **The product is named AETHQORIN** ("Artificial Intelligence Platform. Intelligence, Engineered to Create. Powered by TRH Development."), with the silver/platinum theme; the owner confirmed the rename VS Code's agent had begun. The visible name comes from `PUBLIC_BRAND` (`packages/shared/src/publicBrand.ts`). **The installer identity stays** (appId `com.trh.trhai`, productName `TRH AI`, install folder, release file names) until a planned release changes it with an update test, so installed copies keep updating. Technical IDs, storage keys, env vars (`TRHAI_*`) and package names do not change. The sweep of the remaining "TRH AI" text (prompts, legal texts, release notes, the nine documents, the window title) is task P8-5. | owner | `publicBrand.ts`; `electron-builder.json` unchanged |

## How to add one

A decision goes here when reversing it later would surprise someone: a product rule, a default, a
security posture, a measured choice between mechanisms. Write what was decided, who decided and
where the code enforces it. A decision that is still open belongs in `KNOWN_ISSUES.md` or `TASKS.md`,
not here.
