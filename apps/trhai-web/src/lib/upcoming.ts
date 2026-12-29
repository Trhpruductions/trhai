// What the Upcoming panel lists: the schedules that are switched on, from the scheduler's own record, and what is
// on the calendar, soonest first.

import { toLocalInput, type CalendarEvent } from "@ascend/shared";
import { upcomingOnCalendar } from "./taskCenter";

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

/** Days from one local date to another: "today", "tomorrow", then "in 3 d". */
function dayIn(startsAt: string, now: number): string {
  const day = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  const days = Math.round((day(startsAt) - day(toLocalInput(new Date(now)))) / 86_400_000);
  if (!Number.isFinite(days)) return "";
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} d`;
}

export function upcomingRows(schedules: UpcomingSchedule[], now: number, events: CalendarEvent[] = []): UpcomingRow[] {
  // One with no time of its own goes last, rather than upsetting the order of the rest.
  const due = (schedule: UpcomingSchedule) => { const at = Date.parse(schedule.nextDueAt ?? ""); return Number.isFinite(at) ? at : Number.MAX_SAFE_INTEGER; };
  const scheduled: Array<{ at: number; row: UpcomingRow }> = schedules
    .filter((schedule) => schedule.enabled)
    .map((schedule) => {
      const trouble = lastRunWords[schedule.lastStatus ?? ""];
      return { at: due(schedule), row: {
        id: schedule.id,
        name: schedule.name ?? "Schedule",
        note: [schedule.cadenceLabel, trouble].filter(Boolean).join(" · "),
        action: schedule.actionLabel ?? "",
        chip: schedule.running ? "Running" : dueIn(schedule.nextDueAt, now),
        tone: schedule.running ? "ok" : trouble ? "warn" : "accent"
      } };
    });
  // An all-day event stands at the start of its day, and says the day rather than a number of minutes.
  const onCalendar: Array<{ at: number; row: UpcomingRow }> = upcomingOnCalendar(events, new Date(now)).map((event) => ({
    at: Date.parse(event.startsAt),
    row: {
      id: `event:${event.id}`,
      name: event.title,
      note: event.allDay ? "Calendar · all day" : "Calendar",
      action: event.notes ?? "",
      chip: event.allDay ? dayIn(event.startsAt, now) : dueIn(event.startsAt, now),
      tone: "accent"
    }
  }));
  return [...scheduled, ...onCalendar].sort((a, b) => a.at - b.at).map((entry) => entry.row);
}

/** How many are switched off, so an empty or short list is not mistaken for there being no others. */
export function pausedCount(schedules: UpcomingSchedule[]): number {
  return schedules.filter((schedule) => !schedule.enabled).length;
}
