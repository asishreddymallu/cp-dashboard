import type { CorporateAction, Trade } from "./model";

/*
 * Holdings from the trades, first in first out (docs/MONEY.md): India's tax
 * rules and brokers' statements sell the oldest shares first, so Kernel does
 * too. Each buy is a lot with its shares and its cost (price × shares +
 * charges). A sell takes shares from the oldest lots; the cost it takes is
 * its share of the lot's cost, in whole paise, so what's left always adds up.
 *
 * Splits and bonus issues come in on their ex-date, before that day's trades:
 *   split: every lot's shares scale (1 → 5), keeping its cost and its day;
 *   bonus: each lot gets its new shares as a new lot that cost nothing,
 *          dated the ex-date, placed after the lots already held.
 * Either way the company allots on the whole holding, so the total is
 * rounded down once and shared over the lots by largest remainder. A share's
 * fraction is paid in cash: log it as a dividend.
 *
 * Each lot also carries its buy's charges on the shares it still holds (a
 * sell takes its share of them as it does of the cost), so the charges paid
 * on what's held are known; a bonus lot's are 0.
 */

export interface Lot {
  /** The buy it came from, or the bonus issue that made it. */
  sourceId: string;
  day: string;
  quantity: number;
  costPaise: number;
  /** The part of `costPaise` that was its buy's charges, on the shares it still holds. */
  chargesPaise: number;
  /** The family-loan borrowing that paid for it (a bonus lot keeps its parent's). */
  loanId: string | null;
  bonus: boolean;
}

export interface Sale {
  tradeId: string;
  day: string;
  quantity: number;
  /** Shares × price, less the sell's charges. */
  proceedsPaise: number;
  /** What the shares sold had cost. */
  costPaise: number;
  realisedPaise: number;
}

export interface Position {
  symbol: string;
  quantity: number;
  /** What the shares still held cost. */
  costPaise: number;
  /** The buys' charges on the shares still held (part of `costPaise`). */
  chargesPaise: number;
  lots: Lot[];
  sales: Sale[];
  realisedPaise: number;
  /** Fractions of a share a split or bonus left, paid in cash, by the action's id. */
  fractions: { actionId: string; day: string; shares: number }[];
}

export interface Oversold {
  symbol: string;
  day: string;
  tradeId: string;
  held: number;
  selling: number;
}

export type Replayed = { ok: true; positions: Map<string, Position> } | { ok: false; oversold: Oversold };

type Event = { day: string; order: number; at: number; id: string } & (
  | { type: "action"; action: CorporateAction }
  | { type: "trade"; trade: Trade }
);

/** Within a day: splits and bonuses first (the ex-date opens the day), then buys, then sells. */
const ORDER = { action: 0, buy: 1, sell: 2 } as const;

/** Every trade and action in the order they happened. */
export function eventsOf(trades: readonly Trade[], actions: readonly CorporateAction[]): Event[] {
  const events: Event[] = [
    ...actions.map((action): Event => ({ type: "action", action, day: action.day, order: ORDER.action, at: 0, id: action.id })),
    ...trades.map((trade): Event => ({ type: "trade", trade, day: trade.day, order: ORDER[trade.side], at: trade.createdAt, id: trade.id })),
  ];
  return events.toSorted(
    (a, b) => a.day.localeCompare(b.day) || a.order - b.order || a.at - b.at || a.id.localeCompare(b.id),
  );
}

/** a × b ÷ c in whole paise, rounded half up, exact past 2^53. */
export function mulDiv(a: number, b: number, c: number): number {
  const two = BigInt(2);
  const numerator = BigInt(a) * BigInt(b);
  const divisor = BigInt(c);
  return Number((numerator * two + divisor) / (divisor * two));
}

/**
 * `total` shared over `weights` in proportion, each rounded down and the
 * rest given one at a time to the largest remainders (the earlier on a tie).
 */
export function shareOut(total: number, weights: readonly number[], denominator: number): number[] {
  const exact = weights.map((weight) => BigInt(weight) * BigInt(total));
  const sum = BigInt(denominator);
  const floors = exact.map((value) => Number(value / sum));
  let left = total - floors.reduce((all, each) => all + each, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value % sum }))
    .toSorted((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  const shares = [...floors];
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

function emptyPosition(symbol: string): Position {
  return { symbol, quantity: 0, costPaise: 0, chargesPaise: 0, lots: [], sales: [], realisedPaise: 0, fractions: [] };
}

const held = (lots: readonly Lot[]) => lots.reduce((total, lot) => total + lot.quantity, 0);

function applySplit(position: Position, action: CorporateAction): Position {
  const before = held(position.lots);
  if (before === 0) return position;
  const exact = (before * action.newShares) / action.perHeld;
  const total = Math.floor(exact);
  const shares = shareOut(total, position.lots.map((lot) => lot.quantity * action.newShares), before * action.newShares);
  const scaled = position.lots.map((lot, index) => ({ ...lot, quantity: shares[index] ?? 0 }));
  // A lot a consolidation leaves with no whole share is gone: its cost is booked as a loss until the cash is logged.
  const emptied = scaled.filter((lot) => lot.quantity === 0).reduce((cost, lot) => cost + lot.costPaise, 0);
  const lots = scaled.filter((lot) => lot.quantity > 0);
  return withLots(
    { ...position, realisedPaise: position.realisedPaise - emptied, fractions: noteFraction(position, action, exact - total) },
    lots,
  );
}

function applyBonus(position: Position, action: CorporateAction): Position {
  const before = held(position.lots);
  if (before === 0) return position;
  const exact = (before * action.newShares) / action.perHeld;
  const total = Math.floor(exact);
  const shares = shareOut(total, position.lots.map((lot) => lot.quantity), before);
  const bonusLots = position.lots.flatMap((lot, index): Lot[] => {
    const quantity = shares[index] ?? 0;
    return quantity === 0 ? [] : [{ sourceId: action.id, day: action.day, quantity, costPaise: 0, chargesPaise: 0, loanId: lot.loanId, bonus: true }];
  });
  return withLots({ ...position, fractions: noteFraction(position, action, exact - total) }, [...position.lots, ...bonusLots]);
}

function noteFraction(position: Position, action: CorporateAction, shares: number): Position["fractions"] {
  return shares > 0 ? [...position.fractions, { actionId: action.id, day: action.day, shares }] : position.fractions;
}

function withLots(position: Position, lots: Lot[]): Position {
  return {
    ...position,
    lots,
    quantity: held(lots),
    costPaise: lots.reduce((total, lot) => total + lot.costPaise, 0),
    chargesPaise: lots.reduce((total, lot) => total + lot.chargesPaise, 0),
  };
}

function applyBuy(position: Position, trade: Trade): Position {
  const lot: Lot = {
    sourceId: trade.id,
    day: trade.day,
    quantity: trade.quantity,
    costPaise: trade.quantity * trade.pricePaise + trade.chargesPaise,
    chargesPaise: trade.chargesPaise,
    loanId: trade.loanId,
    bonus: false,
  };
  return withLots(position, [...position.lots, lot]);
}

function applySell(position: Position, trade: Trade): Position | Oversold {
  if (trade.quantity > position.quantity) {
    return { symbol: trade.symbol, day: trade.day, tradeId: trade.id, held: position.quantity, selling: trade.quantity };
  }
  let left = trade.quantity;
  let cost = 0;
  const lots: Lot[] = [];
  for (const lot of position.lots) {
    if (left === 0) {
      lots.push(lot);
      continue;
    }
    const take = Math.min(lot.quantity, left);
    const whole = take === lot.quantity;
    const taken = whole ? lot.costPaise : mulDiv(lot.costPaise, take, lot.quantity);
    cost += taken;
    left -= take;
    if (!whole) {
      const chargesTaken = mulDiv(lot.chargesPaise, take, lot.quantity);
      lots.push({ ...lot, quantity: lot.quantity - take, costPaise: lot.costPaise - taken, chargesPaise: lot.chargesPaise - chargesTaken });
    }
  }
  const proceedsPaise = trade.quantity * trade.pricePaise - trade.chargesPaise;
  const sale: Sale = { tradeId: trade.id, day: trade.day, quantity: trade.quantity, proceedsPaise, costPaise: cost, realisedPaise: proceedsPaise - cost };
  return withLots({ ...position, sales: [...position.sales, sale], realisedPaise: position.realisedPaise + sale.realisedPaise }, lots);
}

const isOversold = (value: Position | Oversold): value is Oversold => "selling" in value;

/**
 * Each symbol's holding after every trade and action up to `until` (a day,
 * inclusive; all of them when none), or the first sell of more shares than
 * were held that day.
 */
export function replay(trades: readonly Trade[], actions: readonly CorporateAction[], until?: string): Replayed {
  const positions = new Map<string, Position>();
  for (const event of eventsOf(trades, actions)) {
    if (until !== undefined && event.day > until) break;
    const symbol = event.type === "action" ? event.action.symbol : event.trade.symbol;
    const position = positions.get(symbol) ?? emptyPosition(symbol);
    const next = step(position, event);
    if (isOversold(next)) return { ok: false, oversold: next };
    positions.set(symbol, next);
  }
  return { ok: true, positions };
}

function step(position: Position, event: Event): Position | Oversold {
  if (event.type === "action") {
    return event.action.kind === "split" ? applySplit(position, event.action) : applyBonus(position, event.action);
  }
  return event.trade.side === "buy" ? applyBuy(position, event.trade) : applySell(position, event.trade);
}

/** A symbol's shares and what they cost, at the end of a day. */
export interface Held {
  quantity: number;
  costPaise: number;
}

/**
 * Each day's holdings, for the value over time: `days` in order, each with
 * every symbol's shares and cost after that day's trades and actions.
 */
export function holdingsByDay(
  trades: readonly Trade[],
  actions: readonly CorporateAction[],
  days: readonly string[],
): Map<string, Map<string, Held>> {
  const events = eventsOf(trades, actions);
  const result = new Map<string, Map<string, Held>>();
  const positions = new Map<string, Position>();
  let next = 0;
  for (const day of days) {
    while (next < events.length && (events[next]?.day ?? "") <= day) {
      const event = events[next] as Event;
      const symbol = event.type === "action" ? event.action.symbol : event.trade.symbol;
      const stepped = step(positions.get(symbol) ?? emptyPosition(symbol), event);
      // An oversold sell can't be saved; were one there, it's skipped rather than guessed at.
      if (!isOversold(stepped)) positions.set(symbol, stepped);
      next += 1;
    }
    result.set(day, new Map([...positions].map(([symbol, position]) => [symbol, { quantity: position.quantity, costPaise: position.costPaise }])));
  }
  return result;
}
