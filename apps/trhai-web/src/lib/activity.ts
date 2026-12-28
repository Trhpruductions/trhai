// How Settings > Activity words what AETHQORIN did: which tool ran, how it went,
// and the person's answer to anything held for a yes. Read from /v1/activity,
// which keeps no tool's arguments or results - only the tool, the outcome, the
// time and, for a held action, the plain words of what was asked. Pure, so the
// wording is testable without a screen.

export type ActivityOutcome = "ran" | "no-result" | "held" | "approved" | "declined";

export type ActivityEntry = {
  at: string;
  tool: string;
  outcome: ActivityOutcome;
  durationMs?: number;
  action?: string;
  unattended?: boolean;
};

export type ActivityFilter = "all" | "asked" | "schedules";

export const activityFilters: Array<{ id: ActivityFilter; label: string }> = [
  { id: "all", label: "Everything" },
  { id: "asked", label: "Asked you first" },
  { id: "schedules", label: "On a schedule" }
];

const outcomes: Record<ActivityOutcome, { words: string; tone: string }> = {
  ran: { words: "Ran", tone: "ok" },
  "no-result": { words: "No result", tone: "" },
  held: { words: "Asked you first", tone: "warn" },
  approved: { words: "You said yes", tone: "accent" },
  declined: { words: "You said no", tone: "" }
};

/** The chip on an entry: what happened, and the colour it is shown in. */
export function outcomeChip(entry: ActivityEntry): { words: string; tone: string } {
  return outcomes[entry.outcome] ?? { words: entry.outcome, tone: "" };
}

/** "read_file" → "Read file", for a tool the catalogue no longer lists. */
export function plainToolName(name: string): string {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : name;
}

/**
 * The entry's main line. A held, approved or declined action is named by what was
 * asked ("Forget this saved memory"); anything else by the tool's title.
 */
export function entryTitle(entry: ActivityEntry, titles: Record<string, string>): string {
  if (entry.action && (entry.outcome === "held" || entry.outcome === "approved" || entry.outcome === "declined")) return entry.action;
  return titles[entry.tool] ?? plainToolName(entry.tool);
}

/** The small line under it: the tool (when the title is the action), how long it took, and whether nobody was watching. */
export function entryDetail(entry: ActivityEntry, titles: Record<string, string>): string {
  const parts: string[] = [];
  if (entryTitle(entry, titles) !== (titles[entry.tool] ?? plainToolName(entry.tool))) parts.push(titles[entry.tool] ?? plainToolName(entry.tool));
  if (typeof entry.durationMs === "number" && (entry.outcome === "ran" || entry.outcome === "no-result")) parts.push(durationWords(entry.durationMs));
  if (entry.unattended) parts.push("on a schedule, with nobody watching");
  return parts.join(" · ");
}

export function durationWords(ms: number): string {
  if (ms < 1000) return "under a second";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.round(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function filterActivity(entries: ActivityEntry[], filter: ActivityFilter): ActivityEntry[] {
  if (filter === "asked") return entries.filter((entry) => entry.outcome === "held" || entry.outcome === "approved" || entry.outcome === "declined");
  if (filter === "schedules") return entries.filter((entry) => entry.unattended);
  return entries;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** Newest-first entries grouped by the local day they happened: "Today", "Yesterday", then the date. */
export function groupByDay(entries: ActivityEntry[], now: Date = new Date()): Array<{ day: string; entries: ActivityEntry[] }> {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups: Array<{ key: string; day: string; entries: ActivityEntry[] }> = [];
  for (const entry of entries) {
    const when = new Date(entry.at);
    if (Number.isNaN(when.getTime())) continue;
    const key = dayKey(when);
    let group = groups.find((candidate) => candidate.key === key);
    if (!group) {
      const day = key === today ? "Today" : key === yesterday ? "Yesterday"
        : when.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(when.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
      group = { key, day, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups.map(({ day, entries: grouped }) => ({ day, entries: grouped }));
}

/** The line at the top: how much is shown, and how many of those asked first. */
export function activitySummary(entries: ActivityEntry[]): string {
  if (entries.length === 0) return "Nothing yet. Each tool AETHQORIN runs for you is listed here as it happens.";
  const asked = entries.filter((entry) => entry.outcome === "held").length;
  const ran = entries.filter((entry) => entry.outcome === "ran" || entry.outcome === "no-result").length;
  const runs = ran > 0 ? `${ran} tool run${ran === 1 ? "" : "s"}` : "";
  const held = asked > 0 ? `${asked} action${asked === 1 ? "" : "s"} held for your yes` : "";
  if (!runs && !held) return `${entries.length} answer${entries.length === 1 ? "" : "s"} to held actions.`;
  return `${[runs, held].filter(Boolean).join(", ")}.`.replace(/^./, (first) => first.toUpperCase());
}

/**
 * What Home lists under "Earlier": the record from before this window opened, so nothing already in the live list is
 * shown twice. The date is added for anything that did not happen today.
 */
export function earlierRows(
  entries: ActivityEntry[], titles: Record<string, string>, openedAt: number, limit: number, now: Date = new Date()
): Array<{ key: string; when: string; outcome: string; tone: string; text: string }> {
  return entries
    .filter((entry) => Date.parse(entry.at) < openedAt)
    .slice(0, limit)
    .map((entry, index) => {
      const at = new Date(entry.at);
      const time = at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      const chip = outcomeChip(entry);
      return {
        key: `${entry.at}-${entry.tool}-${index}`,
        when: dayKey(at) === dayKey(now) ? time : `${at.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`,
        outcome: chip.words.toUpperCase(),
        tone: chip.tone || "info",
        text: entryTitle(entry, titles)
      };
    });
}
