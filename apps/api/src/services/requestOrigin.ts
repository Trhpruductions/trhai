import type { NextFunction, Request, Response } from "express";
import { isAllowedOrigin } from "./originPolicy.js";

// Which browser pages may make this service do anything.
//
// CORS (originPolicy.ts) decides whether a page may READ a reply. It never stops the
// request itself: a page on any site, or one of the apps AETHQORIN builds on another
// loopback port, can still fire a request here without reading the answer, and for
// a request that does something - arm machine access, start a download, send a test
// email through the saved account, fetch a page on the model's behalf - the answer
// is not the point. So, before anything else runs, a request that a browser marks
// as coming from another page is refused outright, whatever its method.
//
// Two marks are read. `Origin` is sent with every fetch, XHR and form post from a
// page, and must be the app's own origin. `Sec-Fetch-Site: cross-site` is sent with
// a subresource - an <img>, a <script> - placed on a page from another site, which
// carries no Origin. A request with neither mark (curl, the launcher, the desktop
// shell's own checks, a URL typed into the address bar) is a request from this PC,
// and passes. A preflight (OPTIONS) passes to cors(), which answers it.
//
// What this does not catch: a subresource placed on a page served from another
// port of this very PC, which a browser calls "same-site". For the two routes
// whose work is an outbound request, that is refused too, by its destination:
// a fetch or XHR says `Sec-Fetch-Dest: empty`, and an <img> or <script> does not.

export type OriginVerdict = { refused: false } | { refused: true; message: string };

type Marks = { origin?: string; secFetchSite?: string; secFetchDest?: string };

/** The routes whose work is a request to the outside world. */
const outboundRoutes = ["/v1/web/"];

export function crossSiteVerdict(marks: Marks, method: string, path: string, configuredOrigins?: string): OriginVerdict {
  if (method === "OPTIONS") return { refused: false };
  if (marks.origin !== undefined) {
    // A sandboxed frame, a file: page, or a redirect from another site sends "null": not the app.
    if (marks.origin === "null" || !isAllowedOrigin(marks.origin, configuredOrigins)) {
      return { refused: true, message: "This request came from a page that is not AETHQORIN, so it was not acted on." };
    }
    // The app's own page. Its Origin decides, and `Sec-Fetch-Site` is not read for it: the
    // installed app's window is served at 127.0.0.1:3210 and calls the API at localhost:4000,
    // two spellings of this PC that a browser calls two different sites. From 0.1.10 to 0.1.11
    // that pair was refused here, and every installed copy sat on "Checking local service".
    return { refused: false };
  }
  if (marks.secFetchSite?.toLowerCase() === "cross-site") {
    return { refused: true, message: "This request was placed on a page from another site, so it was not acted on." };
  }
  const dest = marks.secFetchDest?.toLowerCase();
  if (dest !== undefined && dest !== "empty" && outboundRoutes.some((prefix) => path.startsWith(prefix))) {
    return { refused: true, message: "A page cannot make AETHQORIN fetch something by embedding this address; only the app's own requests may." };
  }
  return { refused: false };
}

/**
 * The guard, as middleware. Sits before CORS, so a refused request is never answered at all.
 *
 * A refusal is logged, once per origin and route for the life of the process: it happens before
 * the request log, and for two versions nobody could tell from the log that the app's own window
 * was being refused. Once, because a window that is refused asks again every two seconds.
 */
export function refuseCrossSite(configuredOrigins?: string) {
  const noted = new Set<string>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const marks = {
      origin: req.headers.origin,
      secFetchSite: req.get("sec-fetch-site"),
      secFetchDest: req.get("sec-fetch-dest")
    };
    const verdict = crossSiteVerdict(marks, req.method, req.path, configuredOrigins);
    if (verdict.refused) {
      const key = `${marks.origin ?? "-"} ${marks.secFetchSite ?? "-"} ${req.method} ${req.path}`;
      if (!noted.has(key)) {
        noted.add(key);
        console.warn(`[origin] refused ${key}: ${verdict.message}`);
      }
      res.status(403).json({ code: "CROSS_SITE_REFUSED", message: verdict.message, traceId: "trace-local" });
      return;
    }
    next();
  };
}
