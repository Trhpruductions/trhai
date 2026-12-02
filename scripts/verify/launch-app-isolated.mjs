// Starts the INSTALLED AETHQORIN as a separate instance: its own Electron profile, data folder and workspace, no engine
// (so no model and nothing on the graphics card), with a DevTools port so its screen can be read. The updater is the
// real one, against the real GitHub release, so a required update really downloads and installs the real program.
// Its console goes to upd/app.log.
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const root = path.join(here, "out", "upd");
for (const d of ["data", "ws", "profile", "runtime/models"]) mkdirSync(path.join(root, d), { recursive: true });
const exe = path.join(process.env.LOCALAPPDATA, "Programs", "trh-ai", "TRH AI.exe");
const log = openSync(path.join(root, "app.log"), "a");
const env = {
  ...process.env,
  ELECTRON_ENABLE_LOGGING: "1",
  TRHAI_DATA_DIR: path.join(root, "data"), TRHAI_DATA_KEY_FILE: path.join(root, "data.key"), TRHAI_ENV_FILE: path.join(root, ".env"),
  TRHAI_TRIAL_MARKER: path.join(root, "marker"), ASCEND_WORKSPACE: path.join(root, "ws"), TRHAI_RUNTIME_DIR: path.join(root, "runtime"),
  TRHAI_ENGINE: "off", TRHAI_REQUIRED_SETUP: "off", TRHAI_MACHINE_ACCESS: "off", SCHEDULER: "off"
};
delete env.TRHAI_UPDATE_CHECK;
delete env.TRHAI_DESKTOP_UPDATE_URL;
const child = spawn(exe, ["--remote-debugging-port=9333", `--user-data-dir=${path.join(root, "profile")}`], { detached: true, stdio: ["ignore", log, log], cwd: path.dirname(exe), env });
child.on("error", (error) => { console.log(`could not start: ${error.message}`); process.exit(1); });
child.unref();
console.log(`started pid ${child.pid}; log ${path.join(root, "app.log")}`);
