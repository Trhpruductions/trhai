// Serves the work board drawn fresh from docs/work-board/board.json on every request, so it is never
// behind. Anything else in the folder given is served as it is.
//   node scripts/work-board-serve.mjs <port> <folder> [workspace]     (usage.json in that folder fills the limits)
// With the app's workspace named, the development tasks it runs are shown too: this makes the folder
// there that tells the app to keep a short copy of them for the board.
import { createServer } from "node:http";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page } from "./work-board-page.mjs";

const [port = "8765", folder = ".", workspace = process.env.ASCEND_WORKSPACE] = process.argv.slice(2);
const feedFolder = workspace ? path.join(path.resolve(workspace), ".aethqorin", "board") : null;
if (feedFolder) mkdirSync(feedFolder, { recursive: true });
const root = path.resolve(folder);
const board = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "work-board", "board.json");
const types = { ".html": "text/html", ".json": "application/json", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg" };
const json = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };

createServer((request, response) => {
  const asked = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  const send = (status, type, body) => { response.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }); response.end(body); };
  try {
    if (asked === "/" || asked === "/board.html") {
      return send(200, "text/html", page(json(board), Date.now(), json(path.join(root, "usage.json")), feedFolder && json(path.join(feedFolder, "dev-tasks.json"))));
    }
    const file = path.join(root, asked);
    if (!file.startsWith(root + path.sep) || !statSync(file).isFile()) return send(404, "text/plain", "not found");
    return send(200, types[path.extname(file).toLowerCase()] ?? "application/octet-stream", readFileSync(file));
  } catch {
    return send(404, "text/plain", "not found");
  }
}).listen(Number(port), "127.0.0.1", () => console.log(`work board on http://localhost:${port}`));
