import { describe, expect, it } from "vitest";
import { istDayAt } from "@/lib/date";
import { EMPTY_PORTFOLIO, type Portfolio, type Trade } from "./model";
import { adjustedPrevClose, allocationOf, dayChangeOf, financialYearOf, investmentsOf, loanFundedValue, valueOverTime } from "./views";

const NOW = istDayAt("2027-01-06", 12, 0); // Wed 6 Jan
const trade = (fields: Partial<Trade> & Pick<Trade, "id" | "day" | "symbol" | "side" | "quantity" | "pricePaise">): Trade => ({ chargesPaise: 0, note: null, loanId: null, createdAt: 0, ...fields });

const PORTFOLIO: Portfolio = {
  ...EMPTY_PORTFOLIO,
  symbols: [
    { symbol: "NIFTYBEES", isin: null, name: "Nifty 50 ETF", kind: "etf", series: null, listed: true },
    { symbol: "RELIANCE", isin: null, name: "Reliance Industries Limited", kind: "equity", series: "EQ", listed: true },
  ],
  trades: [
    trade({ id: "n1", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy", quantity: 10, pricePaise: 28000, chargesPaise: 1000, loanId: "loan" }),
    trade({ id: "r1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 2, pricePaise: 120000 }),
    trade({ id: "n2", day: "2027-01-05", symbol: "NIFTYBEES", side: "sell", quantity: 5, pricePaise: 29000 }),
  ],
  dividends: [{ id: "d", symbol: "RELIANCE", day: "2027-01-05", amountPaise: 500, note: null }],
  closes: [
    { symbol: "NIFTYBEES", day: "2027-01-04", closePaise: 28500, source: "nse" },
    { symbol: "RELIANCE", day: "2027-01-04", closePaise: 121000, source: "nse" },
    { symbol: "NIFTYBEES", day: "2027-01-05", closePaise: 29000, source: "nse" },
    { symbol: "RELIANCE", day: "2027-01-05", closePaise: 122000, source: "nse" },
  ],
  quotes: [{ symbol: "NIFTYBEES", pricePaise: 29500, prevClosePaise: null, marketAt: istDayAt("2027-01-06", 11, 50), source: "yahoo", fetchedAt: NOW }],
};

describe("investmentsOf", () => {
  const { holdings, summary, problem } = investmentsOf(PORTFOLIO, NOW);

  it("lists each holding, largest value first, with its cost, average, price, P&L and day's change", () => {
    expect(problem).toBeNull();
    expect(holdings.map((row) => [row.symbol, row.name, row.quantity, row.costPaise, row.averagePaise, row.price?.pricePaise, row.valuePaise, row.pnlPaise, row.dayChangePaise])).toEqual([
      ["RELIANCE", "Reliance Industries Limited", 2, 240000, 120000, 122000, 244000, 4000, 2000],
      ["NIFTYBEES", "Nifty 50 ETF", 5, 140500, 28100, 29500, 147500, 7000, 2500],
    ]);
  });

  it("totals them, with the day's change from the holdings priced on the latest day", () => {
    expect(summary).toMatchObject({
      investedPaise: 380500,
      valuePaise: 391500,
      pnlPaise: 11000,
      dayChangePaise: 2500,
      dayChangeDay: "2027-01-06",
      realisedPaise: 5 * 29000 - 140500,
      dividendsPaise: 500,
      unpriced: [],
    });
    expect(summary.pnlRate).toBeCloseTo(11000 / 380500, 12);
  });

  it("gives the simple return before the first buy is 90 days old, and XIRR after", () => {
    expect(summary.annual?.kind).toBe("simple");
    const later = investmentsOf(PORTFOLIO, istDayAt("2027-04-06", 12, 0));
    expect(later.summary.annual?.kind).toBe("xirr");
    expect(investmentsOf(EMPTY_PORTFOLIO, NOW).summary.annual).toBeNull();
  });

  it("counts a holding with no price yet at its cost, naming it", () => {
    const unpriced = investmentsOf({ ...PORTFOLIO, closes: [], quotes: [] }, NOW);
    expect(unpriced.summary).toMatchObject({ valuePaise: 380500, pnlPaise: 0, unpriced: ["RELIANCE", "NIFTYBEES"] });
  });

  it("gives each holding the charges paid on the shares it still holds, first in first out", () => {
    // NIFTYBEES: 5 of the 10 bought for ₹10 of charges are sold, so ₹5 stays on the 5 held.
    expect(holdings.map((row) => [row.symbol, row.chargesPaise])).toEqual([
      ["RELIANCE", 0],
      ["NIFTYBEES", 500],
    ]);
  });

  it("totals the charges paid, all time and in this financial year (April to March)", () => {
    const earlier = trade({ id: "old", day: "2026-03-31", symbol: "RELIANCE", side: "buy", quantity: 1, pricePaise: 100000, chargesPaise: 250 });
    const sold = trade({ id: "n3", day: "2027-01-06", symbol: "NIFTYBEES", side: "sell", quantity: 1, pricePaise: 29500, chargesPaise: 40 });
    const { summary: totals } = investmentsOf({ ...PORTFOLIO, trades: [earlier, ...PORTFOLIO.trades, sold] }, NOW);
    expect(totals.charges).toEqual({ allTimePaise: 1290, yearPaise: 1040, year: { label: "FY 2026–27", from: "2026-04-01", to: "2027-03-31" } });
    expect(investmentsOf(EMPTY_PORTFOLIO, NOW).summary.charges).toMatchObject({ allTimePaise: 0, yearPaise: 0 });
  });

  it("says so when a saved sell is more than was held", () => {
    const broken = investmentsOf({ ...PORTFOLIO, trades: [...PORTFOLIO.trades, trade({ id: "x", day: "2027-01-06", symbol: "RELIANCE", side: "sell", quantity: 9, pricePaise: 1 })] }, NOW);
    expect(broken.problem).toBe("A sell of RELIANCE on 2027-01-06 is more than was held: fix it, and the numbers come right.");
    expect(broken.holdings).toEqual([]);
  });
});

describe("financialYearOf", () => {
  it("runs April to March, named by the two years it spans", () => {
    expect(financialYearOf("2027-01-06")).toEqual({ label: "FY 2026–27", from: "2026-04-01", to: "2027-03-31" });
    expect(financialYearOf("2027-04-01")).toEqual({ label: "FY 2027–28", from: "2027-04-01", to: "2028-03-31" });
    expect(financialYearOf("2026-03-31")).toEqual({ label: "FY 2025–26", from: "2025-04-01", to: "2026-03-31" });
    expect(financialYearOf("2099-12-31").label).toBe("FY 2099–00");
  });
});

describe("allocationOf", () => {
  it("gives each holding's share of the value", () => {
    const rows = allocationOf(investmentsOf(PORTFOLIO, NOW).holdings);
    expect(rows.map((row) => row.symbol)).toEqual(["RELIANCE", "NIFTYBEES"]);
    expect(rows[0]?.share).toBeCloseTo(244000 / 391500, 12);
    expect(allocationOf([])).toEqual([]);
  });
});

describe("valueOverTime", () => {
  it("values each trading day's holdings at its close, and today's at the latest prices", () => {
    expect(valueOverTime(PORTFOLIO, NOW)).toEqual([
      { day: "2027-01-04", valuePaise: 10 * 28500 + 2 * 121000, investedPaise: 281000 + 240000 },
      { day: "2027-01-05", valuePaise: 5 * 29000 + 2 * 122000, investedPaise: 140500 + 240000 },
      { day: "2027-01-06", valuePaise: 5 * 29500 + 2 * 122000, investedPaise: 140500 + 240000 },
    ]);
  });

  it("carries a symbol's last close over a day it has none, and starts empty with no trades", () => {
    const gappy = { ...PORTFOLIO, closes: PORTFOLIO.closes.filter((close) => !(close.symbol === "RELIANCE" && close.day === "2027-01-05")) };
    expect(valueOverTime(gappy, NOW)[1]).toEqual({ day: "2027-01-05", valuePaise: 5 * 29000 + 2 * 121000, investedPaise: 380500 });
    expect(valueOverTime(EMPTY_PORTFOLIO, NOW)).toEqual([]);
  });
});

describe("loanFundedValue", () => {
  it("values the loan's shares still held: cost and worth now", () => {
    // 5 of the 10 loan-bought NIFTYBEES were sold first in, first out; 5 remain.
    expect(loanFundedValue(investmentsOf(PORTFOLIO, NOW))).toEqual({ costPaise: 140500, valuePaise: 5 * 29500 });
  });
});

describe("the day's change", () => {
  const close = (prevClosePaise: number | null, at: number | null = null) => ({ symbol: "RELIANCE", pricePaise: 25000, prevClosePaise, day: "2027-03-01", at, source: "nse" as const });
  const split = { id: "a", symbol: "RELIANCE", day: "2027-03-01", kind: "split" as const, perHeld: 1, newShares: 5, note: null };
  const bonus = { ...split, kind: "bonus" as const, perHeld: 1, newShares: 1 };

  it("scales NSE's previous close to the ex-date's shares, but not Yahoo's, which is adjusted", () => {
    expect(adjustedPrevClose(close(124000), [split])).toBe(24800);
    expect(adjustedPrevClose(close(124000), [bonus])).toBe(62000);
    expect(adjustedPrevClose(close(124000), [])).toBe(124000);
    expect(adjustedPrevClose(close(24800, istDayAt("2027-03-01", 11, 0)), [split])).toBe(24800);
    expect(adjustedPrevClose(close(null), [split])).toBeNull();
  });

  it("measures shares bought today from their price, and shares sold today to theirs", () => {
    const today = (side: "buy" | "sell", quantity: number, pricePaise: number) => trade({ id: `${side}${quantity}`, day: "2027-03-01", symbol: "RELIANCE", side, quantity, pricePaise });
    // 10 held through the day (+₹5 each), 2 bought at ₹252 (−₹2 each), 3 sold at ₹251 (+₹6 each from ₹245).
    expect(dayChangeOf(12, 25000, 24500, [today("buy", 2, 25200), today("sell", 3, 25100)])).toBe(10 * 500 + 2 * -200 + 3 * 600);
    expect(dayChangeOf(10, 25000, 24500, [])).toBe(5000);
  });

  it("on a split's ex-date, shows the move and not the split as a loss", () => {
    const portfolio: Portfolio = {
      ...EMPTY_PORTFOLIO,
      trades: [trade({ id: "r", day: "2027-02-01", symbol: "RELIANCE", side: "buy", quantity: 2, pricePaise: 120000 })],
      actions: [split],
      closes: [
        { symbol: "RELIANCE", day: "2027-02-26", closePaise: 124000, source: "nse" },
        { symbol: "RELIANCE", day: "2027-03-01", closePaise: 25000, source: "nse" },
      ],
    };
    const row = investmentsOf(portfolio, istDayAt("2027-03-01", 18, 0)).holdings[0];
    expect(row).toMatchObject({ quantity: 10, dayChangePaise: 10 * (25000 - 24800) });
  });
});
