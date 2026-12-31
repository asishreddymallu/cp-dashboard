import { IST_OFFSET_MS, MONTHS, WEEKDAYS, istDay, shiftDay } from "@/lib/date";

/**
 * When something is due, in India time: "Today", "Tomorrow, 23:59",
 * "Yesterday", "Fri 8 Jan, 23:59", or with the year when it isn't this
 * one: "Mon 3 Jan 2028". A whole day has no time.
 */
export function formatDue(at: number, allDay: boolean, now: number): string {
  const day = istDay(at);
  const today = istDay(now);
  const label =
    day === today
      ? "Today"
      : day === shiftDay(today, 1)
        ? "Tomorrow"
        : day === shiftDay(today, -1)
          ? "Yesterday"
          : dayLabel(day, today);
  return allDay ? label : `${label}, ${timeOfDay(at)}`;
}

function dayLabel(day: string, today: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const label = `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${day.slice(0, 4)}`;
}

/** "09:00": the time in India at `at`. */
export function timeOfDay(at: number): string {
  const ist = new Date(at + IST_OFFSET_MS);
  return `${String(ist.getUTCHours()).padStart(2, "0")}:${String(ist.getUTCMinutes()).padStart(2, "0")}`;
}
