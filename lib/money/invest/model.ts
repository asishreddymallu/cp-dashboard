/**
 * Investments as the app uses them (docs/MONEY.md, round 2). Amounts are
 * integer paise, quantities whole shares, days India-time "YYYY-MM-DD".
 * Tracking only: nothing here places an order or gives advice.
 */

export const SIDES = ["buy", "sell"] as const;
export type Side = (typeof SIDES)[number];

export const ACTION_KINDS = ["split", "bonus"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const SYMBOL_KINDS = ["equity", "etf"] as const;
export type SymbolKind = (typeof SYMBOL_KINDS)[number];

export const PRICE_SOURCES = ["nse", "yahoo", "breeze"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

/** The limits the tables check. */
export const MAX_QUANTITY = 10_000_000;
/** ₹10 lakh a share. */
export const MAX_PRICE_PAISE = 100_000_000;
/** ₹1 lakh of brokerage and taxes on one trade. */
export const MAX_CHARGES_PAISE = 10_000_000;
export const MAX_RATIO = 1000;
export const MAX_NOTE = 120;
/** The annual return (XIRR) shows once the first buy is this many days old; before, the simple return. */
export const XIRR_MIN_DAYS = 90;
/** NSE symbols as the tables take them: "RELIANCE", "M&M", "BAJAJ-AUTO", "20MICRONS". */
export const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9&_.-]{0,19}$/;

export interface SymbolInfo {
  symbol: string;
  isin: string | null;
  name: string;
  kind: SymbolKind;
  series: string | null;
  listed: boolean;
}

export interface Trade {
  id: string;
  day: string;
  symbol: string;
  side: Side;
  quantity: number;
  pricePaise: number;
  chargesPaise: number;
  note: string | null;
  /** The family-loan borrowing that paid for a buy. */
  loanId: string | null;
  /** When it was written (ms): a day's price file read before this is read again for it. */
  createdAt: number;
}

/**
 * A split (every `perHeld` shares become `newShares`) or a bonus issue
 * (`newShares` more for every `perHeld` held), from its ex-date.
 */
export interface CorporateAction {
  id: string;
  symbol: string;
  day: string;
  kind: ActionKind;
  perHeld: number;
  newShares: number;
  note: string | null;
}

export interface Dividend {
  id: string;
  symbol: string;
  day: string;
  amountPaise: number;
  note: string | null;
}

export interface Close {
  symbol: string;
  day: string;
  closePaise: number;
  source: PriceSource;
}

export interface Quote {
  symbol: string;
  pricePaise: number;
  prevClosePaise: number | null;
  /** When the market traded at that price (ms). */
  marketAt: number;
  source: PriceSource;
  fetchedAt: number;
}

export interface MarketDay {
  day: string;
  open: boolean;
  fetchedAt: number;
}

/** The price run's bookkeeping, as the owner reads it. */
export interface PriceState {
  lastRunAt: number | null;
  lastOkAt: number | null;
  lastError: string | null;
  symbolsAt: number | null;
}

export const EMPTY_PRICE_STATE: PriceState = { lastRunAt: null, lastOkAt: null, lastError: null, symbolsAt: null };

/** Everything Investments holds but NSE's whole symbol list (read only as needed). */
export interface Portfolio {
  /** The symbols you've traded, with their names. */
  symbols: SymbolInfo[];
  trades: Trade[];
  actions: CorporateAction[];
  dividends: Dividend[];
  closes: Close[];
  quotes: Quote[];
  state: PriceState;
}

export const EMPTY_PORTFOLIO: Portfolio = {
  symbols: [],
  trades: [],
  actions: [],
  dividends: [],
  closes: [],
  quotes: [],
  state: EMPTY_PRICE_STATE,
};
