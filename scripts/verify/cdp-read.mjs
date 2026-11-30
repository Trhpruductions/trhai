// Reads the installed app's window over Chrome DevTools (started with --remote-debugging-port=9333): the text on
// screen and the update notes in localStorage, every 20 s, until the exe is the wanted version or time runs out.
// usage: node cdp-read.mjs <wanted version> [minutes]
import { execFileSync } from "node:child_process";
import path from "node:path";

const [wanted, minutes = "10"] = process.argv.slice(2);
const exe = path.join(process.env.LOCALAPPDATA, "Programs", "trh-ai", "TRH AI.exe");
const version = () => { try { return execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim(); } catch { return "?"; } };

async function readWindow() {
  const targets = await (await fetch("http://127.0.0.1:9333/json", { signal: AbortSignal.timeout(3000) })).json();
  const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!page) return "no page target";
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const evaluate = (expression) => new Promise((resolve) => {
    const id = Math.floor(Math.random() * 1e9);
    const onMessage = (event) => { const m = JSON.parse(event.data); if (m.id === id) { ws.removeEventListener("message", onMessage); resolve(m.result?.result?.value ?? m.result?.exceptionDetails?.text ?? ""); } };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
  });
  const text = await evaluate(`(() => { const d = document.querySelector('[role="dialog"], [data-required-update], .required-update'); const t = (d ?? document.body).innerText || ""; return t.replace(/\\s+/g, " ").slice(0, 700); })()`);
  const notes = await evaluate(`JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter((k) => /update|session/i.test(k)).map((k) => [k, localStorage.getItem(k)])))`);
  const url = await evaluate("location.href");
  ws.close();
  return `${url}\n  screen: ${text}\n  notes: ${notes}`;
}

const started = Date.now();
let last = "";
for (;;) {
  let line;
  try { line = await readWindow(); } catch (error) { line = `window: ${String(error.message ?? error).slice(0, 60)}`; }
  const stamp = `${new Date().toLocaleTimeString()} exe=${version()}`;
  if (line !== last) console.log(`${stamp}\n  ${line}`);
  last = line;
  if (version() === wanted) { console.log(`installed ${wanted}`); break; }
  if (Date.now() - started > Number(minutes) * 60_000) { console.log("OUT OF TIME"); process.exit(4); }
  await new Promise((r) => setTimeout(r, 20_000));
}
