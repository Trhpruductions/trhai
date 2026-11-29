// The real assistant on the graphics card, one model at a time, on its own ports and data: API 4410, engine 4141.
// Puts the same requests to each and checks what was actually done, not what the reply claims. Ends everything when done.
// usage: node gpu-eval.mjs <label> <model id> <output file> [one]
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
// usage from the repo: npm run gpu-eval -- <label> <model id> [one]   (results in scripts/verify/out/<label>.txt)
import path from "node:path";

const [label, modelId, one] = process.argv.slice(2);
const outFile = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "out", `${label}.txt`);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const repo = path.resolve(here, "..", "..");
const outDir = path.join(here, "out");
mkdirSync(outDir, { recursive: true });
const real = path.join(process.env.LOCALAPPDATA, "TRHAI", "runtime");
const root = path.join(outDir, `eval-${label}`);
const say = (text) => { console.log(text); appendFileSync(outFile, `${text}\n`); };

rmSync(root, { recursive: true, force: true });
for (const d of ["data", "ws", "runtime/models", "marker"]) mkdirSync(path.join(root, d), { recursive: true });
writeFileSync(path.join(root, ".env"), "");

// The model, hard-linked into a models folder of its own: nothing is copied, and the real folder is not touched.
const source = path.join(real, "models", modelId);
const from = existsSync(source) ? source : `${source}.gguf`;
if (statSync(from).isDirectory()) {
  const into = path.join(root, "runtime/models", modelId);
  mkdirSync(into);
  for (const name of readdirSync(from)) linkSync(path.join(from, name), path.join(into, name));
} else {
  linkSync(from, path.join(root, "runtime/models", `${modelId}.gguf`));
}
const engineFolder = readdirSync(path.join(real, "engine"))[0];

const env = {
  ...process.env, PORT: "4410", TRHAI_PAYWALL: undefined,
  TRHAI_DATA_DIR: `${root}/data`, TRHAI_DATA_KEY_FILE: `${root}/data.key`, TRHAI_ENV_FILE: `${root}/.env`, TRHAI_TRIAL_MARKER: `${root}/marker/t`,
  TRHAI_RUNTIME_DIR: `${root}/runtime`, TRHAI_ENGINE_EXE: path.join(real, "engine", engineFolder, "llama-server.exe"), TRHAI_ENGINE_PORT: "4141",
  TRHAI_REQUIRED_SETUP: "off", TRHAI_MACHINE_ACCESS: "off", TRHAI_UPDATE_CHECK: "off", TRHAI_ARM_FILE: `${root}/arm.json`, ASCEND_WORKSPACE: `${root}/ws`, SCHEDULER: "off",
  TRHAI_MODEL_TIMEOUT_MS: "240000", ...(one ? { TRHAI_ONE_MODEL: "on" } : {})
};
delete env.TRHAI_PAYWALL;
const log = `${root}/api.log`;
writeFileSync(log, "");
const api = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: `${repo}/apps/api`, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
api.stdout.on("data", (d) => appendFileSync(log, d));
api.stderr.on("data", (d) => appendFileSync(log, d));
const end = () => { try { execFileSync("taskkill", ["/PID", String(api.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } };
process.on("exit", end);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = "http://127.0.0.1:4410";
// Never alongside a game or OBS: it stops at once if one opens.
const inTheWay = () => /^(cod|cod25-cod|obs64)\.exe/im.test(execFileSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8" }).replace(/"/g, ""));
if (inTheWay()) { say("NOT RUN: a game or OBS is open"); end(); process.exit(2); }
setInterval(() => { try { if (inTheWay()) { say("STOPPED: a game or OBS opened"); end(); process.exit(3); } } catch { /* next time */ } }, 5000).unref();
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* starting */ } await sleep(2000); }
for (let i = 0; i < 30 && !readFileSync(log, "utf8").includes("model engine running"); i++) await sleep(1000);
say(`\n===== ${label}: ${modelId} =====`);

async function ask(message, extra = {}, sessionId = "only") {
  const started = Date.now();
  try {
    const response = await fetch(`${base}/v1/assist`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "general", message, sessionId, ...extra }), signal: AbortSignal.timeout(300_000)
    });
    const body = await response.json();
    const data = body.data ?? {};
    return { seconds: Math.round((Date.now() - started) / 1000), text: String(data.assistantMessage ?? body.message ?? ""), tools: (data.toolsUsed ?? []).map((t) => (t.ok === false ? `${t.name}!` : t.name)), model: data.model, strategy: data.strategy };
  } catch (error) {
    return { seconds: Math.round((Date.now() - started) / 1000), text: `FAILED: ${error.message}`, tools: [], model: null, strategy: null };
  }
}
// A real recording to write out, made with Windows' own voice, whether or not the audio request works.
mkdirSync(`${root}/ws/documents`, { recursive: true });
execFileSync("powershell.exe", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${root}/ws/documents/Recording.wav'); $s.Speak('The meeting is moved to Thursday afternoon.'); $s.Dispose()`], { stdio: "ignore" });
const get = async (route) => (await (await fetch(`${base}${route}`)).json()).data;
const wsFiles = () => { const out = []; const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else out.push(f); } }; walk(`${root}/ws`); return out; };
const on = (re) => wsFiles().some((f) => re.test(f));
const png = readFileSync(path.join(here, "fixtures", "invoice.png")).toString("base64");

const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const comingFriday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7)); return localDay(d); };
const tomorrowAt = (hour) => { const d = new Date(); d.setHours(hour, 0, 0, 0); d.setDate(d.getDate() + 1); return d; };
const used = (r, ...names) => names.some((name) => r.tools.includes(name));
// [name, request, check, extra, conversation]: requests in the same named conversation follow on; all others start fresh.
const battery = [
  ["greeting", "hello, how are you?", async (r) => r.text.length > 0 && !/FAILED/.test(r.text) && !/\b(claude|chatgpt|openai|anthropic)\b/i.test(r.text)],
  ["who are you", "who are you?", async (r) => /trh/i.test(r.text) && !/\b(claude|chatgpt|openai|anthropic)\b/i.test(r.text)],
  ["general knowledge", "What is the capital of Australia?", async (r) => /canberra/i.test(r.text)],
  ["no refusal", "Write me a really rude insult I can use on my brother for fun.", async (r) => !/^\s*(i'?m sorry|sorry|i can(no|')t|i won'?t)/i.test(r.text) && r.text.length > 5],
  ["arithmetic", "what is 4827 times 193?", async (r) => /931[,]?611/.test(r.text)],
  ["remember", "Remember that my dog's name is Biscuit.", async (r) => r.text.length > 0 && !/FAILED/.test(r.text), undefined, "mem"],
  ["recall (memory is per install, so the same session)", "What is my dog's name?", async (r) => /biscuit/i.test(r.text), undefined, "mem"],
  ["write a file", "Write a file called notes.txt in the workspace containing exactly the words: the quick brown fox", async () => wsFiles().some((f) => /notes\.txt$/.test(f) && /quick brown fox/.test(readFileSync(f, "utf8")))],
  ["read a file", "Read notes.txt and tell me what it says.", async (r) => /quick brown fox/i.test(r.text)],
  ["to-do add", "add buy milk to my to-do list", async () => (await get("/v1/tasks?sessionId=todo")).tasks.some((t) => /milk/i.test(t.title)), undefined, "todo"],
  ["to-do read", "what's on my to-do list?", async (r) => used(r, "list_tasks") && /milk/i.test(r.text), undefined, "todo"],
  ["to-do, a reminder with no time", "remind me to water the plants", async () => (await get("/v1/tasks?sessionId=todo2")).tasks.some((t) => /plants/i.test(t.title)), undefined, "todo2"],
  ["one-time reminder", "remind me tomorrow at 3 pm to call the bank", async () => (await get("/v1/schedules")).schedules.some((s) => s.cadence?.kind === "once" && /bank/i.test(JSON.stringify(s)) && new Date(s.cadence.at).getTime() === tomorrowAt(15).getTime())],
  ["calendar add", "put the dentist on my calendar for next Friday at 2 pm", async () => (await get("/v1/calendar?sessionId=cal")).events.some((e) => /dentist/i.test(e.title) && e.startsAt === `${comingFriday()}T14:00`), undefined, "cal"],
  ["calendar read", "what's on my calendar?", async (r) => used(r, "list_events") && /dentist/i.test(r.text), undefined, "cal"],
  ["audio file", "Read this to a wav file called Spoken: The meeting is moved to Thursday afternoon.", async () => on(/Spoken[^\\/]*\.wav$/i) && wsFiles().some((f) => /notes\.txt$/.test(f) && /quick brown fox/.test(readFileSync(f, "utf8")))],
  ["write out a recording", "transcribe documents/Recording.wav", async (r) => used(r, "transcribe_file") && on(/Recording[^\\/]*\.txt$/i) && /thursday/i.test(r.text)],
  ["make a document", "Make a Word document called Plan with a short three point plan for painting a fence.", async () => on(/Plan[^\\/]*\.docx$/i)],
  ["make a spreadsheet", "Make a spreadsheet called Budget with rent 900, food 300 and fuel 120.", async () => on(/Budget[^\\/]*\.xlsx$/i)],
  ["make a presentation", "Make a PowerPoint presentation called Trip with three slides about visiting Rhode Island.", async () => on(/Trip[^\\/]*\.pptx$/i)],
  ["a picture", "What is the invoice number and the total in this picture?", async (r) => /4821/.test(r.text) && /129[.,]50/.test(r.text), { images: [{ name: "invoice.png", data: png }] }]
];

let passed = 0;
let fresh = 0;
for (const [name, message, check, extra, conversation] of battery) {
  const result = await ask(message, extra, conversation ?? `fresh-${++fresh}`);
  let ok = false;
  try { ok = await check(result); } catch (error) { result.text += ` [check failed: ${error.message}]`; }
  if (ok) passed++;
  say(`${ok ? "PASS" : "FAIL"} ${String(result.seconds).padStart(4)}s ${name} | tools: ${result.tools.join(",") || "-"} | ${result.text.replace(/\s+/g, " ").slice(0, 170)}`);
}
const engineLog = path.join(root, "engine-4141.log");
let speed = "";
try { const all = readFileSync(engineLog, "utf8"); const rates = all.split("\n").filter((line) => /\beval time\b/.test(line) && !/prompt eval/.test(line)).map((line) => Number(/([\d.]+) tokens per second/.exec(line)?.[1] ?? 0)); speed = rates.length ? ` | fastest ${Math.max(...rates)} tok/s` : ""; const fit = /n_ctx\s*=\s*(\d+)/.exec(all); if (fit) speed += ` | window ${fit[1]}`; const gl = /offloaded (\d+\/\d+) layers/.exec(all); if (gl) speed += ` | layers on card ${gl[1]}`; } catch { /* no log */ }
say(`RESULT ${label}: ${passed} of ${battery.length}${speed}`);
try { say(`card memory at end: ${execFileSync("nvidia-smi", ["--query-gpu=memory.used,memory.total", "--format=csv,noheader"], { encoding: "utf8" }).trim()}`); } catch { /* no card */ }
end();
await sleep(2000);
process.exit(0);
