import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./server.js";
import { startScheduler, stopScheduler } from "./services/scheduler.js";
import { noteListening } from "./services/runtimeStatus.js";
import { startEngine, stopEngine } from "./services/modelEngine.js";
import { hardwareDefaults, readHardware } from "./services/modelSetup.js";
import { startRequiredSetup } from "./services/requiredSetup.js";
import { listenOn, listenPlan, type Listener } from "./services/networkAccess.js";
import { encryptPlainStores } from "./services/dataInventory.js";
import { licenseStatus } from "./services/licensing.js";
import { describeWarmUp, warmUpEngine } from "./services/warmUp.js";
import { sweepOldWork } from "./services/workFolders.js";
import { placeNewWorkspace } from "./services/storagePlacement.js";
import { defaultWorkspaceRoot } from "./services/workspace.js";
import { refreshUnrealBridgeCredential } from "./services/unrealBridgeCredential.js";

/**
 * Find .env by walking up from this file, not from the working directory.
 *
 * `dotenv.config({ path: ".env" })` resolves that relative path against
 * process.cwd(). The file lives at the repo root; npm runs a workspace script
 * with cwd set to the workspace, so `npm start` ran the API from apps/api and
 * loaded nothing at all. dotenv said so on every boot - "injected env (0) from
 * .env" - and (0) is the whole story.
 *
 * Seven settings were being ignored in normal operation: NODE_ENV, PORT,
 * CORS_ORIGIN, VITE_API_BASE_URL, DESKTOP_START_URL, API_STORAGE_BACKEND and
 * OLLAMA_MODEL. The visible symptom was the model: .env pins
 * qwen2.5-coder:7b, that is installed, and the app was answering on
 * vexora:latest - a 1.9GB model instead of the 4.7GB one that was asked for,
 * because with OLLAMA_MODEL unset pickModel falls through to the preference
 * list. Bad output that looked like a bad model was a bad config load.
 *
 * Walking up from import.meta.url is stable wherever the process is started:
 * the file's position relative to the repo root does not change, and the
 * working directory does.
 */
function findEnvFile(name: string): string | undefined {
  // An installed copy has no repo to walk; the desktop shell names the file.
  const named = process.env.TRHAI_ENV_FILE?.trim();
  if (named) return existsSync(named) ? named : undefined;

  let directory = path.dirname(fileURLToPath(import.meta.url));

  // apps/api/src -> apps/api -> apps -> repo root is three; a few more in hand
  // costs nothing and survives the file moving one level.
  for (let hops = 0; hops < 6; hops += 1) {
    const candidate = path.join(directory, name);
    if (existsSync(candidate)) return candidate;

    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  return undefined;
}

const envFile = findEnvFile(process.env.NODE_ENV === "test" ? ".env.test" : ".env");
if (envFile) dotenv.config({ path: envFile });

// Settings that suit this PC, for whatever .env leaves unset: an installed copy
// has no .env at all, and a PC without a graphics card needs a capped context
// window, a longer wait for a reply and a smaller model (modelSetup.ts says why).
const suited = hardwareDefaults(readHardware(), process.env);
for (const [key, value] of Object.entries(suited)) process.env[key] = value;
if (Object.keys(suited).length) console.log(`ascend-api suited to this PC: ${Object.entries(suited).map(([key, value]) => `${key}=${value}`).join(", ")}`);

// Before any store loads, and after .env (which may hold TRHAI_DATA_KEY): a
// store still kept as plain JSON from before encryption is rewritten encrypted.
const atRest = encryptPlainStores();
if (atRest.encrypted.length) console.log(`ascend-api encrypted ${atRest.encrypted.join(", ")}, which had been stored as plain text`);
for (const { name, reason } of atRest.failed) console.warn(`ascend-api could not encrypt ${name}: ${reason}`);

// A new copy's workspace (pictures, music videos, the apps it builds) goes on the drive with the
// most room before anything is saved in it, the usual path a junction to it (storagePlacement.ts).
// Here and not in the tests' apps: a test must never make a folder on another drive.
if (!process.env.ASCEND_WORKSPACE?.trim()) {
  try {
    const placed = placeNewWorkspace(defaultWorkspaceRoot());
    if (placed) console.log(`ascend-api put the new workspace on the drive with the most room: ${placed}`);
  } catch (error) {
    console.warn(`ascend-api left the workspace where it is: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Only for someone who has used the Unreal bridge before, and never holding up the start.
void refreshUnrealBridgeCredential().catch((error) => {
  console.warn(`ascend-api could not refresh the Unreal Bridge credential: ${error instanceof Error ? error.message : String(error)}`);
});

const port = Number(process.env.PORT ?? 4000);
// This PC's own addresses only, unless ASCEND_NETWORK_ACCESS lets other devices
// in - see networkAccess.ts for why it used to be every address and is not.
const plan = listenPlan();
const app = createApp({ otherDevices: plan.otherDevices });
let listeners: Listener[] = [];

listenOn(() => createServer(app), port, plan.hosts).then(({ listeners: bound, skipped }) => {
  listeners = bound;
  const where = bound.map(({ address }) => (address.family === "IPv6" ? `[${address.address}]` : address.address)).join(" and ");
  console.log(`ascend-api listening on ${where}, port ${port}${plan.otherDevices ? " (other devices need the access key)" : " (this PC only)"}`);
  for (const { host, reason } of skipped) console.log(`ascend-api is not listening on ${host}: ${reason}`);
  // What it actually bound to, for the Network workspace to report.
  noteListening(bound.map(({ address }) => address), { keyRequired: plan.otherDevices });
  // Started here rather than in createApp(): the test suite builds an app on
  // almost every file, and a live scheduler there would fire real assistant
  // requests at the local model during a test run. SCHEDULER=off disables it
  // for anyone who wants the API without the timers.
  if (process.env.SCHEDULER !== "off") startScheduler();
  // Working folders a crash left on the roomiest drive, a day old or more (workFolders.ts). Here and
  // not in createApp, for the reason the scheduler is: a test must never remove anything on a drive.
  try {
    const swept = sweepOldWork();
    if (swept.length) console.log(`ascend-api removed ${swept.length} working folder${swept.length === 1 ? "" : "s"} a crash left behind`);
  } catch (error) {
    console.warn(`ascend-api could not look for old working folders: ${error instanceof Error ? error.message : String(error)}`);
  }
  // The model engine, started here for the reason the scheduler is: the test
  // suite builds an app on almost every file, and none of them should start
  // llama.cpp. Not waited for: the API answers at once, and says the engine
  // is starting until it is up. TRHAI_ENGINE=off leaves it to whoever runs one.
  if (process.env.TRHAI_ENGINE !== "off") {
    void startEngine().then((engine) => {
      console.log(engine.status === "running"
        ? `model engine running at ${engine.url} (llama.cpp ${engine.build ?? "of an unknown build"}, ${engine.models} model${engine.models === 1 ? "" : "s"})`
        : engine.status === "external"
          ? `model engine: using the one at ${engine.url}`
          : `model engine not running: ${engine.reason}`);
      // So the first question does not pay for reading the whole prompt (see
      // warmUp.ts). Only this process's own engine, and not while the trial
      // has ended and nothing new can be asked anyway. On a PC with a graphics
      // card the warm-up itself declines: starting is not needing (loadsAtStart).
      if (engine.status === "running" && !licenseStatus().locked) {
        void warmUpEngine({ reason: "start" }).then((result) => console.log(describeWarmUp(result)));
      }
    });
  }
  // What an update brings that has to be installed too - the models, the voices,
  // the other tools - fetched by the service itself on a copy that is already
  // set up (requiredSetup.ts). A little after start, so the window is up before
  // the downloads begin. Started here for the reason the engine is: a test that
  // builds an app must never download anything. TRHAI_REQUIRED_SETUP=off leaves it out.
  if (process.env.TRHAI_REQUIRED_SETUP !== "off") {
    setTimeout(() => {
      const started = startRequiredSetup({ manual: false });
      console.log(started.started
        ? `required setup started: ${started.job.steps.map((step) => step.label).join("; ")}`
        : `required setup not started: ${started.message}`);
    }, 15_000).unref();
  }
}).catch((error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use.`);
    process.exit(1);
  }
  console.error(`ascend-api could not start: ${error.message}`);
  process.exit(1);
});

// Shut down on purpose rather than by being killed.
//
// stopScheduler() existed and nothing ever called it, and there was no signal
// handling at all: Ctrl+C dropped whatever requests were in flight and killed
// any scheduled run at whatever line it had reached. claimRun() means a run
// interrupted that way is not replayed on restart, which is the right safety
// net - but relying on the safety net for the ordinary case of stopping the
// app is not the same as stopping cleanly.
//
// Windows force-kills (Stop-Process -Force, and what the desktop shell does to
// its own children) cannot be caught by anything, so this does not cover every
// exit. It covers the one a person actually performs.
let shuttingDown = false;

function shutdown(signal: string): void {
  // Two Ctrl+Cs should not run this twice; the second is usually someone
  // deciding the first did not work, so it exits immediately instead.
  if (shuttingDown) {
    process.exit(1);
  }
  shuttingDown = true;

  stopScheduler();
  // The engine and the model it holds go with the API: nothing else would
  // stop them, and the model keeps the graphics card's memory until they do.
  stopEngine();
  let open = listeners.length;
  const closed = () => {
    console.log(`ascend-api stopped (${signal})`);
    process.exit(0);
  };
  if (open === 0) closed();
  for (const { server } of listeners) {
    server.close(() => {
      open -= 1;
      if (open === 0) closed();
    });
  }

  // A request that never finishes must not hold the process open forever.
  const forced = setTimeout(() => {
    console.error("ascend-api forced exit: connections still open after 5s");
    process.exit(1);
  }, 5000);
  // Do not let this timer itself be the reason the process stays alive.
  forced.unref();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => shutdown(signal));
}

// Every other way out that runs code at all - an uncaught error, the port
// already taken. A no-op when shutdown() has already stopped it. A kill that
// runs no code is covered at the next start: see leftoverEngine in modelEngine.ts.
process.on("exit", () => stopEngine());
