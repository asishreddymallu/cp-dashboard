/** The owner's time zone. Dates in the UI follow it, not the server's (UTC on Vercel). */
export const OWNER_TIME_ZONE = "Asia/Kolkata";

/** India Standard Time is UTC+5:30 all year: there is no daylight saving. */
export const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** The date in India at `at` (epoch ms), as "YYYY-MM-DD": the form the cp_ day views use. */
export function istDay(at: number): string {
  return new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `hour`:`minute` India time on the India-time day "YYYY-MM-DD", as epoch ms. */
export function istDayAt(day: string, hour: number, minute: number): number {
  return Date.parse(`${day}T00:00:00Z`) + (hour * 60 + minute) * MINUTE_MS - IST_OFFSET_MS;
}

/** The day `days` after the day "YYYY-MM-DD" (before it when negative). */
export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday 00:00 in India of the week holding `now`: where "Solved this week" starts. */
export function istWeekStart(now: number): Date {
  const midnight = Date.parse(`${istDay(now)}T00:00:00Z`);
  const daysSinceMonday = (new Date(midnight).getUTCDay() + 6) % 7;
  return new Date(midnight - daysSinceMonday * DAY_MS - IST_OFFSET_MS);
}

/** Sunday first, as Date.getUTCDay() counts them. */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * The ISO weekday of the day "YYYY-MM-DD": 1 is Monday, 7 Sunday, as
 * Postgres's extract(isodow …) counts them (the Fitness and Food tables do too).
 */
export function istWeekday(day: string): number {
  const sundayFirst = new Date(`${day}T00:00:00Z`).getUTCDay();
  return sundayFirst === 0 ? 7 : sundayFirst;
}

/** The ISO weekdays' names, Monday first: weekday n is at n - 1. */
export const ISO_WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** "Wed 30 Dec" for the day "2026-12-30": its weekday, date and month, no year. */
export function formatShortDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/*
 * The formats below are built by hand rather than with Intl, whose spacing
 * and punctuation differ between Node and browsers, so a server's HTML and
 * the hydrated page agree.
 */

/** "Tue 12 May 2026" for the India-time day "2026-05-12". */
export function formatDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "Jun 2024": the month in India at `at` (epoch ms). */
export function formatMonthYear(at: number): string {
  const ist = new Date(at + IST_OFFSET_MS);
  return `${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/** "25 Dec 2026, 15:56": the date and time in India at `at` (epoch ms). */
export function formatIstDateTime(at: number): string {
  const ist = new Date(at + IST_OFFSET_MS);
  const hours = String(ist.getUTCHours()).padStart(2, "0");
  const minutes = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${hours}:${minutes}`;
}

const DAY_PARTS = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: OWNER_TIME_ZONE,
});

/** "Thursday, 24 December" in India time: the date line on the Today page. */
export function formatDayLabel(date: Date): string {
  const parts = Object.fromEntries(
    DAY_PARTS.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}
