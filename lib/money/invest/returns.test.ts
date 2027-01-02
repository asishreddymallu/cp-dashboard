import { describe, expect, it } from "vitest";
import type { Dividend, Trade } from "./model";
import { cashFlows, simpleReturn, xirr, type Flow } from "./returns";

const flow = (day: string, rupees: number): Flow => ({ day, amountPaise: rupees * 100 });

describe("xirr", () => {
  it("matches Excel's own XIRR example: 37.34% a year", () => {
    // Microsoft's documentation for XIRR: these flows give 0.373362535.
    const flows = [flow("2008-01-01", -10000), flow("2008-03-01", 2750), flow("2008-10-30", 4250), flow("2009-02-15", 3250), flow("2009-04-01", 2750)];
    expect(xirr(flows)).toBeCloseTo(0.373362535, 8);
  });

  it("gives 10% for ₹1,000 that became ₹1,100 in 365 days", () => {
    expect(xirr([flow("2027-01-01", -1000), flow("2028-01-01", 1100)])).toBeCloseTo(0.1, 9);
  });

  it("gives a loss as a negative rate", () => {
    expect(xirr([flow("2027-01-01", -1000), flow("2028-01-01", 800)])).toBeCloseTo(-0.2, 9);
  });

  it("finds a steep rate Newton's method can't, by halving the range", () => {
    // ₹1 to ₹3 in 10 days: 3^36.5 − 1 a year, far past where Newton's method starts.
    const rate = xirr([flow("2027-01-01", -1), flow("2027-01-11", 3)]);
    expect(rate).not.toBeNull();
    expect(Math.log1p(rate ?? 0)).toBeCloseTo(Math.log(3) * 36.5, 3);
  });

  it("has no answer without money both out and in", () => {
    expect(xirr([])).toBeNull();
    expect(xirr([flow("2027-01-01", -1000)])).toBeNull();
    expect(xirr([flow("2027-01-01", 1000)])).toBeNull();
  });
});

describe("simpleReturn", () => {
  it("is what came back and what's held, against what went in", () => {
    expect(simpleReturn([flow("2027-01-01", -1000), flow("2027-01-10", 50), flow("2027-02-01", 1100)])).toBeCloseTo(0.15, 12);
    expect(simpleReturn([flow("2027-01-01", 1000)])).toBeNull();
  });
});

describe("cashFlows", () => {
  const trades: Trade[] = [
    { id: "b", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy", quantity: 10, pricePaise: 28926, chargesPaise: 1593, note: null, loanId: null, createdAt: 1 },
    { id: "s", day: "2027-01-15", symbol: "NIFTYBEES", side: "sell", quantity: 4, pricePaise: 29500, chargesPaise: 1200, note: null, loanId: null, createdAt: 2 },
  ];
  const dividends: Dividend[] = [{ id: "d", symbol: "NIFTYBEES", day: "2027-01-10", amountPaise: 1200, note: null }];

  it("puts buys out (with charges), sells and dividends in (less charges), then today's value, by day", () => {
    expect(cashFlows(trades, dividends, "2027-02-01", 174600)).toEqual([
      { day: "2027-01-04", amountPaise: -290853 },
      { day: "2027-01-10", amountPaise: 1200 },
      { day: "2027-01-15", amountPaise: 116800 },
      { day: "2027-02-01", amountPaise: 174600 },
    ]);
  });

  it("leaves today's value out when nothing's held", () => {
    expect(cashFlows(trades, [], "2027-02-01", 0)).toHaveLength(2);
  });
});
