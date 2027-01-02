import { DAY_MS } from "@/lib/date";
import type { Dividend, Trade } from "./model";

/*
 * Returns (docs/MONEY.md, round 2). The annual return is XIRR, as Excel and
 * brokers work it out: the yearly rate at which every buy (money out), sell
 * and dividend (money in) and today's value (as if sold today) net to zero.
 * A rate is a ratio, so it's a float; the amounts it's worked from are paise.
 */

export interface Flow {
  day: string;
  /** Money in is positive, money out negative. */
  amountPaise: number;
}

const YEAR_DAYS = 365;
const TOLERANCE = 1e-9;
const MAX_STEPS = 100;
const LOWEST_RATE = -0.999999;
const HIGHEST_RATE = 1e6;

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/** Every trade and dividend as money in or out, then today's value as money in. */
export function cashFlows(trades: readonly Trade[], dividends: readonly Dividend[], today: string, valuePaise: number): Flow[] {
  const flows: Flow[] = [
    ...trades.map((trade) => {
      const gross = trade.quantity * trade.pricePaise;
      return { day: trade.day, amountPaise: trade.side === "buy" ? -(gross + trade.chargesPaise) : gross - trade.chargesPaise };
    }),
    ...dividends.map((dividend) => ({ day: dividend.day, amountPaise: dividend.amountPaise })),
  ];
  if (valuePaise > 0) flows.push({ day: today, amountPaise: valuePaise });
  return flows.toSorted((a, b) => a.day.localeCompare(b.day));
}

function presentValue(flows: readonly Flow[], rate: number): { value: number; slope: number } {
  const start = dayNumber(flows[0]?.day ?? "");
  let value = 0;
  let slope = 0;
  for (const flow of flows) {
    const years = (dayNumber(flow.day) - start) / YEAR_DAYS;
    const factor = (1 + rate) ** years;
    value += flow.amountPaise / factor;
    slope -= (years * flow.amountPaise) / (factor * (1 + rate));
  }
  return { value, slope };
}

/**
 * The yearly rate (0.12 is 12%) that nets the flows to zero, or null when
 * there's none: no money both out and in, or no rate that fits.
 */
export function xirr(flows: readonly Flow[]): number | null {
  if (!flows.some((flow) => flow.amountPaise < 0) || !flows.some((flow) => flow.amountPaise > 0)) return null;
  // Newton's method from 10% first: quick when it converges.
  let rate = 0.1;
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const { value, slope } = presentValue(flows, rate);
    if (!Number.isFinite(value) || slope === 0) break;
    const next = rate - value / slope;
    if (!Number.isFinite(next) || next <= LOWEST_RATE) break;
    if (Math.abs(next - rate) < TOLERANCE) return next;
    rate = next;
  }
  return bisect(flows);
}

/** Halves the range until it fits: slower, but it doesn't wander off. */
function bisect(flows: readonly Flow[]): number | null {
  let low = LOWEST_RATE;
  let high = HIGHEST_RATE;
  let lowValue = presentValue(flows, low).value;
  if (Math.sign(lowValue) === Math.sign(presentValue(flows, high).value)) return null;
  for (let step = 0; step < 400; step += 1) {
    const middle = (low + high) / 2;
    const value = presentValue(flows, middle).value;
    if (Math.abs(high - low) < TOLERANCE) return middle;
    if (Math.sign(value) === Math.sign(lowValue)) {
      low = middle;
      lowValue = value;
    } else high = middle;
  }
  return (low + high) / 2;
}

/**
 * The simple return, for holdings too new for a yearly rate: what came back
 * and what's held now, against everything put in. Null with nothing put in.
 */
export function simpleReturn(flows: readonly Flow[]): number | null {
  const paidIn = flows.filter((flow) => flow.amountPaise < 0).reduce((total, flow) => total - flow.amountPaise, 0);
  if (paidIn === 0) return null;
  const cameBack = flows.filter((flow) => flow.amountPaise > 0).reduce((total, flow) => total + flow.amountPaise, 0);
  return (cameBack - paidIn) / paidIn;
}
