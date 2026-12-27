import { DAY_MS, formatDay, istDay, istWeekStart, MONTHS, WEEKDAYS } from "@/lib/date";

/**
 * The activity heatmap on /analytics: Accepted submissions per India-time
 * day over this week and the 52 before it, Monday first, as cp_daily_accepted
 * counts them.
 */
export const ACTIVITY_WEEKS = 53;
const DAYS_PER_WEEK = 7;

/** The heatmap's weekdays, Monday first like its weeks. */
export const ACTIVITY_WEEKDAYS: readonly string[] = [...WEEKDAYS.slice(1), WEEKDAYS[0]];

/** A day's shade: none, then 1, 2–3, 4–5, and 6 or more accepted. */
export type ActivityLevel = 0 | 1 | 2 | 3 | 4;
export const ACTIVITY_LEVELS: readonly ActivityLevel[] = [0, 1, 2, 3, 4];
/** The fewest accepted for each shade from 1 up. */
const LEVEL_FLOORS: readonly number[] = [1, 2, 4, 6];
/** A month's label needs two weeks of columns: one is narrower than the label. */
const LABEL_MIN_WEEKS = 2;

export interface ActivityDay {
  /** "YYYY-MM-DD" in India. */
  day: string;
  accepted: number;
  level: ActivityLevel;
}

export interface MonthLabel {
  /** The week (0 is the first) holding the month's 1st. */
  week: number;
  /** "Jan" */
  label: string;
}

export interface Activity {
  /**
   * Every day from the first Monday to today, oldest first: day i falls on
   * weekday i % 7 (Monday is 0) of week i / 7, rounded down.
   */
  days: ActivityDay[];
  months: MonthLabel[];
  /** Accepted over the whole span. */
  total: number;
  /** Days with at least one Accepted. */
  activeDays: number;
  /** The day with the most accepted, the latest if two tie; null before the first. */
  busiest: ActivityDay | null;
}

export function activityLevel(accepted: number): ActivityLevel {
  return LEVEL_FLOORS.filter((floor) => accepted >= floor).length as ActivityLevel;
}

/** The accepted counts a shade stands for, for the legend: "0", "1", "2–3", "4–5" or "6+". */
export function levelRange(level: ActivityLevel): string {
  if (level === 0) return "0";
  const from = LEVEL_FLOORS[level - 1];
  const next = LEVEL_FLOORS[level];
  if (next === undefined) return `${from}+`;
  return next - 1 === from ? `${from}` : `${from}–${next - 1}`;
}

/**
 * Where a date (YYYY-MM-DD) sits among `days`, or null for no date or one
 * outside them. A day chosen by date stays chosen when the days are read again
 * and their indexes shift, as they do when a new week starts.
 */
export function findDay(days: readonly ActivityDay[], day: string | null): number | null {
  if (day === null) return null;
  const index = days.findIndex((candidate) => candidate.day === day);
  return index === -1 ? null : index;
}

/** "Tue 12 May 2026: 3 accepted", with ", today" after today's date. */
export function describeDay({ day, accepted }: ActivityDay, isToday: boolean): string {
  return `${formatDay(day)}${isToday ? ", today" : ""}: ${accepted} accepted`;
}

export interface MonthColumn {
  /** Blank before the first month's label, and where a label has no room. */
  label: string;
  /** How many weeks the label sits over. */
  span: number;
}

/**
 * The month labels over the weeks-across heatmap: each spans the weeks from
 * its month's first to the next month's.
 */
export function monthColumns(months: readonly MonthLabel[], weeks: number): MonthColumn[] {
  const starts = months.map(({ week }) => week);
  const lead = starts[0] ?? weeks;
  const columns = months.map(({ week, label }, index): MonthColumn => {
    const span = (starts[index + 1] ?? weeks) - week;
    return { label: span < LABEL_MIN_WEEKS ? "" : label, span };
  });
  return lead > 0 ? [{ label: "", span: lead }, ...columns] : columns;
}

/** The heatmap's first day: the Monday 52 weeks before this week's, in India. */
export function activityStart(now: number): string {
  return istDay(istWeekStart(now).getTime() - (ACTIVITY_WEEKS - 1) * DAYS_PER_WEEK * DAY_MS);
}

/** `rows` from cp_daily_accepted; days outside the heatmap are ignored. */
export function buildActivity(
  rows: readonly { day: string; accepted: number }[],
  now: number,
): Activity {
  const acceptedOn = new Map(rows.map(({ day, accepted }) => [day, accepted]));
  // India-time dates, stepped through as UTC midnights: UTC has no daylight saving either.
  const first = Date.parse(`${activityStart(now)}T00:00:00Z`);
  const last = Date.parse(`${istDay(now)}T00:00:00Z`);

  const days = Array.from({ length: (last - first) / DAY_MS + 1 }, (_, index): ActivityDay => {
    const day = new Date(first + index * DAY_MS).toISOString().slice(0, 10);
    const accepted = acceptedOn.get(day) ?? 0;
    return { day, accepted, level: activityLevel(accepted) };
  });
  const active = days.filter(({ accepted }) => accepted > 0);

  return {
    days,
    months: days.flatMap(({ day }, index) =>
      day.endsWith("-01")
        ? [{ week: Math.floor(index / DAYS_PER_WEEK), label: MONTHS[Number(day.slice(5, 7)) - 1] }]
        : [],
    ),
    total: active.reduce((sum, { accepted }) => sum + accepted, 0),
    activeDays: active.length,
    busiest: active.reduce<ActivityDay | null>(
      (best, day) => (best === null || day.accepted >= best.accepted ? day : best),
      null,
    ),
  };
}

/**
 * Where a key moves the heatmap's focus from day `index`, or null for keys it
 * doesn't handle. The arrows step a day within the week or a week either
 * way, stopping at the edges rather than wrapping; Home and End jump to the
 * first and last day. `vertical` is the phone layout, where weeks run down
 * the page and the days of a week across it.
 */
export function moveDay(
  index: number,
  key: string,
  lastIndex: number,
  vertical: boolean,
): number | null {
  if (key === "Home") return 0;
  if (key === "End") return lastIndex;
  const step = arrowStep(key, vertical);
  if (step === null) return null;

  const next = index + step;
  const sameWeek = Math.floor(next / DAYS_PER_WEEK) === Math.floor(index / DAYS_PER_WEEK);
  const inside = next >= 0 && next <= lastIndex;
  return inside && (Math.abs(step) === DAYS_PER_WEEK || sameWeek) ? next : index;
}

function arrowStep(key: string, vertical: boolean): number | null {
  const day = 1;
  const week = DAYS_PER_WEEK;
  switch (key) {
    case "ArrowUp":
      return vertical ? -week : -day;
    case "ArrowDown":
      return vertical ? week : day;
    case "ArrowLeft":
      return vertical ? -day : -week;
    case "ArrowRight":
      return vertical ? day : week;
    default:
      return null;
  }
}
