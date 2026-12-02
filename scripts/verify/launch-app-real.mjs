// Starts the installed AETHQORIN on its REAL data, detached, with a DevTools port and its console written to
// real-app.log beside this script, so the window's own requests can be seen. Nothing else is changed.
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const exe = path.join(process.env.LOCALAPPDATA, "Programs", "trh-ai", "TRH AI.exe");
mkdirSync(path.join(here, "out"), { recursive: true });
const log = openSync(path.join(here, "out", "real-app.log"), "w");
const env = { ...process.env, ELECTRON_ENABLE_LOGGING: "1" };
const child = spawn(exe, ["--remote-debugging-port=9333"], { detached: true, stdio: ["ignore", log, log], cwd: path.dirname(exe), env });
child.on("error", (error) => { console.log(`could not start: ${error.message}`); process.exit(1); });
child.unref();
console.log(`started pid ${child.pid}; console in ${path.join(here, "real-app.log")}`);
