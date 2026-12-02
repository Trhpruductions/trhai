// A live AETHQORIN to watch in the browser pane: the worktree's API on 4410 with only the 4B picture model
// (one model, machine access off, its own data and workspace), and the web app on 3211 pointed at it.
// Never beside a game or OBS; ends everything when it is stopped. Nothing here touches the real app's data.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, linkSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const repo = path.resolve(here, "..", "..");
const real = path.join(process.env.LOCALAPPDATA, "TRHAI", "runtime");
const root = path.join(here, "out", "live");
const modelId = "qwen3-vl-4b-abliterated";

const inTheWay = () => /^(cod|cod25-cod|obs64)\.exe/im.test(execFileSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8" }).replace(/"/g, ""));
if (inTheWay()) { console.log("NOT RUN: a game or OBS is open"); process.exit(2); }

for (const d of ["data", "ws", "runtime/models", "marker"]) mkdirSync(path.join(root, d), { recursive: true });
writeFileSync(path.join(root, ".env"), "");
const into = path.join(root, "runtime/models", modelId);
if (!existsSync(into)) {
  mkdirSync(into);
  for (const name of readdirSync(path.join(real, "models", modelId))) linkSync(path.join(real, "models", modelId, name), path.join(into, name));
}
const engineFolder = readdirSync(path.join(real, "engine"))[0];

const apiEnv = {
  ...process.env, PORT: "4410",
  TRHAI_DATA_DIR: `${root}/data`, TRHAI_DATA_KEY_FILE: `${root}/data.key`, TRHAI_ENV_FILE: `${root}/.env`, TRHAI_TRIAL_MARKER: `${root}/marker/t`,
  TRHAI_RUNTIME_DIR: `${root}/runtime`, TRHAI_ENGINE_EXE: path.join(real, "engine", engineFolder, "llama-server.exe"), TRHAI_ENGINE_PORT: "4141",
  TRHAI_REQUIRED_SETUP: "off", TRHAI_UPDATE_CHECK: "off", TRHAI_ARM_FILE: `${root}/arm.json`, ASCEND_WORKSPACE: `${root}/ws`, SCHEDULER: "off",
  TRHAI_MODEL_TIMEOUT_MS: "240000", TRHAI_ONE_MODEL: "on", TRHAI_MACHINE_ACCESS: "off", CORS_ORIGIN: "http://localhost:3211,http://127.0.0.1:3211"
};
delete apiEnv.TRHAI_PAYWALL;
const api = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: `${repo}/apps/api`, env: apiEnv, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
const web = spawn(process.execPath, [path.join(repo, "node_modules/next/dist/bin/next"), "dev", "-p", "3211"], {
  cwd: `${repo}/apps/trhai-web`, env: { ...process.env, NEXT_PUBLIC_API_BASE_URL: "http://localhost:4410" }, windowsHide: true, stdio: ["ignore", "inherit", "inherit"]
});

let ending = false;
const end = (why) => {
  if (ending) return;
  ending = true;
  console.log(`live stack ending: ${why}`);
  for (const child of [api, web]) { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } }
  process.exit(0);
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, () => end(signal));
process.on("exit", () => end("exit"));
api.on("exit", (code) => end(`api exited ${code}`));
web.on("exit", (code) => end(`web exited ${code}`));
setInterval(() => { try { if (inTheWay()) end("a game or OBS opened"); } catch { /* next time */ } }, 5000);
console.log(`live AETHQORIN: web http://localhost:3211 -> api http://127.0.0.1:4410, model ${modelId}, data in ${root}`);
