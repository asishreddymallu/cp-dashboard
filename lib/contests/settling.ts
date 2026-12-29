import { DAY_MS } from "@/lib/date";

/**
 * A finished round's standings can still change for a while: Codeforces takes
 * more participants out of them after the contest (in Good Bye 2026, 698 who
 * had ranked above one account). So a table read just after the round
 * finished is read once more this long after its end, and that read is the
 * final one.
 */
export const SETTLE_AFTER_MS = 2 * DAY_MS;

/** How a stored standings table was last read. */
export interface ReadTable {
  phase: string | null;
  /** ISO time. */
  fetchedAt: string | null;
}

/** The table was read with the round FINISHED, at least SETTLE_AFTER_MS after its end: it's never read again. */
export function isSettled(table: ReadTable | null, endAt: number): boolean {
  if (table?.phase !== "FINISHED" || table.fetchedAt === null) return false;
  return Date.parse(table.fetchedAt) >= endAt + SETTLE_AFTER_MS;
}

/**
 * Whether the table is due a read: it isn't settled, and either it hasn't been
 * read since the round finished, or it has and the settle time has come.
 */
export function needsRead(table: ReadTable | null, endAt: number, now: number): boolean {
  if (isSettled(table, endAt)) return false;
  return table?.phase !== "FINISHED" || now >= endAt + SETTLE_AFTER_MS;
}
