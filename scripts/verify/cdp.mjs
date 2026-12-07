// The few DevTools-protocol calls the window checks need: find a page, run an expression in it,
// take a picture of it, ask it to close. Node's own fetch and WebSocket; nothing to install.
//
// The port is the one the app was started with (--remote-debugging-port). Used by packaged-smoke.mjs.

/** The pages open in the app on this DevTools port; an empty list while it is not answering yet. */
export async function pages(port) {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
    return targets.filter((target) => target.type === "page" && target.webSocketDebuggerUrl);
  } catch {
    return [];
  }
}

/** One command to one page, on a connection of its own. Rejects on a protocol error or after the time allowed. */
export function send(page, method, params = {}, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    const timer = setTimeout(() => { socket.close(); reject(new Error(`${method}: no answer in ${timeoutMs} ms`)); }, timeoutMs);
    const settle = (finish, value) => { clearTimeout(timer); try { socket.close(); } catch { /* closed already */ } finish(value); };
    socket.addEventListener("error", () => settle(reject, new Error(`${method}: the DevTools connection failed`)));
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method, params })));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      if (message.error) settle(reject, new Error(`${method}: ${message.error.message}`));
      else settle(resolve, message.result);
    });
  });
}

/** The value of an expression in the page; a promise is awaited. Throws with the page's own error text when it throws. */
export async function evaluate(page, expression, timeoutMs = 20000) {
  const result = await send(page, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "the expression threw");
  }
  return result.result?.value;
}

/** A PNG of what the page is showing. */
export async function screenshot(page) {
  const result = await send(page, "Page.captureScreenshot", { format: "png" }, 30000);
  return Buffer.from(result.data, "base64");
}

/** Ask the page to close, as its close button would. The answer can be lost when the app goes at once; that is not a failure. */
export async function closePage(page) {
  try { await send(page, "Page.close", {}, 5000); } catch { /* the window went before it answered */ }
}
