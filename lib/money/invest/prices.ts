import { istDay, MINUTE_MS } from "@/lib/date";
import type { Close, PriceSource, PriceState, Quote } from "./model";

/*
 * What each holding is worth now (docs/MONEY.md, round 2): the latest price
 * Kernel has, and the close before it for the day's change. A close counts
 * over a quote from the same day, as NSE's close is the official one.
 */

export interface CurrentPrice {
  symbol: string;
  pricePaise: number;
  /** The close before the price's day: the day's change is measured from it. */
  prevClosePaise: number | null;
  /** The India-time day of the price. */
  day: string;
  /** When it traded (ms) for a price during the day; null for a day's close. */
  at: number | null;
  source: PriceSource;
}

/** Each symbol's latest price, from its closes and its quote. */
export function currentPrices(closes: readonly Close[], quotes: readonly Quote[]): Map<string, CurrentPrice> {
  const bySymbol = new Map<string, Close[]>();
  for (const close of closes) bySymbol.set(close.symbol, [...(bySymbol.get(close.symbol) ?? []), close]);
  const quoted = new Map(quotes.map((quote) => [quote.symbol, quote]));
  const prices = new Map<string, CurrentPrice>();
  for (const symbol of new Set([...bySymbol.keys(), ...quoted.keys()])) {
    const sorted = (bySymbol.get(symbol) ?? []).toSorted((a, b) => a.day.localeCompare(b.day));
    const before = (day: string) => sorted.filter((close) => close.day < day).at(-1)?.closePaise ?? null;
    const latest = sorted.at(-1);
    const quote = quoted.get(symbol);
    const quoteDay = quote ? istDay(quote.marketAt) : null;
    if (quote && quoteDay !== null && (!latest || quoteDay > latest.day)) {
      prices.set(symbol, { symbol, pricePaise: quote.pricePaise, prevClosePaise: quote.prevClosePaise ?? before(quoteDay), day: quoteDay, at: quote.marketAt, source: quote.source });
    } else if (latest) {
      prices.set(symbol, { symbol, pricePaise: latest.closePaise, prevClosePaise: before(latest.day), day: latest.day, at: null, source: latest.source });
    }
  }
  return prices;
}

/** Prices count as stale when no run has gone through for this long: runs come every 15 minutes. */
export const STALE_AFTER_MS = 45 * MINUTE_MS;

export type PriceHealth =
  | { kind: "ok" }
  /** No price run has gone through yet. */
  | { kind: "never"; error: string | null }
  /** The last run failed, or none has gone through lately. */
  | { kind: "stale"; lastOkAt: number; error: string | null };

/** Whether the prices shown can be trusted as current, from the price run's bookkeeping. */
export function priceHealth(state: PriceState, now: number): PriceHealth {
  if (state.lastOkAt === null) return { kind: "never", error: state.lastError };
  const lastFailed = state.lastError !== null && state.lastRunAt !== null && state.lastRunAt > state.lastOkAt;
  if (lastFailed || now - state.lastOkAt > STALE_AFTER_MS) {
    return { kind: "stale", lastOkAt: state.lastOkAt, error: lastFailed ? state.lastError : null };
  }
  return { kind: "ok" };
}
