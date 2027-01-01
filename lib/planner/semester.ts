import { istDayAt } from "@/lib/date";

/**
 * This semester, from IITH's Academic Calendar 2026-27 (Jan–Apr 2027):
 * classes from Mon 4 Jan 2027, the exam slot to 30 Apr. The Classroom
 * import's cut-off is 45 days before the start, so courses made for this
 * semester in late November or December count. Part 2's academic calendar
 * will replace this constant.
 */
export const SEMESTER = {
  label: "Jan–Apr 2027",
  start: istDayAt("2027-01-04", 0, 0),
  end: istDayAt("2027-04-30", 23, 59) + 59_000,
  cutoff: istDayAt("2026-11-20", 0, 0),
} as const;
