import { DAY_MS, istDay, istWeekday, shiftDay } from "@/lib/date";
import type { MarketDay } from "./model";

/*
 * What a price run does (docs/MONEY.md, round 2). pg_cron calls the route
 * every 15 minutes; the route asks this what's due by India time:
 *   - the symbol lists, when they're over a week old or were never read:
 *     so the first run after a deploy reads them, whatever the hour;
 *   - trading days, 09:15 to 15:45: Yahoo's price of each holding;
 *   - 15:45 to 16:30: Yahoo's close, until NSE's is out;
 *   - from 16:30: NSE's price file for the day, until it's read (it comes
 *     at about 16:35). Still none at 23:00 with no close from Yahoo either,
 *     the market was shut that day;
 *   - every run: earlier days' files still missing, a few at a time.
 */

export const SYMBOLS_EVERY_MS = 7 * DAY_MS;
const minutes = (hour: number, minute: number) => hour * 60 + minute;
export const QUOTES_FROM = minutes(9, 15);
export const QUOTES_UNTIL = minutes(15, 45);
export const OFFICIAL_FROM = minutes(16, 30);
/** No file by then and no close from Yahoo: the market was shut. */
export const SHUT_FROM = minutes(23, 0);
/** Earlier days' files read in one run: each is one request to NSE, a second apart. */
export const BACKFILL_PER_RUN = 8;

/** Minutes past midnight, India time. */
export function istMinutes(at: number): number {
  const day = istDay(at);
  return Math.floor((at - Date.parse(`${day}T00:00:00+05:30`)) / 60_000);
}

const isWeekday = (day: string) => {
  const weekday = istWeekday(day);
  return weekday >= 1 && weekday <= 5;
};

export interface DueInput {
  now: number;
  symbolsAt: number | null;
  /** The symbols you hold now. */
  held: readonly string[];
  /** Today's market day, once NSE's file (or its absence) was recorded. */
  today: MarketDay | null;
  /** The held symbols that have a close for today, from any source. */
  closedToday: ReadonlySet<string>;
}

export interface Due {
  symbols: boolean;
  quotes: boolean;
  provisional: boolean;
  official: boolean;
}

export function due(input: DueInput): Due {
  const day = istDay(input.now);
  const time = istMinutes(input.now);
  const symbols = input.symbolsAt === null || input.now - input.symbolsAt >= SYMBOLS_EVERY_MS;
  const trading = isWeekday(day) && input.held.length > 0 && input.today === null;
  return {
    symbols,
    quotes: trading && time >= QUOTES_FROM && time < QUOTES_UNTIL,
    provisional: trading && time >= QUOTES_UNTIL && time < OFFICIAL_FROM && input.held.some((symbol) => !input.closedToday.has(symbol)),
    official: trading && time >= OFFICIAL_FROM,
  };
}

/** Whether a day without NSE's file should be recorded as shut: late enough, with no close from Yahoo either. */
export function shutToday(now: number, closedToday: ReadonlySet<string>): boolean {
  return istMinutes(now) >= SHUT_FROM && closedToday.size === 0;
}

export interface HistoryInput {
  now: number;
  /** Each trade's symbol, day, and when it was written (ms). */
  trades: readonly { symbol: string; day: string; createdAt: number }[];
  /** The days NSE's close is in for each symbol. */
  nseCloses: ReadonlyMap<string, ReadonlySet<string>>;
  marketDays: ReadonlyMap<string, MarketDay>;
}

/**
 * Earlier trading days whose NSE file still has to be read, newest first, at
 * most `limit`: from each symbol's first trade to yesterday, a weekday not
 * known to be shut, and either never read, or read before a trade in a
 * symbol it has no close for was written (a trade logged later for an older day).
 */
export function missingDays(input: HistoryInput, limit = BACKFILL_PER_RUN): string[] {
  const yesterday = shiftDay(istDay(input.now), -1);
  const symbols = new Map<string, { first: string; lastWritten: number }>();
  for (const trade of input.trades) {
    const seen = symbols.get(trade.symbol);
    symbols.set(trade.symbol, {
      first: seen && seen.first < trade.day ? seen.first : trade.day,
      lastWritten: Math.max(seen?.lastWritten ?? 0, trade.createdAt),
    });
  }
  if (symbols.size === 0) return [];
  const earliest = [...symbols.values()].reduce((first, each) => (each.first < first ? each.first : first), yesterday);
  const days: string[] = [];
  for (let day = yesterday; day >= earliest && days.length < limit; day = shiftDay(day, -1)) {
    if (!isWeekday(day)) continue;
    const market = input.marketDays.get(day);
    if (market && !market.open) continue;
    const needed = [...symbols].some(([symbol, { first, lastWritten }]) => {
      if (day < first || input.nseCloses.get(symbol)?.has(day)) return false;
      return !market || market.fetchedAt < lastWritten;
    });
    if (needed) days.push(day);
  }
  return days;
}
