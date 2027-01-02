// A website asked for in chat: the model writes the page, and everything that serves it is the app's own.
//
// A small model asked to write the server as well was seen, on the owner's PC, writing one that answered
// 500 to every request, writing a startup check that started copies of itself, and spending its
// attention there while leaving the opening hours off the page.

import type { AuthoredFile } from "./appAuthor.js";

/** What a request can name that a page can be looked over for. */
const askable: Array<{ name: string; asked: RegExp; shown: RegExp; inScripts?: boolean }> = [
  { name: "opening hours", asked: /\b(?:opening|business) (?:hours|times)\b/i, shown: /\bhours\b|\b\d{1,2}(?::\d\d)?\s?(?:am|pm)\b|\b\d{1,2}:\d\d\b/i },
  { name: "a menu", asked: /\bmenu\b/i, shown: /\bmenu\b/i },
  { name: "prices", asked: /\bprices?\b/i, shown: /[$£€]\s?\d|\d\s?[€£]/ },
  { name: "a form", asked: /\bform\b/i, shown: /<form\b/i, inScripts: true },
  { name: "a thank-you message", asked: /\bthank/i, shown: /thank/i, inScripts: true },
  { name: "an address", asked: /\baddress\b/i, shown: /\baddress\b|\b(?:street|road|avenue|lane)\b/i },
  { name: "pictures", asked: /\b(?:gallery|photos?|pictures?|images?)\b/i, shown: /<img\b|<svg\b|<canvas\b|gallery/i, inScripts: true },
  { name: "an about section", asked: /\babout (?:us|me|section)\b/i, shown: /\babout\b/i }
];

export function missingFromPage(request: string, html: string): string[] {
  const all = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<style\b[\s\S]*?<\/style>/gi, "");
  const seen = all.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  return askable.filter((item) => item.asked.test(request) && !item.shown.test(item.inScripts ? all : seen)).map((item) => item.name);
}

/**
 * Something that lives entirely on its page, so there is no server for the model to get wrong. One
 * that names accounts, a database, other people or another language is left to be written whole.
 */
export function fitsOnOnePage(request: string): boolean {
  return /\b(?:stop ?watch|timer|countdown|clock|converter|quiz|generator|picker|counter|metronome|game)\b/i.test(request)
    && !/\b(?:server|api|database|back ?end|accounts?|log ?in|users?|multi ?player|online|bot|command[- ]line|terminal|python|node\.?js|express|discord|unreal|unity|godot|roblox|fivem|dayz)\b/i.test(request);
}

/**
 * Controls the request lists by name ("start, stop, reset and lap times"), to be found among the
 * buttons. One such word alone is not a list: "start by making me a converter".
 */
export function namedControls(request: string): string[] {
  const named = ["start", "stop", "pause", "reset", "lap", "undo", "shuffle"].filter((word) => new RegExp(`\\b${word}s?\\b`, "i").test(request));
  return named.length < 2 ? [] : named;
}

export function pagePrompt(request: string, leftOut: string[] = [], faults: string[] = []): string {
  return [
    "Write one complete web page: a single HTML file with its CSS and JavaScript inside it.",
    "",
    `The user asked for: ${request}`,
    "",
    "Rules:",
    "- Everything the request names must be on the page where it can be seen, with sensible example content: names, prices, days and times.",
    "- Make it look finished: a header, clear sections, readable colours, and a layout that works on a phone.",
    "- No outside files, fonts, pictures or libraries: it must work with no internet.",
    "- A form shows its answer on the page itself, not in a pop-up, and sends nothing anywhere.",
    ...(/\bgame\b/i.test(request) ? [
      "- The game waits for a Start button, says when it is over, and can be started again without reloading the page.",
      "- It is played with the keyboard (arrow keys or WASD, listened for on document) and with on-screen buttons."
    ] : []),
    ...(namedControls(request).length > 0 ? [`- Give each of these its own button, with that word on it, switched on whenever it can be used: ${namedControls(request).join(", ")}.`] : []),
    ...(leftOut.length > 0 ? [`- Your last page left these out: ${leftOut.join(", ")}. Put them in.`] : []),
    ...(faults.length > 0 ? [`- Your last page did not work: ${faults.join("; ")}. Fix that.`] : []),
    "",
    "Reply with the HTML only. Start with <!DOCTYPE html> and end with </html>."
  ].join("\n");
}

/** The page in the model's reply, without whatever was said around it. Null when it is cut off or absent. */
export function pageFrom(reply: string): string | null {
  return /(?:<!doctype html[^>]*>\s*)?<html\b[\s\S]*<\/html>/i.exec(reply)?.[0] ?? null;
}

/** How the server written for a page begins, and so how it is known again. */
const ownServer = "// Serves the page in public/. Written by AETHQORIN.";

/** A change that names the server or what it runs on is about those files too. */
const aboutTheServer = /\b(?:server|back[ -]?end|port|package|packages|depend\w*|express|npm|node|api|endpoint|route|database)\b/i;

/**
 * The files of a page app that a change to the page has no business in: the app's own server and the
 * list that starts it. Shown them, the model rewrote the server to need a package that is not there.
 */
export function ownPlumbing(server: string | null, goal: string): string[] {
  return server?.startsWith(ownServer) && !aboutTheServer.test(goal) ? ["server.js", "package.json"] : [];
}

/** The page and the app's own server for it. The startup check is added by withOwnCheck. */
export function siteFiles(title: string, html: string): AuthoredFile[] {
  const server = `${ownServer}
const http = require("http");
const fs = require("fs");
const path = require("path");

const port = process.env.PORT || 3000;
const page = path.join(__dirname, "public", "index.html");

http.createServer((request, response) => {
  if (request.url === "/favicon.ico") {
    response.writeHead(204);
    response.end();
    return;
  }
  fs.readFile(page, (error, data) => {
    response.writeHead(error ? 500 : 200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(error ? "The page could not be read." : data);
  });
}).listen(port, () => console.log("Running on port " + port));
`;
  const manifest = { name: "site", version: "1.0.0", private: true, scripts: { start: "node server.js", smoke: "node smoke.js" } };
  return [
    { path: "public/index.html", content: `${html.trim()}\n` },
    { path: "server.js", content: server },
    { path: "package.json", content: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: "README.md", content: `# ${title}\n\nStart it with \`npm start\`, then open http://localhost:3000. The page is public/index.html.\n` }
  ];
}
