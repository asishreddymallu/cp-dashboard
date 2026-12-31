/** A task's time estimate is at most a week of minutes, as pl_tasks allows. */
export const MAX_ESTIMATE_MINUTES = 7 * 24 * 60;

const HOURS = "(?:h|hrs?|hours?)";
const MINUTES = "(?:m|mins?|minutes?)";

/**
 * "2h", "1.5h", "1h30m", "1h 30", "45 min", "3 hours". Not part of a longer
 * word or number ("2 hw", "11:59pm" and "9am" have none).
 */
const ESTIMATE = new RegExp(
  `(?<![\\w.:])(?:(\\d+(?:\\.\\d+)?)\\s?${HOURS}(?:\\s?(\\d{1,2})\\s?${MINUTES}?)?|(\\d{1,4})\\s?${MINUTES})(?!\\w)`,
  "i",
);

export interface FoundEstimate {
  minutes: number;
  /** Where in the text it was, so quick add can take it out of the title. */
  index: number;
  length: number;
}

/** The first time estimate in `text`, if it has one within a week. */
export function findEstimate(text: string): FoundEstimate | null {
  const match = ESTIMATE.exec(text);
  if (!match) return null;
  const [found, hours, extraMinutes, minutesAlone] = match;
  const minutes =
    hours === undefined ? Number(minutesAlone) : Math.round(Number(hours) * 60) + Number(extraMinutes ?? 0);
  if (!(minutes >= 1 && minutes <= MAX_ESTIMATE_MINUTES)) return null;
  return { minutes, index: match.index, length: found.length };
}

/** "45 min", "1 h", "1 h 30 min". */
export function formatEstimate(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
