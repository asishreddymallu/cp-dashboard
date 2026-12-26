/** India Standard Time is UTC+5:30 all year: there is no daylight saving. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** The date in India at `at` (epoch ms), as "YYYY-MM-DD": the form cp_accepted_days uses. */
export function istDay(at: number): string {
  return new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * Consecutive days in India with at least one Accepted, counting back from
 * today, or from yesterday while today has none yet: a streak isn't broken
 * until the day is over.
 */
export function currentStreak(acceptedDays: readonly string[], now: number): number {
  const days = new Set(acceptedDays);
  const today = istDay(now);
  let day = days.has(today) ? today : dayBefore(today);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = dayBefore(day);
  }
  return streak;
}

/** Monday 00:00 in India of the week holding `now`: where "Solved this week" starts. */
export function istWeekStart(now: number): Date {
  const midnight = Date.parse(`${istDay(now)}T00:00:00Z`);
  const daysSinceMonday = (new Date(midnight).getUTCDay() + 6) % 7;
  return new Date(midnight - daysSinceMonday * DAY_MS - IST_OFFSET_MS);
}

/** "+38", "−86" with a true minus sign, or "±0". */
export function formatRatingChange(change: number): string {
  if (change > 0) return `+${change}`;
  if (change < 0) return `\u2212${-change}`;
  return "±0";
}

export function formatStreak(days: number): string {
  return days === 1 ? "1 day" : `${days} days`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Epoch ms of the last sync, or null before the first or when unreadable. */
function parseSyncedAt(lastSyncedAt: string | null): number | null {
  const at = lastSyncedAt === null ? Number.NaN : Date.parse(lastSyncedAt);
  return Number.isNaN(at) ? null : at;
}

/** "Last synced 4 min ago", or "Not synced yet" before the first complete sync. */
export function formatSyncedAgo(lastSyncedAt: string | null, now: number): string {
  const at = parseSyncedAt(lastSyncedAt);
  if (at === null) return "Not synced yet";

  // A server clock a little ahead of the browser's would make this negative.
  const elapsed = Math.max(0, now - at);
  if (elapsed < MINUTE_MS) return "Last synced just now";
  if (elapsed < HOUR_MS) return `Last synced ${Math.floor(elapsed / MINUTE_MS)} min ago`;
  if (elapsed < DAY_MS) return `Last synced ${Math.floor(elapsed / HOUR_MS)} h ago`;
  const days = Math.floor(elapsed / DAY_MS);
  return `Last synced ${days === 1 ? "1 day" : `${days} days`} ago`;
}

/**
 * "25 Dec 2026, 15:56 IST": the last sync's full time, for the line's tooltip.
 * Built by hand rather than with Intl, whose spacing and punctuation differ
 * between Node and browsers, so the server's HTML and the hydrated page agree.
 */
export function formatSyncedAt(lastSyncedAt: string | null): string | null {
  const at = parseSyncedAt(lastSyncedAt);
  if (at === null) return null;

  const ist = new Date(at + IST_OFFSET_MS);
  const hours = String(ist.getUTCHours()).padStart(2, "0");
  const minutes = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${hours}:${minutes} IST`;
}
