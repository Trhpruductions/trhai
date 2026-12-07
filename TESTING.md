# Testing AETHQORIN

How to prove a change, from the smallest check to the installed program. Everything here is what CI
runs or what this project has actually used; nothing is aspirational. The verification notes in
`docs/21-handoff.md` ("How to verify anything you change") are the long form.

## The four checks (what CI runs, in this order)

```
npm run build        # all workspaces; packages/shared compiles to dist/, trhai-web generates .next/types
npm run lint         # eslint, trhai-web only: expect 0 problems
npm run typecheck    # all workspaces, tests included: expect 0 errors
npm test             # all workspaces
```

Run all four before a pull request. Build first: typecheck needs `packages/shared/dist` and Next's
generated types, and a clean checkout fails without them (CI caught exactly that once). CI
(`.github/workflows/ci.yml`) runs on Windows because the app is a Windows Electron app and the desktop
tests spawn and kill processes. A pull request merges only when `verify` is green.

Counts on 2026-12-06, master: api 2,939 pass (2 skipped), trhai-web 385, desktop 72, shared 322;
lint and typecheck 0 errors.

## Per workspace

| Workspace | Command | Notes |
|---|---|---|
| `apps/api` | `npm test` (in apps/api) | `node --test --import tsx --import ./tests/setup/isolate-state.ts tests/**/*.test.ts`. **Never** run a bare `--test` on one file: the isolation that keeps tests off the real machine-access grant rides on that `--import`. One file: `node --test --import tsx --import ./tests/setup/isolate-state.ts tests/x.test.ts` from apps/api. |
| `apps/trhai-web` | `npm test` | `node --test --import tsx tests/**/*.test.ts`; pure functions, no browser. |
| `apps/desktop` | `npm test` | `tsx --test tests/*.test.ts`; some spawn real processes. |
| `packages/shared` | `npm test` | Legal texts, release notes, licensing; rebuild (`npm run build --workspace @ascend/shared`) after changing it, the API imports `dist/`. |

Under load (a model running, a game) the API suite has shown two flaky failures that pass alone:
the `build_app` self-check in `agent-loop.test.ts` and ffmpeg's x264 in `music-video-render`. Re-run
the file on its own before chasing them.

## What the tests use instead of the real thing

- `apps/api/tests/helpers/fakeEngine.js` stands in for llama.cpp: scripted replies, records every
  chat request (`engine.chats`) so a test can assert what the model was offered and asked.
- `tests/setup/isolate-state.ts` points every store at a temporary folder.
- A test that wants a real tool (ffmpeg, Piper, whisper) checks for it and skips when absent.

So a green suite proves the request path and the replies, not that a real model obeys. That takes
the next two levels.

## A real model, on the graphics card

Rules: ask the owner before each run on the card; nothing while OBS or a game is open; never leave
a model or test server running afterwards; each test stack isolated (`TRHAI_DATA_DIR`,
`ASCEND_WORKSPACE`, `TRHAI_RUNTIME_DIR` with hard-linked models, own ports, and
`TRHAI_MACHINE_ACCESS=off`, or a made file lands in the real Documents folder - it has).

The battery used for 0.1.11 and 0.1.12 is `scripts/verify/gpu-eval.mjs` (`npm run gpu-eval -- <label> <model id> [one]`): 21
requests to one model alone (API 4410, engine 4141), each judged by what really happened (the task
in the store, the file on disk, the schedule saved), not by what the reply says. Results are in
`docs/21-handoff.md` and under `scripts/verify/out/`.

## The installed program

The CI build is not byte-identical to a local build; verify the published file (`npm run release:check -- vX.Y.Z`: assets present, sha512 against latest.yml, sha256 in SHA256SUMS.txt, the
required-update line). Then start the installed app with `--remote-debugging-port=9333` and read its
window over DevTools (`scripts/verify/launch-app-isolated.mjs`, `cdp-eval.mjs`, `npm run verify:window`): the one check that would
have caught 0.1.10-0.1.11, where the window could not reach the API and every log looked healthy.
Refused requests are now logged once (`[origin] refused ...`).

Before any of that, on every pull request, CI builds the one file the installed app's API runs
(`npm run bundle --workspace @ascend/api`) and starts it, and the standalone web build its window
loads, once, the way the desktop shell does (`npm run verify:bundle`,
`scripts/verify/bundle-smoke.mjs`): `/health`, a request from the installed window's own origin (the
0.1.10 lock-out), a request from another site (refused), a two-step request, the app's page, and a
script and a stylesheet the page names. No model and no window: it proves the two services, not the
Electron shell around them.

The shell has its own check, in a second CI job and in the Release workflow before anything is
published (`npm run verify:packaged`, `scripts/verify/packaged-smoke.mjs`). It builds the installer
(`npm run package:win`) and starts the unpacked app that build leaves,
`apps/desktop/release/win-unpacked/TRH AI.exe`, with its own profile in the temp folder, no model
engine and the update check off. The app has to do the rest itself: start its API (4000) and its web
server (3210) from its own resources, open its window on the app's page, have its desktop bridge,
reach the API from inside the window (the real browser's own headers), finish the start-up screen,
keep the page it loaded (up to 0.1.12, when the web server came up quickly, the shell loaded the page
a second time about a second and a half later, and whatever the page was doing was lost), and stop both services when the window is closed. A picture of the window is kept with the run
(`packaged-window`). It uses the real ports, so it refuses to run beside a running copy, and it opens
a real window, so it refuses while OBS or a game is open. A release that fails it is not published.

Then the Setup file itself, in the same two places (`npm run verify:setup`,
`scripts/verify/setup-smoke.mjs`): the published release's `latest.yml` and Setup are fetched and the
Setup's SHA-512 compared with the one `latest.yml` names; that Setup is installed silently; the Setup
just built is installed over it; the installed program must be the build's own (its version, and
`app.asar` byte for byte) and carry its API, web server and the web server's modules; and the
installed program is started and put through the same checks. It installs for the current user,
so it runs on GitHub's build machines only and refuses anywhere else.

And the update as an installed copy performs it, in the same two places (`npm run verify:update`,
`scripts/verify/update-smoke.mjs`). The installed app is started with its update feed pointed at a
folder served on the build machine (`TRHAI_DESKTOP_UPDATE_URL`) and driven through its own window:
check, download, install. It has to see the newer version, download it and accept its checksum, quit
into the installer, end up as the new version, and come back by itself; the updated program is then
put through the packaged app's checks. Three runs. This build updates to the same build under the next version
number when asked, which shows a version can still be updated once it is out (0.1.10 and 0.1.11
cannot). Then it takes a required update with nothing asked of it: the release page its API reads is
served from the build machine too (`TRHAI_UPDATE_FEED_URL`) and carries the required-update line, and
the app has to find the update, download it, restart into the installer two minutes later and come
back. And when this build is newer than the published release (the release branch), the published
release updates to this build, with this version's own release page: by itself when that page says
required. Nothing is published. What is still checked by hand after a release: the published files
themselves (`npm run release:check`), and one real copy taking the real release.

For an update test, back up `%APPDATA%\AETHQORIN\data` and `%LOCALAPPDATA%\TRHAI\trhai-data.key`
first (`D:\TRHAI-Backups\<date>`).

## Live view

`npm run live` (`scripts/verify/live-stack.mjs`): the worktree's API on 4410 with the one
4B model and the web app on 3211 (`NEXT_PUBLIC_API_BASE_URL=http://localhost:4410`,
`CORS_ORIGIN=http://localhost:3211,http://127.0.0.1:3211`) in the browser pane, so a change is
seen working, not only reported. The pane allows `localhost`, not `127.0.0.1`, for a second port.

## Smoke scripts in the repo

`npm run doctor` (offline check of everything the app needs), `npm run smoke:web-stack`,
`npm run smoke:video`; `GET /v1/system/operations` is the live version.
