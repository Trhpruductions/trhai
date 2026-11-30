# Phase 1 — Honest Technical Audit

**Audit date:** 2026-11-27

## Baseline result

- `npm test` passed across the workspace.
- `npm run typecheck` passed across the workspace.
- `npm run build` passed across the workspace.
- The API, active web client, desktop shell, shared package, and test suites are present and compiling.
- The repository branch is `master` and is behind the configured origin; no working-tree files were changed during audit.

## Verified architecture

TRH AI is already an implemented local-first assistant, not only a prototype:

- Express/TypeScript API with local llama.cpp-compatible model routing.
- Active Next.js/React client.
- Electron desktop shell.
- Shared package for app planning and generation.
- Memory, documents, schedules, files, app building, web read/search, telemetry, transcription, speech, messaging, and command tools.
- Permission ladder and per-tool confirmation handling.
- Deterministic intent/action handling and a substantial tool loop.
- JSON/protected-JSON persistence and test isolation.

## Major risks found

1. **Action enforcement is present but can be bypassed by complex model output.** Continue hardening the deterministic outcome boundary.
2. **File writes are direct in workspace and machine paths.** No staged write, before/after hashes, or reversible change record.
3. **Commands are arbitrary shell commands after machine access is armed.** Add preview and high-impact classification; keep confirmation for destructive commands.
4. **Document and web text is context data.** Add explicit untrusted-content boundaries and prevent retrieved text from becoming instructions or commands.
5. **Audit logging is partial.** Execution and command history exist, but file changes need one reversible journal.
6. **The superseded `apps/web` workspace remains in builds.** It adds cost and ambiguity until removed or isolated.
7. **CI and handoff status remain uncertain.** `.github` and scripts need verified CI execution, not merely documented intent.

## Implementation sequence

The first implementation slice is:

1. Atomic/staged file writes with before/after hashes.
2. Reversible change journal and explicit `undo_last_change` behavior.
3. Command preview and high-impact command classification.
4. Untrusted document/web context tagging.
5. Central outcome verification improvements and tests.
6. Remove or clearly isolate superseded build surfaces after active behavior is verified.

No generated app or external action will be represented as successful unless the code verifies it.
