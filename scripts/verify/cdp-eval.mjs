// Evaluates one expression (a promise is awaited) in the first page of the app listening on DevTools port 9333.
// usage: node cdp-eval.mjs "<expression>"
const [expression] = process.argv.slice(2);
const targets = await (await fetch("http://127.0.0.1:9333/json", { signal: AbortSignal.timeout(3000) })).json();
const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
if (!page) { console.log("no page"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
const result = await new Promise((resolve) => {
  ws.addEventListener("message", (event) => { const m = JSON.parse(event.data); if (m.id === 1) resolve(m.result?.result?.value ?? m.result?.exceptionDetails?.text ?? JSON.stringify(m.result)); });
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
});
console.log(typeof result === "string" ? result : JSON.stringify(result));
ws.close();
