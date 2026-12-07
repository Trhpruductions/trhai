# scripts/verify

The checks above unit tests: a real model on the graphics card, the published installer, the installed
program's own window, and a live stack to watch. Each writes under `scripts/verify/out/` (ignored by git)
and nowhere else; each isolates its data, workspace and runtime from the real app; each stops what it
started. They were session scratch files until 2026-11-29 (TESTING.md explains the levels).

| Script | Run | What it does |
|---|---|---|
| `gpu-eval.mjs` | `npm run gpu-eval -- <label> <model id> [one]` | Starts an isolated API (4410) and engine (4141) with the named model hard-linked into its own models folder, puts 21 requests to it in separate conversations, and judges each by what really happened (the task in the store, the file on disk, the schedule saved). `one` sets `TRHAI_ONE_MODEL=on`. Refuses to run, and stops, when a game or OBS is open. Results: `out/<label>.txt`. Needs `fixtures/invoice.png` for the picture request. |
| `release-check.mjs` | `npm run release:check -- v0.1.12` | Reads the GitHub release: assets, the required-update line, latest.yml's version/size/sha512 against the Setup file, sha256 in SHA256SUMS.txt. Downloads to `out/release-<tag>/`. |
| `launch-app-isolated.mjs` | `node scripts/verify/launch-app-isolated.mjs` | Starts the INSTALLED app as a separate instance (own profile, data, workspace, no engine, DevTools on 9333) so its window can be read while, for example, it takes an update. |
| `launch-app-real.mjs` | `node scripts/verify/launch-app-real.mjs` | Starts the installed app on its real data with DevTools on 9333 and its console in `out/real-app.log`. Back up the data first. |
| `cdp-read.mjs` | `npm run verify:window -- <wanted version> [minutes]` | Reads the window on 9333 every 20 s: the text on screen and the update notes in localStorage, until the installed exe is the wanted version. |
| `cdp-eval.mjs` | `node scripts/verify/cdp-eval.mjs "<expression>"` | Evaluates one expression in the window on 9333 (a promise is awaited). `fetch("http://127.0.0.1:4000/health").then(r => r.status)` is how the 0.1.10 lock-out was confirmed. |
| `bundle-smoke.mjs` | `npm run build`, `npm run bundle --workspace @ascend/api`, then `npm run verify:bundle` | Starts the two services as the installed app runs them, on free ports, with an empty data folder in the temp folder and no model engine: the bundled API (`apps/api/dist/server.mjs`) and the standalone web build served by `serve.mjs`. Six checks: `/health` answers; a request from the installed window's own origin (`127.0.0.1:3210`, marked cross-site) is answered; a request from another site is refused; a two-step request is done; the web server serves the app's page; a script and a stylesheet that page names are served. Stops both and removes the folder. Runs in CI on every pull request. No model, no graphics card, no window. |
| `packaged-smoke.mjs` | `npm run package:win`, then `npm run verify:packaged` | Starts the packaged app itself, `apps/desktop/release/win-unpacked/TRH AI.exe`, with its profile, workspace and runtime in the temp folder, no model engine, the update check off and DevTools on a free port. Nine checks: the app starts its own API (4000); it keeps its data in the profile it was given; it starts its own web server (3210) with the app's page; a script and a stylesheet are served; the window opens on that page; the window has its desktop bridge; a request from inside the window reaches the API; the start-up screen leaves; closing the window stops both services. Saves `out/packaged-window.png`, then stops every process from that folder and removes the temp folder. Refuses to run when port 4000 or 3210 is taken (a running copy) or when OBS or a game is open (it opens a real window). Runs in CI on every pull request and in the Release workflow before publishing. |
| `cdp.mjs` | (imported) | The DevTools calls `packaged-smoke.mjs` uses: list the pages, evaluate an expression, take a picture, close the page. |
| `live-stack.mjs` | `npm run live` | The worktree's API on 4410 with the one 4B model and the web app on 3211 pointed at it, for the browser pane. `localhost`, not `127.0.0.1`, for a second port there. |

Rules: ask before a run on the card; nothing while OBS or a game is open (the scripts check); never
leave a model or server running; `TRHAI_MACHINE_ACCESS=off` is set by every stack here so a made file
cannot land in the real Documents folder (it did once).
