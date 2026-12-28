// What the Upcoming panel lists: the schedules that are switched on, soonest first, from the scheduler's own record.

export type UpcomingSchedule = {
  id: string; name?: string; enabled: boolean; cadenceLabel?: string; actionLabel?: string;
  nextDueAt?: string; lastStatus?: string | null; running?: boolean;
};

export type UpcomingRow = { id: string; name: string; note: string; action: string; chip: string; tone: "accent" | "ok" | "warn" | "" };

const lastRunWords: Record<string, string> = { failed: "last run failed", missed: "last run was missed", interrupted: "last run was interrupted" };

export function dueIn(iso: string | undefined, now: number): string {
  if (!iso) return "";
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms)) return "";
  if (ms < 60_000) return "due now";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} h`;
  return `in ${Math.round(hours / 24)} d`;
}

export function upcomingRows(schedules: UpcomingSchedule[], now: number): UpcomingRow[] {
  // One with no time of its own goes last, rather than upsetting the order of the rest.
  const due = (schedule: UpcomingSchedule) => { const at = Date.parse(schedule.nextDueAt ?? ""); return Number.isFinite(at) ? at : Number.MAX_SAFE_INTEGER; };
  return schedules
    .filter((schedule) => schedule.enabled)
    .sort((a, b) => due(a) - due(b))
    .map((schedule) => {
      const trouble = lastRunWords[schedule.lastStatus ?? ""];
      return {
        id: schedule.id,
        name: schedule.name ?? "Schedule",
        note: [schedule.cadenceLabel, trouble].filter(Boolean).join(" · "),
        action: schedule.actionLabel ?? "",
        chip: schedule.running ? "Running" : dueIn(schedule.nextDueAt, now),
        tone: schedule.running ? "ok" : trouble ? "warn" : "accent"
      };
    });
}

/** How many are switched off, so an empty or short list is not mistaken for there being no others. */
export function pausedCount(schedules: UpcomingSchedule[]): number {
  return schedules.filter((schedule) => !schedule.enabled).length;
}
