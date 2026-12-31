import { GB } from "chrono-node/en";
import { DAY_MS, istDay, istDayAt, shiftDay } from "@/lib/date";

/** India Standard Time in minutes east of UTC, as chrono-node takes it. */
const IST_MINUTES = 330;

/** A date read from text: when it's due, whether that's a whole day, and the words it came from. */
export interface FoundDate {
  /** Epoch ms; a whole day is due at 23:59 India time. */
  at: number;
  allDay: boolean;
  text: string;
  index: number;
}

/**
 * Every date in `text`, in order, read at `now` in India time whatever the
 * browser's or server's time zone. chrono-node's British English parser reads
 * 12/1 as 12 January, as dates are written in India. On top of chrono-node:
 * - a date without a time is the whole day, due at 23:59;
 * - a bare weekday counts today ("fri" on a Friday), and one that has passed
 *   this week, or whose time has passed today, means next week's;
 * - a time alone that has passed today means tomorrow.
 */
export function readDates(text: string, now: number): FoundDate[] {
  const today = istDay(now);
  return GB.parse(text, { instant: new Date(now), timezone: IST_MINUTES }).map((result) => {
    const { start } = result;
    const allDay = !start.isCertain("hour");
    const read = start.date().getTime();
    const day = istDay(read);
    const at = allDay ? istDayAt(day, 23, 59) : read;
    const passed = allDay ? day < today : at < now;
    // A weekday named without a day or month ("fri", "next tue"), but not "last fri".
    const weekdayOnly =
      start.isCertain("weekday") &&
      !start.isCertain("day") &&
      !start.isCertain("month") &&
      !start.tags().has("result/lastWeekday");
    const timeOnly = !allDay && !start.isCertain("day") && !start.isCertain("weekday");

    const due = !passed
      ? at
      : weekdayOnly
        ? allDay
          ? istDayAt(shiftDay(day, 7), 23, 59)
          : at + 7 * DAY_MS
        : timeOnly
          ? at + DAY_MS
          : at;
    return { at: due, allDay, text: result.text, index: result.index };
  });
}
