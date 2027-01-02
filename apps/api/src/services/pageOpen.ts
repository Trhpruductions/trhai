// Opens a project's page in a browser nobody sees, before and after a change, and says what differs.
//
// Seen on 2026-12-31: asked for a "todos left" line, the model wrote one that says 0 with three todos
// on the list. The files read and matched each other, so the task said "All steps are done".
//
// The page is opened from a copy of the project, so whatever it or its server writes is thrown away.
// The browser is the one already on the PC (Edge, or Chrome), with a profile of its own, no graphics
// card, and no way to the internet.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect, createServer as createSocket } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { childEnvironment } from "./childEnv.js";
import { skippedFolders } from "./taskSnapshot.js";

/** What opening a page showed. */
export type Seen = {
  /** Script errors, errors it printed, and its own files or addresses that answered badly. */
  errors: string[];
  /** The text on it, line by line. */
  lines: string[];
  /** How many rows each of its tables and lists shows. */
  lists: number[];
  /** Its rows can be ticked or struck off, so fewer "left" than rows is as it should be. */
  ticked: boolean;
  /** Its boxes and buttons, to tell the new ones. */
  controls: string[];
  /** It asked for something on the internet, which it was not given. */
  offline: boolean;
  /** A new button that, pressed, takes most of the page away and puts nothing in its place. */
  blanked?: string;
  /** What adding items to it and reloading showed about a number it counts. */
  counting?: Counting;
};

export type Counting = { wrong: string } | { followed: true } | { untried: string };

export type PageCheck = {
  /** What the change broke: enough to send it back. */
  broken: string[];
  /** What looks wrong without being an error. */
  doubts: string[];
  /** What to tell the person about a page with neither. Empty when there was no page to open. */
  note: string;
};

export const openedWords = "I opened the page";

const nothing: PageCheck = { broken: [], doubts: [], note: "" };
const settleMs = 700;
const loadMs = 10_000;

/** The browser to open pages in, or null when there is none or it is switched off. */
export function pageBrowser(env: NodeJS.ProcessEnv = process.env): string | null {
  const set = env.TRHAI_PAGE_BROWSER?.trim();
  if (set === "off") return null;
  if (set) return existsSync(set) ? set : null;
  const roots = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((root): root is string => Boolean(root));
  const names = process.platform === "win32"
    ? roots.flatMap((root) => [path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(root, "Google", "Chrome", "Application", "chrome.exe")])
    : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  return names.find((name) => existsSync(name)) ?? null;
}

/** Every file of a folder that a page or its server could want, by its path from the folder. */
export function filesOf(folder: string): string[] {
  const found: string[] = [];
  let total = 0;
  const walk = (prefix: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(path.join(folder, prefix), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= 3000) return;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (depth < 8 && !skippedFolders.has(entry.name)) walk(relative, depth + 1);
      } else if (entry.isFile()) {
        try {
          const { size } = statSync(path.join(folder, relative));
          if (size > 5_000_000 || total + size > 100_000_000) continue;
          total += size;
          found.push(relative);
        } catch { /* unreadable: the page could not have it either */ }
      }
    }
  };
  walk("", 0);
  return found;
}

const readText = (file: string): string => {
  try {
    return readFileSync(file, "utf8").slice(0, 300_000);
  } catch {
    return "";
  }
};

/** The program that serves the project's page, when it has one of its own. */
export function serverScript(folder: string): string | null {
  const serves = (relative: string): boolean => {
    const text = readText(path.join(folder, relative));
    return /\.listen\s*\(/.test(text) && /\bcreateServer\s*\(|\bexpress\s*\(/.test(text);
  };
  const scripts = filesOf(folder).filter((file) => /\.[cm]?js$/i.test(file) && !/(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\./i.test(file));
  let started: string | undefined;
  try {
    const manifest = JSON.parse(readText(path.join(folder, "package.json")) || "{}") as { scripts?: { start?: string } };
    started = /^node\s+(?:\.\/)?([^\s]+\.[cm]?js)\s*$/.exec(manifest.scripts?.start ?? "")?.[1];
  } catch { /* a manifest that does not read names no server */ }
  const order = [started, "server.js", "app.js", "index.js", ...scripts.filter((file) => file.split("/").length <= 2)];
  return order.find((file): file is string => Boolean(file) && scripts.includes(file!) && serves(file!)) ?? null;
}

const mainPage = (files: string[]): string | null => {
  const pages = files.filter((file) => /\.html?$/i.test(file));
  return ["index.html", "public/index.html", "src/index.html"].find((page) => pages.includes(page))
    ?? pages.find((page) => page.split("/").length <= 2) ?? null;
};

/** A page written for a build tool does not run as it stands: opening it would show nothing either way. */
function needsBuild(folder: string, page: string): boolean {
  if (/<script\b[^>]*\bsrc\s*=\s*["'][^"']+\.(?:jsx|tsx?)["']/i.test(readText(path.join(folder, page)))) return true;
  try {
    const manifest = JSON.parse(readText(path.join(folder, "package.json")) || "{}") as { dependencies?: object; devDependencies?: object };
    const used = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    return ["vite", "next", "react-scripts", "webpack", "parcel", "@angular/core"].some((name) => used.includes(name));
  } catch {
    return false;
  }
}

/** Whether checking this project's page means starting a server the project wrote. */
export const needsItsServer = (folder: string): boolean => mainPage(filesOf(folder)) !== null && serverScript(folder) !== null;

const types: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", js: "text/javascript", mjs: "text/javascript", cjs: "text/javascript",
  css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", ico: "image/x-icon", wasm: "application/wasm", txt: "text/plain; charset=utf-8", mp3: "audio/mpeg", wav: "audio/wav"
};

function staticServer(folder: string): Promise<{ server: Server; port: number }> {
  const server = createServer((request, response) => {
    let asked = "";
    try {
      asked = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname).replace(/^\/+/, "");
    } catch { /* an address that does not read finds nothing */ }
    const file = path.resolve(folder, asked || "index.html");
    if (!file.startsWith(path.resolve(folder) + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, { "content-type": types[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as { port: number }).port }));
  });
}

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const socket = createSocket();
  socket.once("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const { port } = socket.address() as { port: number };
    socket.close(() => resolve(port));
  });
});

const listening = (port: number): Promise<boolean> => new Promise((resolve) => {
  const socket = connect({ port, host: "localhost" });
  const answer = (yes: boolean) => { socket.destroy(); resolve(yes); };
  socket.setTimeout(500, () => answer(false));
  socket.once("connect", () => answer(true));
  socket.once("error", () => answer(false));
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ends a program started here, and whatever it started, then waits for it to be gone. */
async function end(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const gone = new Promise((resolve) => child.once("exit", resolve));
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
  else child.kill("SIGKILL");
  await Promise.race([gone, pause(3000)]);
}

const quietly = (pid: number | undefined): void => {
  try {
    if (pid) os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch { /* it runs at the usual priority */ }
};

/** Starts the project's own server on a copy of it. It answers at the port given back, or says why not. */
async function startServer(folder: string, script: string): Promise<{ child: ChildProcess; port: number } | { failed: string }> {
  // A port written into the program is only believed when nothing else held it before this started:
  // otherwise the page opened could be another program's.
  const written: number[] = [];
  for (const found of readText(path.join(folder, script)).matchAll(/(?:listen\s*\(\s*|(?:\|\||\?\?)\s*)(\d{4,5})\b/g)) {
    const port = Number(found[1]);
    if (port < 65_536 && !(await listening(port))) written.push(port);
  }
  const given = await freePort();
  const child = spawn(process.execPath, [script], {
    cwd: folder, env: { ...childEnvironment(), PORT: String(given) }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true
  });
  quietly(child.pid);
  let said = "";
  child.stderr?.on("data", (chunk) => { said = `${said}${chunk}`.slice(-4000); });
  child.on("error", (error) => { said += error.message; });
  for (const started = Date.now(); Date.now() - started < 8000;) {
    if (child.exitCode !== null) break;
    for (const port of [given, ...written]) if (await listening(port)) return { child, port };
    await pause(150);
  }
  const why = /^\w*Error(?: \[\w+\])?: .+$/m.exec(said)?.[0] ?? (child.exitCode !== null ? `it stopped with code ${child.exitCode}` : "it never answered");
  await end(child);
  return { failed: `${script} does not start: ${why.slice(0, 200)}` };
}

/** The parts of the browser's events and answers that are read here; each event carries only some of them. */
type Params = {
  type?: string;
  requestId?: string;
  request: { url: string };
  response: { url: string; status: number };
  exceptionDetails: { text?: string; url?: string; lineNumber: number; exception?: { description?: string } };
  args: Array<{ value?: unknown; description?: string }>;
};
type Answer = { targetId?: string; sessionId?: string; result?: { value?: unknown } };
type Message = { id?: number; method?: string; params?: Params; result?: Answer; error?: { message: string }; sessionId?: string };

/** A browser driven over the two pipes it opens for that, so no port is opened for another program to use. */
class Browser {
  private next = 1;
  private waiting = new Map<number, { resolve: (value: Answer) => void; reject: (error: Error) => void }>();
  private buffer = "";
  onEvent: (message: Message) => void = () => {};

  private constructor(private child: ChildProcess, private profile: string) {
    const out = child.stdio[4] as Readable;
    out.setEncoding("utf8");
    out.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (let at = this.buffer.indexOf("\0"); at >= 0; at = this.buffer.indexOf("\0")) {
        const text = this.buffer.slice(0, at);
        this.buffer = this.buffer.slice(at + 1);
        const message = JSON.parse(text) as Message;
        const asked = message.id ? this.waiting.get(message.id) : undefined;
        if (!asked) { this.onEvent(message); continue; }
        this.waiting.delete(message.id!);
        if (message.error) asked.reject(new Error(message.error.message));
        else asked.resolve(message.result ?? {});
      }
    });
    const fail = () => {
      for (const asked of this.waiting.values()) asked.reject(new Error("the browser closed"));
      this.waiting.clear();
    };
    child.on("exit", fail);
    child.on("error", fail);
    (child.stdio[3] as Writable).on("error", fail);
  }

  static start(program: string): Browser {
    const profile = mkdtempSync(path.join(os.tmpdir(), "trhai-browser-"));
    const child = spawn(program, [
      "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--disable-gpu", "--mute-audio",
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking",
      // Every address but this PC's own goes nowhere: checking a page sends nothing out.
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--no-proxy-server", "about:blank"
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], env: childEnvironment(), windowsHide: true });
    quietly(child.pid);
    return new Browser(child, profile);
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<Answer> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`the browser did not answer ${method}`)); }, loadMs);
      this.waiting.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      (this.child.stdio[3] as Writable).write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }

  async close(): Promise<void> {
    const gone = new Promise((resolve) => this.child.once("exit", resolve));
    if (this.child.exitCode === null) {
      await this.send("Browser.close").catch(() => {});
      await Promise.race([gone, pause(3000)]);
    }
    await end(this.child);
    try {
      rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* Windows still holds a file of it; the temp folder keeps it */ }
  }
}

// What is read off the page. Rows that hold a box are a form laid out as a table, not an entry.
const readPage = `(() => {
  const visible = (element) => element.getClientRects().length > 0;
  const rows = [...document.querySelectorAll("tbody tr, ul > li, ol > li")].filter((row) =>
    visible(row) && !row.closest("nav, header, footer") && !row.querySelector("input:not([type=checkbox]):not([type=radio]), select, textarea")
    && (row.tagName !== "TR" || row.querySelector("td")));
  const lists = new Map();
  for (const row of rows) lists.set(row.parentElement, (lists.get(row.parentElement) ?? 0) + 1);
  const struck = (row) => row.querySelector("input[type=checkbox], s, del") !== null || /\\b(done|completed?|checked)\\b/i.test(row.className)
    || [row, ...row.querySelectorAll("*")].slice(0, 12).some((element) => getComputedStyle(element).textDecorationLine.includes("line-through"));
  return {
    lines: (document.body?.innerText ?? "").split("\\n").map((line) => line.replace(/\\s+/g, " ").trim()).filter(Boolean).slice(0, 400),
    lists: [...lists.values()],
    ticked: rows.some(struck),
    controls: [...document.querySelectorAll("input, select, textarea, button")].filter(visible).slice(0, 80)
      .map((element) => [element.tagName.toLowerCase(), element.id, element.getAttribute("name") ?? "", element.getAttribute("placeholder") ?? "", element.tagName === "BUTTON" ? element.innerText.trim().slice(0, 40) : ""].join("|"))
  };
})()`;

/** Types into, or presses, each box and button that was not there before. */
const tryNew = (wanted: string[]): string => `(async () => {
  const left = ${JSON.stringify(wanted)};
  const mark = (element) => [element.tagName.toLowerCase(), element.id, element.getAttribute("name") ?? "", element.getAttribute("placeholder") ?? "", element.tagName === "BUTTON" ? element.innerText.trim().slice(0, 40) : ""].join("|");
  const shown = () => [...document.body.querySelectorAll("*")].filter((element) => element.getClientRects().length > 0).length;
  const text = () => (document.body.innerText ?? "").split("\\n").map((line) => line.trim()).filter(Boolean);
  let blanked = "";
  for (const element of [...document.querySelectorAll("input, select, textarea, button")]) {
    const at = left.indexOf(mark(element));
    if (at < 0 || !element.isConnected) continue;
    left.splice(at, 1);
    if (element.tagName === "BUTTON" || /^(button|submit|checkbox|radio)$/.test(element.type)) {
      const label = (element.innerText || element.value || "").trim().slice(0, 40);
      const parts = shown(), lines = new Set(text());
      element.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      // Hiding is what some buttons are for, and a game draws on a canvas.
      if (!blanked && element.tagName === "BUTTON" && !/hide|close|collapse|minimi|clear|reset|delete|remove|start|play|menu/i.test(label)
        && parts >= 10 && shown() <= parts * 0.4 && text().every((line) => lines.has(line)) && !document.querySelector("canvas, video, dialog[open]")) blanked = label || "a new button";
    } else {
      if (element.tagName !== "SELECT") element.value = element.type === "number" ? "1" : "a";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return blanked;
})()`;

type Reading = Pick<Seen, "lines" | "lists" | "ticked" | "controls">;

/**
 * One tab on one address, loaded. With `ownOnly` it reaches nothing but that address: what is typed
 * into it must not land in another program on this PC.
 */
async function openTab(browser: Browser, url: string, ownOnly = false) {
  const origin = new URL(url).origin;
  const errors: string[] = [];
  let offline = false;
  let busy = 0;
  let loaded = false;
  let changedAt = Date.now();
  const note = (text: string) => {
    const short = text.split(origin).join("").replace(/\s+/g, " ").trim().slice(0, 240);
    if (short && !errors.includes(short) && errors.length < 12) errors.push(short);
  };

  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method: string, params: object = {}) => browser.send(method, params, sessionId);
  browser.onEvent = ({ method, params, sessionId: from }) => {
    if (from !== sessionId || !params) return;
    if (method === "Page.loadEventFired") loaded = true;
    else if (method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
    else if (method === "Fetch.requestPaused") {
      const own = String(params.request.url).startsWith(`${origin}/`) || /^(?:data|blob):/i.test(params.request.url);
      void send(own ? "Fetch.continueRequest" : "Fetch.failRequest", { requestId: params.requestId, ...(own ? {} : { errorReason: "BlockedByClient" }) }).catch(() => {});
    } else if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails;
      const what = String(details.exception?.description ?? details.text).split("\n")[0];
      const file = String(details.url ?? "").split(origin).join("").replace(/^\//, "");
      note(`${what}${file ? ` (${file}, line ${details.lineNumber + 1})` : ` (line ${details.lineNumber + 1} of the page)`}`);
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      note(params.args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" "));
    } else if (method === "Network.requestWillBeSent") {
      busy += 1;
      if (/^https?:/i.test(params.request.url) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)[:/]/i.test(params.request.url)) offline = true;
    } else if (method === "Network.responseReceived") {
      const { url: answered, status } = params.response;
      if (status >= 400 && answered.startsWith(origin) && !answered.endsWith("/favicon.ico")) note(`${answered.slice(origin.length)} answers ${status}`);
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      busy -= 1;
    } else return;
    changedAt = Date.now();
  };
  // Waits until the page has loaded and nothing has been asked for or answered for a moment.
  const settle = async () => {
    for (const started = Date.now(); Date.now() - started < loadMs;) {
      await pause(100);
      if (loaded && busy <= 0 && Date.now() - changedAt >= settleMs) return;
    }
  };

  for (const domain of ["Page.enable", "Runtime.enable", "Network.enable"]) await send(domain);
  if (ownOnly) await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await send("Page.navigate", { url });
  await settle();
  return {
    errors,
    offline: () => offline,
    read: async () => (await send("Runtime.evaluate", { expression: readPage, returnByValue: true })).result?.value as Reading,
    /** Runs a script on the page and waits for what it sets off. */
    act: async (expression: string): Promise<unknown> => {
      const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).catch(() => null);
      changedAt = Date.now();
      await settle();
      return answer?.result?.value;
    },
    reload: async () => {
      loaded = false;
      busy = 0;
      changedAt = Date.now();
      await send("Page.reload", { ignoreCache: true });
      await settle();
    },
    close: async () => { await browser.send("Target.closeTarget", { targetId }).catch(() => {}); }
  };
}

/** Opens one address and reads it. Boxes and buttons not in `known` are tried as well, when it is given. */
async function look(browser: Browser, url: string, known: string[] | null): Promise<Seen> {
  const tab = await openTab(browser, url);
  const first = await tab.read();
  let blanked = "";
  if (known) {
    const before = [...known];
    const fresh = first.controls.filter((control) => {
      const at = before.indexOf(control);
      if (at < 0) return true;
      before.splice(at, 1);
      return false;
    });
    if (fresh.length > 0) blanked = String(await tab.act(tryNew(fresh)) ?? "");
  }
  await tab.close();
  return { ...first, errors: tab.errors, offline: tab.offline(), ...(blanked ? { blanked } : {}) };
}

/** Fills the page's own form for adding something, and sends it. False when it has none. */
const addItem = (name: string): string => `(() => {
  const visible = (element) => element.getClientRects().length > 0;
  const typed = (element) => (element.tagName === "TEXTAREA" || (element.tagName === "INPUT" && /^(text|number|date|email|url|tel|time|)$/.test(element.getAttribute("type") ?? "")))
    && visible(element) && !/search|filter/i.test([element.id, element.name, element.placeholder, element.getAttribute("aria-label")].join(" "));
  const values = { number: "1", date: "2026-01-01", email: "test@example.com", url: "http://example.com", time: "12:00", tel: "5550100" };
  const fill = (element) => {
    element.value = values[element.getAttribute("type")] ?? ${JSON.stringify(name)};
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const form = [...document.querySelectorAll("form")].find((one) => visible(one) && [...one.elements].some(typed));
  let fields, button;
  if (form) {
    fields = [...form.elements].filter(typed);
    button = [...form.elements].find((element) => element.type === "submit" && visible(element));
  } else {
    button = [...document.querySelectorAll("button, input[type=button], input[type=submit]")]
      .find((element) => visible(element) && /^\\s*(\\+|add\\b|create\\b|save\\b)/i.test(element.innerText || element.value));
    const boxes = [...document.querySelectorAll("input, textarea")].filter(typed);
    fields = (button ? boxes.filter((box) => box.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) : boxes).slice(-1);
  }
  if (fields.length === 0) return false;
  fields.forEach(fill);
  if (button) button.click();
  else if (form) form.requestSubmit();
  else for (const type of ["keydown", "keypress", "keyup"]) fields[0].dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  return true;
})()`;

const countLine = (page: Reading): { line: string; count: number } | null => {
  for (const line of page.lines) {
    const said = howMany.exec(line);
    if (said) return { line: line.slice(0, 60), count: Number(said[1] ?? said[2]) };
  }
  return null;
};

const rowsOn = (page: Reading): number => page.lists.reduce((sum, rows) => sum + rows, 0);

/** Adds two items to the page, then reloads it, and says whether the number it counts kept up. */
async function tryCount(browser: Browser, url: string): Promise<Counting> {
  const tab = await openTab(browser, url, true);
  try {
    const start = await tab.read();
    for (const name of ["Test item 1", "Test item 2"]) {
      if (await tab.act(addItem(name)) !== true) return { untried: "it has no form I could add an item with" };
    }
    const added = await tab.read();
    const grew = rowsOn(added) - rowsOn(start);
    if (grew <= 0) return { untried: "adding an item with its form added no row" };
    const now = countLine(added);
    if (!now) return { wrong: `After I added items to it, the page showed no number of what is left, with ${rowsOn(added)} rows on its list.` };
    const was = countLine(start)?.count ?? 0;
    await tab.reload();
    const again = await tab.read();
    const after = countLine(again);
    const followed = now.count - was === grew || now.count - was === 2;
    // Kept through the reload, the items are still to be counted; gone, the number goes back.
    const kept = rowsOn(again) === rowsOn(added) ? after?.count === now.count : (after?.count ?? 0) === was;
    if (followed && kept && !(after && wrongCount(after.line, again))) return { followed: true };
    const said = [`Before adding anything it said ${was}.`, `After I added ${grew} ${grew === 1 ? "item" : "items"} with its own form it says "${now.line}".`,
      `After a reload, with ${rowsOn(again)} ${rowsOn(again) === 1 ? "row" : "rows"} on its list, it says ${after ? `"${after.line}"` : "nothing"}.`].join(" ");
    return { wrong: `The number does not follow the list. ${said} Work it out in the function that draws the list, after the rows are drawn, not when the page loads or a form is sent.` };
  } catch (error) {
    return { untried: error instanceof Error ? error.message : String(error) };
  } finally {
    await tab.close();
  }
}

/** Whether the page or its scripts say anywhere how many of something are left. */
const countsWhatIsLeft = (folder: string): boolean => filesOf(folder)
  .some((file) => /\.(?:html?|[cm]?js)$/i.test(file) && /\b(?:to-?dos?|tasks?|items?|entries)\s+(?:left|remaining)\b/i.test(readText(path.join(folder, file))));

const databases = /^(?:mysql2?|mariadb|pg|postgres|mongodb|mongoose|redis|ioredis|sequelize|knex|typeorm|@prisma\/client|firebase(?:-admin)?|@supabase\/supabase-js|nodemailer|twilio|stripe)$/;

/** Whether what its server is given could end up somewhere other than the copy it runs from. */
export function keepsDataElsewhere(folder: string): boolean {
  try {
    const manifest = JSON.parse(readText(path.join(folder, "package.json")) || "{}") as { dependencies?: object };
    if (Object.keys(manifest.dependencies ?? {}).some((name) => databases.test(name))) return true;
  } catch { /* the scripts are read all the same */ }
  const elsewhere = /\b(?:mysql|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?|rediss?):\/\/|\bhomedir\s*\(|["'`][A-Za-z]:[\\/]|\bAPPDATA\b|["'`]https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)[a-z0-9]/i;
  return filesOf(folder).some((file) => /\.[cm]?js$/i.test(file) && elsewhere.test(readText(path.join(folder, file))));
}

/** A copy of the project to open, with the packages it has borrowed from the real one. */
function copyOf(from: string, packages: string): { folder: string; remove: () => void } {
  const folder = mkdtempSync(path.join(os.tmpdir(), "trhai-open-"));
  for (const relative of filesOf(from)) {
    const to = path.join(folder, relative);
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(path.join(from, relative), to);
  }
  const link = path.join(folder, "node_modules");
  if (existsSync(packages)) {
    try { symlinkSync(packages, link, "junction"); } catch { /* without them the server says what is missing */ }
  }
  return {
    folder,
    remove: () => {
      // The link goes first and by itself, so nothing is ever deleted through it.
      try { unlinkSync(link); } catch { try { rmdirSync(link); } catch { /* there was none */ } }
      if (existsSync(link)) return;
      try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      } catch { /* still held: left in the temp folder */ }
    }
  };
}

/** Opens a project's page as `source` has it. A string says why it could not be opened. */
async function openOne(browser: Browser, source: string, packages: string, mayRun: boolean, known: string[] | null, wanted?: string, count = false): Promise<Seen | { failed: string; server: boolean } | null> {
  const copy = copyOf(source, packages);
  let served: ChildProcess | null = null;
  let own: Server | null = null;
  try {
    const files = filesOf(copy.folder);
    const page = wanted && files.includes(wanted) ? wanted : mainPage(files);
    if (!page) return null;
    const script = serverScript(copy.folder);
    if (!script && needsBuild(copy.folder, page)) return { failed: "it has to be built before it can be opened", server: false };
    let url: string;
    if (script) {
      if (!mayRun) return { failed: `it needs its own server, ${script}, and starting that runs the project's code, which you have not said yes to`, server: false };
      const started = await startServer(copy.folder, script);
      if ("failed" in started) return { failed: started.failed, server: true };
      served = started.child;
      url = `http://localhost:${started.port}/`;
    } else {
      const started = await staticServer(copy.folder);
      own = started.server;
      url = `http://127.0.0.1:${started.port}/${page}`;
    }
    const seen = await look(browser, url, known);
    if (count && (countLine(seen) || countsWhatIsLeft(copy.folder))) {
      seen.counting = script && keepsDataElsewhere(copy.folder)
        ? { untried: "its server may keep data outside the project, so I added nothing to it" }
        : await tryCount(browser, url);
    }
    return seen;
  } finally {
    if (served) await end(served);
    if (own) { own.closeAllConnections(); own.close(); }
    copy.remove();
  }
}

// "Todos left: 2", "0 items remaining". Not "Total: $0.00", "0:00 left" or "3 days left".
const howMany = /\b(?:(?:to-?dos?|tasks?|items?|entries)\s+)(?:left|remaining)\s*[:=]?\s*(\d+)(?![\d.,:])|(?<![\d.,:$£€])\b(\d+)\b(?![\d.,:])\s+(?:(?:to-?dos?|tasks?|items?|entries)\s+)(?:left|remaining)\b/i;

/** A line that counts what is left and gets a number no list on the page has. */
function wrongCount(line: string, page: Pick<Seen, "lists" | "ticked">): boolean {
  const said = howMany.exec(line);
  if (!said || page.ticked || page.lists.length === 0) return false;
  const count = Number(said[1] ?? said[2]);
  return !page.lists.includes(count) && count !== page.lists.reduce((sum, rows) => sum + rows, 0);
}

/**
 * What the page has that it did not: its new buttons and boxes by name, then its new words. A button
 * put beside another changes the line they share, and that line is not news.
 */
function newOnIt(before: Seen, after: Seen): string[] {
  const had = [...before.controls];
  const added = after.controls.filter((control) => {
    const at = had.indexOf(control);
    if (at >= 0) had.splice(at, 1);
    return at < 0;
  });
  const parts = added.map((control) => {
    const [tag, , , placeholder, label] = control.split("|");
    return tag === "button" ? { label, said: label && `a "${label}" button` } : { label: "", said: placeholder && `a box for "${placeholder}"` };
  });
  const old = new Set(before.lines);
  const words = after.lines.filter((line) => {
    if (old.has(line)) return false;
    const rest = parts.reduce((text, part) => (part.label ? text.replace(part.label, "") : text), line).replace(/\s+/g, " ").trim();
    return rest !== "" && (rest === line || !old.has(rest));
  });
  return [...parts.map((part) => part.said).filter(Boolean), ...words.map((line) => `"${line.slice(0, 60)}"`)];
}

/** What differs between the page as it was and as it is. */
export function compare(before: Seen | null, after: Seen): PageCheck {
  const was = new Set(before?.errors ?? []);
  const broken = after.errors.filter((error) => !was.has(error));
  // An error on a page that could not fetch from the internet may be only for want of that.
  if (after.offline && broken.length > 0) {
    return { broken: [], doubts: [], note: `${openedWords}, but it loads things from the internet, which I do not fetch, so I could not check it. It reported: ${broken[0]}` };
  }
  const old = new Set(before?.lines ?? []);
  const fresh = after.lines.filter((line) => !old.has(line));
  const rows = Math.max(0, ...after.lists);
  const counted = after.counting;
  const doubts = counted && "wrong" in counted ? [counted.wrong] : fresh.filter((line) => wrongCount(line, after)).slice(0, 2).map((line) => `The page says "${line.slice(0, 60)}" when it opens, while its list shows ${rows} ${rows === 1 ? "row" : "rows"}. A number worked out as the page opens is worked out before the list is there: work it out in the function that draws the list.`);
  if (after.blanked) doubts.unshift(`Pressing "${after.blanked}" takes most of the page away and shows nothing in its place. A button must not be put among the ones that switch what is shown, unless it shows something.`);
  const same = before !== null && fresh.length === 0 && before.lines.length === after.lines.length && before.controls.join() === after.controls.join();
  const news = before ? newOnIt(before, after) : [];
  const note = `${openedWords}: it loads with no new errors.`
    + (same ? " It looks the same as before when it opens." : news.length > 0 ? ` New on it: ${news.slice(0, 3).join(", ")}.` : "")
    + (counted && "followed" in counted ? " On a throwaway copy I added two items and reloaded it, and its count kept up." : "")
    + (counted && "untried" in counted ? ` It counts what is left, and that number is not checked: ${counted.untried}.` : "");
  return { broken: broken.map((error) => `When the page is opened: ${error}`), doubts, note };
}

/**
 * Fills the boxes with samples and presses the buttons. Names the ones that say they do something
 * (start, convert, add, send) and change nothing. A game drawn on a canvas is only pressed. Each of
 * `wanted` must be the name of some button, at load or after pressing (Start often turns into Pause).
 */
const pressAll = (wanted: string[]): string => `(async () => {
  let missing = ${JSON.stringify(wanted)};
  const lookForWanted = () => {
    const names = [...document.querySelectorAll("button, input[type=button], input[type=submit], [role=button], [onclick]")]
      .map((one) => [one.innerText, one.value, one.getAttribute("aria-label"), one.title, one.id].join(" ")).join(" \\n ");
    missing = missing.filter((word) => !new RegExp("(?:^|[^a-z])" + word + "(?![a-z])", "i").test(names));
  };
  let said = 0;
  window.alert = window.confirm = window.prompt = () => { said += 1; return null; };
  window.addEventListener("submit", (event) => event.preventDefault(), true);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const values = { number: "10", date: "2026-01-01", email: "test@example.com", url: "http://example.com", time: "12:00", tel: "5550100" };
  const fill = () => {
    for (const box of document.querySelectorAll("input, textarea")) {
      if (box.value || /^(button|submit|reset|checkbox|radio|file|hidden)$/.test(box.type)) continue;
      box.value = values[box.type] ?? "a";
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  const state = () => said + document.documentElement.outerHTML
    + [...document.querySelectorAll("input, textarea, select")].map((box) => box.value + box.checked).join("|");
  const clocks = () => (document.body.innerText.match(/\\b\\d{1,2}:\\d{1,2}(?:[:.]\\d{1,3})*/g) ?? []).join();
  const label = (button) => (button.innerText || button.value || "").trim().slice(0, 40);
  const acts = /^\\W*(start|play|go|begin|roll|flip|spin|shuffle|generate|convert|calculate|add|send|submit|subscribe|book|order)\\b/i;
  const buttons = [...document.querySelectorAll("button, input[type=button], input[type=submit]")]
    .filter((button) => button.getClientRects().length > 0 && !button.disabled);
  lookForWanted();
  const zero = /^0{1,2}:00/;
  const startsAtZero = zero.test(clocks());
  const faults = [];
  const nothingAt = (button) => faults.push('pressing "' + label(button) + '" changes nothing on the page');
  // A timer is used the way a person uses one: started, lapped, stopped. Its other buttons may be
  // switched off until it runs, and must be switched on once it does.
  const shownButton = (name) => [...document.querySelectorAll("button, input[type=button]")]
    .find((one) => one.getClientRects().length > 0 && name.test(label(one)));
  const start = shownButton(/^\\W*(start|play|begin)\\b/i);
  const halt = shownButton(/^\\W*(stop|pause)\\b/i);
  const lap = shownButton(/^\\W*lap\\b/i);
  if (start && halt && start !== halt && clocks() && !start.disabled) {
    fill();
    const times = () => clocks().split(",").length;
    const before = clocks();
    start.click();
    await wait(1500);
    lookForWanted();
    if (clocks() !== before) {
      if (lap && !lap.disabled) {
        const had = times();
        lap.click();
        await wait(200);
        if (times() <= had) nothingAt(lap);
      }
      const off = [halt, lap].filter((one) => one && one.isConnected && one.disabled);
      for (const one of off) faults.push('the "' + label(one) + '" button stays switched off while it runs');
      if (!off.includes(halt) && halt.isConnected) {
        halt.click();
        await wait(300);
        const held = clocks();
        await wait(1300);
        lookForWanted();
        if (clocks() !== held) faults.push('pressing "' + label(halt) + '" does not stop the time');
      }
    }
  }
  for (const button of buttons.filter((one) => acts.test(label(one))).slice(0, 6)) {
    let moved = false;
    for (let go = 0; go < 3 && !moved && button.isConnected; go += 1) {
      fill();
      const before = state();
      const timed = /start|begin|play/i.test(label(button)) ? clocks() : "";
      button.click();
      await wait(timed ? 2200 : 500);
      lookForWanted();
      moved = timed ? clocks() !== timed : state() !== before;
    }
    if (!moved && !document.querySelector("canvas, video")) nothingAt(button);
  }
  for (const button of buttons.filter((one) => !acts.test(label(one))).slice(0, 20)) {
    if (!button.isConnected) continue;
    fill();
    button.click();
    await wait(200);
    lookForWanted();
    if (startsAtZero && /^\\W*reset\\b/i.test(label(button)) && clocks() && !zero.test(clocks())) {
      faults.push('pressing "' + label(button) + '" does not put the time back to zero');
    }
  }
  return [...missing.map((word) => "there is no " + word + " button"), ...faults];
})()`;

/**
 * Presses the buttons of the page in a folder. Null when it could not be tried: there is no browser,
 * or it needs its own server and that has not been allowed.
 */
export async function pressFolder(folder: string, mayRun: boolean, wanted: string[] = []): Promise<string[] | null> {
  const program = pageBrowser();
  if (!program) return null;
  let browser: Browser | null = null;
  let served: ChildProcess | null = null;
  let own: Server | null = null;
  try {
    const files = filesOf(folder);
    const page = mainPage(files);
    if (!page) return null;
    const script = serverScript(folder);
    // A page that asks its server for nothing can be served as plain files, which runs none of its code.
    const asks = files.some((file) => /\.(?:html|js)$/i.test(file) && file !== script && /\bfetch\s*\(|XMLHttpRequest|<form[^>]*\saction=/i.test(readText(path.join(folder, file))));
    let url: string;
    if (script && mayRun) {
      const started = await startServer(folder, script);
      if ("failed" in started) return null;
      served = started.child;
      url = `http://localhost:${started.port}/`;
    } else {
      if (script && asks) return null;
      const started = await staticServer(folder);
      own = started.server;
      url = `http://127.0.0.1:${started.port}/${page}`;
    }
    browser = Browser.start(program);
    const tab = await openTab(browser, url, true);
    const found = (await tab.act(pressAll(wanted)) ?? []) as string[];
    await tab.close();
    const errors = tab.offline() ? [] : tab.errors.slice(0, 3);
    return [...errors, ...found];
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
    if (served) await end(served);
    if (own) { own.closeAllConnections(); own.close(); }
  }
}

/** The same for files that are not on disk yet: a page that was just written. */
export async function tryButtons(files: Array<{ path: string; content: string }>, mayRun: boolean, wanted: string[] = []): Promise<string[] | null> {
  if (!pageBrowser()) return null;
  const folder = mkdtempSync(path.join(os.tmpdir(), "trhai-press-"));
  try {
    for (const file of files) {
      const at = path.resolve(folder, file.path);
      if (!at.startsWith(folder + path.sep)) continue;
      mkdirSync(path.dirname(at), { recursive: true });
      writeFileSync(at, file.content, "utf8");
    }
    return await pressFolder(folder, mayRun, wanted);
  } finally {
    try { rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* left in the temp folder */ }
  }
}

const lookedAt = new Map<string, string>();

/** Whether a folder's page has been checked since a time, so one turn does not check it twice. */
export const checkedSince = (folder: string, since: string): boolean => (lookedAt.get(path.resolve(folder)) ?? "") >= since;

/**
 * Opens the page of `folder` as it was (`before`) and as it is, and compares them. Never throws: a
 * check that cannot be made says so and finds nothing wrong.
 */
export async function checkPage(before: string, folder: string, options: { mayRun: boolean; page?: string }): Promise<PageCheck> {
  if (!existsSync(folder)) return nothing;
  const files = filesOf(folder);
  if (mainPage(files) === null && !(options.page && files.includes(options.page))) return nothing;
  const program = pageBrowser();
  if (!program) return { ...nothing, note: "I could not open the page to check it: there is no browser for that here." };
  lookedAt.set(path.resolve(folder), new Date().toISOString());
  const { mayRun, page } = options;
  const packages = path.join(folder, "node_modules");
  let browser: Browser | null = null;
  try {
    browser = Browser.start(program);
    const old = existsSync(before) ? await openOne(browser, before, packages, mayRun, null, page) : null;
    const was = old && !("failed" in old) ? old : null;
    const now = await openOne(browser, folder, packages, mayRun, was?.controls ?? null, page, true);
    if (!now) return nothing;
    if (!("failed" in now)) {
      const seen = compare(was, now);
      // Pressed as it was and as it is, without running any of its code: what the change broke is sent
      // back, and what was already wrong is said.
      const after = await pressFolder(folder, false);
      if (!after || after.length === 0) return seen;
      const earlier = existsSync(before) ? await pressFolder(before, false) ?? [] : [];
      const fresh = after.filter((fault) => !earlier.includes(fault) && !seen.broken.some((line) => line.endsWith(fault)));
      const still = after.filter((fault) => earlier.includes(fault));
      return {
        ...seen,
        broken: [...seen.broken, ...fresh.map((fault) => `When its buttons are pressed: ${fault}`)],
        note: still.length > 0 ? `${seen.note} Pressing its buttons, I still find: ${still.join("; ")}.` : seen.note
      };
    }
    // A server that stopped starting is the change's doing only if it started before.
    if (now.server && was) return { ...nothing, broken: [`When the page is opened: ${now.failed}`] };
    return { ...nothing, note: `I could not open the page to check it: ${now.failed}.` };
  } catch (error) {
    return { ...nothing, note: `I could not open the page to check it: ${error instanceof Error ? error.message : String(error)}.` };
  } finally {
    await browser?.close().catch(() => {});
  }
}
