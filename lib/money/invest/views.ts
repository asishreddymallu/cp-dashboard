import { DAY_MS, istDay } from "@/lib/date";
import { holdingsByDay, mulDiv, replay, type Position } from "./lots";
import { XIRR_MIN_DAYS, type CorporateAction, type Portfolio, type SymbolInfo, type Trade } from "./model";
import { currentPrices, type CurrentPrice } from "./prices";
import { cashFlows, simpleReturn, xirr } from "./returns";

/*
 * What the Investments page and the Today card show (docs/MONEY.md, round 2),
 * worked out from the portfolio: each holding, the totals, the allocation,
 * the value over time, and what the family loan's money is worth now.
 */

export interface HoldingRow {
  symbol: string;
  name: string;
  kind: SymbolInfo["kind"] | null;
  quantity: number;
  costPaise: number;
  /** What one share cost on average: the cost ÷ the shares, to the nearest paise. */
  averagePaise: number;
  price: CurrentPrice | null;
  /** Shares × price; the cost while there's no price yet. */
  valuePaise: number;
  pnlPaise: number;
  /** The day's change on the shares held; null without a previous close. */
  dayChangePaise: number | null;
  /** The buys' charges on the shares still held, first in first out (part of the cost). */
  chargesPaise: number;
  /** Fractions of a share a split or bonus left, to log as a dividend. */
  fractions: Position["fractions"];
}

export interface AnnualReturn {
  kind: "xirr" | "simple";
  rate: number;
}

/** India's financial year, April to March: "FY 2026–27" runs 1 Apr 2026 to 31 Mar 2027. */
export interface FinancialYear {
  label: string;
  from: string;
  to: string;
}

/** The financial year a day ("YYYY-MM-DD") falls in. */
export function financialYearOf(day: string): FinancialYear {
  const year = Number(day.slice(0, 4));
  const start = day.slice(5) >= "04-01" ? year : year - 1;
  return { label: `FY ${start}–${String((start + 1) % 100).padStart(2, "0")}`, from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

/** Brokerage and taxes paid on every buy and sell. */
export interface ChargesPaid {
  allTimePaise: number;
  /** In the financial year today falls in. */
  yearPaise: number;
  year: FinancialYear;
}

export interface Summary {
  investedPaise: number;
  valuePaise: number;
  pnlPaise: number;
  /** P&L ÷ invested; null with nothing invested. */
  pnlRate: number | null;
  dayChangePaise: number;
  /** The day the change is for: today's, or the last trading day's when the market's shut. */
  dayChangeDay: string | null;
  realisedPaise: number;
  dividendsPaise: number;
  charges: ChargesPaid;
  annual: AnnualReturn | null;
  /** Symbols held with no price yet: counted at their cost. */
  unpriced: string[];
}

export interface Investments {
  holdings: HoldingRow[];
  summary: Summary;
  positions: Map<string, Position>;
  /** A sell of more than was held, were one there: the numbers then stop at it. */
  problem: string | null;
}

/** Each holding and the totals, with prices as of `now`. */
export function investmentsOf(portfolio: Portfolio, now: number): Investments {
  const today = istDay(now);
  const replayed = replay(portfolio.trades, portfolio.actions);
  const positions = replayed.ok ? replayed.positions : new Map<string, Position>();
  const prices = currentPrices(portfolio.closes, portfolio.quotes);
  const names = new Map(portfolio.symbols.map((info) => [info.symbol, info]));
  const holdings = [...positions.values()]
    .filter((position) => position.quantity > 0)
    .map((position) => {
      const price = prices.get(position.symbol) ?? null;
      const on = (day: string | undefined) => (each: { symbol: string; day: string }) => each.symbol === position.symbol && each.day === day;
      const today = { trades: portfolio.trades.filter(on(price?.day)), actions: portfolio.actions.filter(on(price?.day)) };
      return holdingRow(position, names.get(position.symbol) ?? null, price, today);
    })
    .toSorted((a, b) => b.valuePaise - a.valuePaise || a.symbol.localeCompare(b.symbol));
  const investedPaise = sum(holdings.map((row) => row.costPaise));
  const valuePaise = sum(holdings.map((row) => row.valuePaise));
  const changes = holdings.filter((row) => row.dayChangePaise !== null);
  const dayChangeDay = changes.map((row) => row.price?.day ?? "").reduce((latest, each) => (each > latest ? each : latest), "") || null;
  const flows = cashFlows(portfolio.trades, portfolio.dividends, today, valuePaise);
  const firstBuy = portfolio.trades.find((trade) => trade.side === "buy")?.day ?? null;
  const year = financialYearOf(today);
  return {
    holdings,
    positions,
    problem: replayed.ok ? null : `A sell of ${replayed.oversold.symbol} on ${replayed.oversold.day} is more than was held: fix it, and the numbers come right.`,
    summary: {
      investedPaise,
      valuePaise,
      pnlPaise: valuePaise - investedPaise,
      pnlRate: investedPaise > 0 ? (valuePaise - investedPaise) / investedPaise : null,
      dayChangePaise: sum(changes.filter((row) => row.price?.day === dayChangeDay).map((row) => row.dayChangePaise ?? 0)),
      dayChangeDay,
      realisedPaise: sum([...positions.values()].map((position) => position.realisedPaise)),
      dividendsPaise: sum(portfolio.dividends.map((dividend) => dividend.amountPaise)),
      charges: {
        allTimePaise: sum(portfolio.trades.map((trade) => trade.chargesPaise)),
        yearPaise: sum(portfolio.trades.filter((trade) => trade.day >= year.from && trade.day <= year.to).map((trade) => trade.chargesPaise)),
        year,
      },
      annual: annualReturn(flows, firstBuy, now),
      unpriced: holdings.filter((row) => row.price === null).map((row) => row.symbol),
    },
  };
}

const sum = (values: readonly number[]) => values.reduce((total, each) => total + each, 0);

/**
 * The previous close in the price day's shares: a split or bonus issue with
 * that day as its ex-date changes the count, and NSE's closes are as traded.
 * Yahoo's previous close (a price during the day) is already adjusted.
 */
export function adjustedPrevClose(price: CurrentPrice, actionsToday: readonly CorporateAction[]): number | null {
  if (price.prevClosePaise === null || price.at !== null) return price.prevClosePaise;
  return actionsToday.reduce(
    (prev, action) => (action.kind === "split" ? mulDiv(prev, action.perHeld, action.newShares) : mulDiv(prev, action.perHeld, action.perHeld + action.newShares)),
    price.prevClosePaise,
  );
}

/**
 * The day's change on a holding: the shares held through the day from the
 * previous close, each bought that day from its own price, and each sold
 * that day up to its sale price.
 */
export function dayChangeOf(quantity: number, pricePaise: number, prevClosePaise: number, tradesToday: readonly Trade[]): number {
  const boughtToday = tradesToday.filter((trade) => trade.side === "buy");
  const soldToday = tradesToday.filter((trade) => trade.side === "sell");
  const heldThrough = quantity - boughtToday.reduce((total, trade) => total + trade.quantity, 0);
  return (
    heldThrough * (pricePaise - prevClosePaise) +
    boughtToday.reduce((total, trade) => total + trade.quantity * (pricePaise - trade.pricePaise), 0) +
    soldToday.reduce((total, trade) => total + trade.quantity * (trade.pricePaise - prevClosePaise), 0)
  );
}

function holdingRow(position: Position, info: SymbolInfo | null, price: CurrentPrice | null, today: { trades: Trade[]; actions: CorporateAction[] }): HoldingRow {
  const valuePaise = price ? position.quantity * price.pricePaise : position.costPaise;
  const prevClose = price ? adjustedPrevClose(price, today.actions) : null;
  return {
    symbol: position.symbol,
    name: info?.name ?? position.symbol,
    kind: info?.kind ?? null,
    quantity: position.quantity,
    costPaise: position.costPaise,
    averagePaise: Math.round(position.costPaise / position.quantity),
    price,
    valuePaise,
    pnlPaise: valuePaise - position.costPaise,
    dayChangePaise: price && prevClose !== null ? dayChangeOf(position.quantity, price.pricePaise, prevClose, today.trades) : null,
    chargesPaise: position.chargesPaise,
    fractions: position.fractions,
  };
}

/** XIRR once the first buy is 90 days old; before that, the simple return. */
function annualReturn(flows: ReturnType<typeof cashFlows>, firstBuy: string | null, now: number): AnnualReturn | null {
  if (firstBuy === null) return null;
  const days = (Date.parse(`${istDay(now)}T00:00:00Z`) - Date.parse(`${firstBuy}T00:00:00Z`)) / DAY_MS;
  if (days >= XIRR_MIN_DAYS) {
    const rate = xirr(flows);
    if (rate !== null) return { kind: "xirr", rate };
  }
  const rate = simpleReturn(flows);
  return rate === null ? null : { kind: "simple", rate };
}

export interface AllocationRow {
  symbol: string;
  name: string;
  valuePaise: number;
  /** Of the whole value, 0 to 1. */
  share: number;
}

/** Each holding's share of the value, largest first. */
export function allocationOf(holdings: readonly HoldingRow[]): AllocationRow[] {
  const total = sum(holdings.map((row) => row.valuePaise));
  if (total <= 0) return [];
  return holdings.map((row) => ({ symbol: row.symbol, name: row.name, valuePaise: row.valuePaise, share: row.valuePaise / total }));
}

export interface ValuePoint {
  day: string;
  valuePaise: number;
  /** What the shares held that day cost. */
  investedPaise: number;
}

/**
 * The value at each trading day's close from the first trade, and today's
 * from the latest prices: each symbol's shares that day at its close, or its
 * last close before when it didn't trade.
 */
export function valueOverTime(portfolio: Portfolio, now: number): ValuePoint[] {
  const first = portfolio.trades[0]?.day;
  if (!first) return [];
  const today = istDay(now);
  const days = [...new Set([...portfolio.closes.map((close) => close.day).filter((day) => day >= first && day < today), today])].toSorted();
  const held = holdingsByDay(portfolio.trades, portfolio.actions, days);
  const closes = new Map<string, Map<string, number>>();
  for (const close of portfolio.closes) closes.set(close.symbol, (closes.get(close.symbol) ?? new Map()).set(close.day, close.closePaise));
  const latest = currentPrices(portfolio.closes, portfolio.quotes);
  const last = new Map<string, number>();
  return days.map((day) => {
    let valuePaise = 0;
    let investedPaise = 0;
    for (const [symbol, { quantity, costPaise }] of held.get(day) ?? []) {
      const close = day === today ? latest.get(symbol)?.pricePaise : closes.get(symbol)?.get(day);
      if (close !== undefined) last.set(symbol, close);
      if (quantity === 0) continue;
      investedPaise += costPaise;
      const price = last.get(symbol);
      valuePaise += price === undefined ? costPaise : quantity * price;
    }
    return { day, valuePaise, investedPaise };
  });
}

export interface LoanFunded {
  /** What the shares still held from the loan's buys cost. */
  costPaise: number;
  /** What they're worth now; at cost while a symbol has no price. */
  valuePaise: number;
}

/** What the shares bought with family-loan money, and still held (bonus shares too), cost and are worth. */
export function loanFundedValue(investments: Investments): LoanFunded {
  const prices = new Map(investments.holdings.map((row) => [row.symbol, row.price?.pricePaise ?? null]));
  let costPaise = 0;
  let valuePaise = 0;
  for (const position of investments.positions.values()) {
    for (const lot of position.lots) {
      if (lot.loanId === null) continue;
      costPaise += lot.costPaise;
      const price = prices.get(position.symbol) ?? null;
      valuePaise += price === null ? lot.costPaise : lot.quantity * price;
    }
  }
  return { costPaise, valuePaise };
}
