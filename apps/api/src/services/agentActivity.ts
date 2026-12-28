// What the agent is doing right now, per session.
//
// Purely transient — there is no meaning to "what was running" after a
// restart, so this is a plain Map, not another file to persist and isolate
// in tests. The point is narrow: a client polling mid-turn can ask "which
// tool is running right now" instead of staring at a generic spinner while
// the agent reads five files and runs a build.

const activeTool = new Map<string, { tool: string; startedAt: number }>();

export function setActivity(sessionId: string, tool: string): void {
  activeTool.set(sessionId, { tool, startedAt: Date.now() });
}

/** The tool returned and the model has the floor again. What a search found stays on screen until the turn ends. */
export function clearRunningTool(sessionId: string): void {
  activeTool.delete(sessionId);
}

export function clearActivity(sessionId: string): void {
  activeTool.delete(sessionId);
  found.delete(sessionId);
}

// What a web search turned up and which page is being read, for the live scene on the client. Only
// what the tools really returned: the title, the address and its host. Cleared with the activity.
export type FoundSource = { title: string; url: string; host: string };
const found = new Map<string, { sources: FoundSource[]; reading: string | null }>();
const maxFound = 8;

function hostOf(url: string): string | null {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; }
}

/** A search came back: these are its results (replaces the earlier ones this turn). */
export function noteSources(sessionId: string | undefined, results: Array<{ title: string; url: string }>): void {
  if (!sessionId) return;
  const sources: FoundSource[] = [];
  for (const entry of results) {
    const host = hostOf(entry.url);
    if (host && sources.length < maxFound) sources.push({ title: entry.title.slice(0, 120), url: entry.url, host });
  }
  found.set(sessionId, { sources, reading: found.get(sessionId)?.reading ?? null });
}

/** A page is being read now. A page not among the search results is added, so the scene shows it too. */
export function noteReading(sessionId: string | undefined, url: string, title?: string): void {
  if (!sessionId) return;
  const host = hostOf(url);
  if (!host) return;
  const current = found.get(sessionId) ?? { sources: [], reading: null };
  if (!current.sources.some((source) => source.url === url) && current.sources.length < maxFound) {
    current.sources.push({ title: (title ?? host).slice(0, 120), url, host });
  }
  current.reading = url;
  found.set(sessionId, current);
}

export function getFound(sessionId: string): { sources: FoundSource[]; reading: string | null } {
  return found.get(sessionId) ?? { sources: [], reading: null };
}

export function getActivity(sessionId: string): { tool: string; startedAt: number } | null {
  return activeTool.get(sessionId) ?? null;
}

/** Test-only: guarantees one test's leftover state cannot leak into another. */
export function resetAgentActivity(): void {
  activeTool.clear();
  found.clear();
}
