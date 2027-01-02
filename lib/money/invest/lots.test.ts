import { describe, expect, it } from "vitest";
import { holdingsByDay, mulDiv, replay, shareOut } from "./lots";
import type { CorporateAction, Trade } from "./model";

let made = 0;
function trade(fields: Partial<Trade> & Pick<Trade, "day" | "side" | "quantity" | "pricePaise">): Trade {
  made += 1;
  return { id: `t${made}`, symbol: "NIFTYBEES", chargesPaise: 0, note: null, loanId: null, createdAt: made, ...fields };
}
const buy = (day: string, quantity: number, pricePaise: number, more: Partial<Trade> = {}) => trade({ day, side: "buy", quantity, pricePaise, ...more });
const sell = (day: string, quantity: number, pricePaise: number, more: Partial<Trade> = {}) => trade({ day, side: "sell", quantity, pricePaise, ...more });
const action = (fields: Partial<CorporateAction> & Pick<CorporateAction, "day" | "kind" | "perHeld" | "newShares">): CorporateAction => ({
  id: `a-${fields.day}`,
  symbol: "NIFTYBEES",
  note: null,
  ...fields,
});

function position(trades: Trade[], actions: CorporateAction[] = [], symbol = "NIFTYBEES") {
  const replayed = replay(trades, actions);
  if (!replayed.ok) throw new Error(`oversold: ${JSON.stringify(replayed.oversold)}`);
  const found = replayed.positions.get(symbol);
  if (!found) throw new Error(`no position for ${symbol}`);
  return found;
}

describe("mulDiv and shareOut", () => {
  it("rounds half up in whole paise, exact past 2^53", () => {
    expect(mulDiv(290853, 4, 10)).toBe(116341);
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(1_000_000_000_000_000, 10_000_000, 30_000_000)).toBe(333_333_333_333_333);
  });

  it("shares a total by largest remainder, the earlier lot winning a tie", () => {
    expect(shareOut(3, [1, 1, 1], 3)).toEqual([1, 1, 1]);
    expect(shareOut(1, [1, 1], 2)).toEqual([1, 0]);
    expect(shareOut(7, [3, 7], 10)).toEqual([2, 5]);
  });
});

describe("charges on the shares still held", () => {
  it("keeps each lot's share of its buy's charges, first in first out", () => {
    // Selling 20 takes the 5 and the 10, then 5 of the 20; the rest keep their charges.
    const held = position([
      buy("2026-08-03", 5, 20000, { chargesPaise: 100 }),
      buy("2026-09-07", 10, 18000, { chargesPaise: 150 }),
      buy("2026-10-05", 20, 15000, { chargesPaise: 300 }),
      sell("2026-11-02", 20, 17000, { chargesPaise: 250 }),
      buy("2026-12-07", 10, 16000, { chargesPaise: 200 }),
    ]);
    expect(held.lots.map((lot) => [lot.day, lot.quantity, lot.chargesPaise])).toEqual([
      ["2026-10-05", 15, 225],
      ["2026-12-07", 10, 200],
    ]);
    expect(held).toMatchObject({ quantity: 25, costPaise: 385425, chargesPaise: 425, realisedPaise: -15575 });
  });

  it("keeps a lot's charges through a split, and gives a bonus lot none", () => {
    const held = position([buy("2027-01-04", 2, 10000, { chargesPaise: 30 })], [
      action({ day: "2027-02-01", kind: "split", perHeld: 1, newShares: 5 }),
      action({ day: "2027-03-01", kind: "bonus", perHeld: 1, newShares: 1 }),
    ]);
    expect(held.lots.map((lot) => [lot.quantity, lot.chargesPaise, lot.bonus])).toEqual([
      [10, 30, false],
      [10, 0, true],
    ]);
    expect(held.chargesPaise).toBe(30);
  });

  it("leaves no charges once everything is sold", () => {
    expect(position([buy("2027-01-04", 3, 100, { chargesPaise: 7 }), sell("2027-01-05", 3, 100)]).chargesPaise).toBe(0);
  });
});

describe("buying and selling, first in first out", () => {
  it("counts a buy's charges in its cost", () => {
    const held = position([buy("2027-01-04", 10, 28926, { chargesPaise: 1593 })]);
    expect(held).toMatchObject({ quantity: 10, costPaise: 290853, realisedPaise: 0 });
  });

  it("sells the oldest shares first, taking their share of the lot's cost", () => {
    const held = position([
      buy("2027-01-04", 10, 28926, { chargesPaise: 1593 }),
      buy("2027-01-10", 5, 30000),
      sell("2027-01-15", 4, 29500, { chargesPaise: 1200 }),
    ]);
    // 4 of the first lot's 10 cost 116341 (of 290853); 4 × ₹295 less ₹12 charges is 116800.
    expect(held.sales).toEqual([{ tradeId: expect.any(String), day: "2027-01-15", quantity: 4, proceedsPaise: 116800, costPaise: 116341, realisedPaise: 459 }]);
    expect(held.lots.map((lot) => [lot.day, lot.quantity, lot.costPaise])).toEqual([
      ["2027-01-04", 6, 174512],
      ["2027-01-10", 5, 150000],
    ]);
    expect(held).toMatchObject({ quantity: 11, costPaise: 324512, realisedPaise: 459 });
  });

  it("keeps every paise: selling a lot in three parts takes exactly its cost", () => {
    const held = position([buy("2027-01-04", 3, 33333, { chargesPaise: 1 }), sell("2027-01-05", 1, 100), sell("2027-01-06", 1, 100), sell("2027-01-07", 1, 100)]);
    expect(held.sales.reduce((total, sale) => total + sale.costPaise, 0)).toBe(100000);
    expect(held).toMatchObject({ quantity: 0, costPaise: 0, lots: [] });
  });

  it("runs across lots: a sell bigger than the oldest lot takes the next one too", () => {
    const held = position([buy("2027-01-04", 2, 10000), buy("2027-01-05", 3, 20000), sell("2027-01-06", 4, 30000)]);
    expect(held.sales[0]).toMatchObject({ costPaise: 20000 + 2 * 20000, proceedsPaise: 120000, realisedPaise: 60000 });
    expect(held.lots).toEqual([expect.objectContaining({ day: "2027-01-05", quantity: 1, costPaise: 20000 })]);
  });

  it("buys before sells on the same day, whatever order they were written in", () => {
    const sold = sell("2027-01-04", 5, 11000, { createdAt: 1 });
    const bought = buy("2027-01-04", 5, 10000, { createdAt: 2 });
    expect(position([sold, bought])).toMatchObject({ quantity: 0, realisedPaise: 5000 });
  });

  it("refuses a sell of more than was held that day, naming it", () => {
    const over = sell("2027-01-05", 11, 100);
    expect(replay([buy("2027-01-04", 10, 100), over, buy("2027-01-06", 5, 100)], [])).toEqual({
      ok: false,
      oversold: { symbol: "NIFTYBEES", day: "2027-01-05", tradeId: over.id, held: 10, selling: 11 },
    });
  });

  it("keeps symbols apart", () => {
    const replayed = replay([buy("2027-01-04", 10, 100), buy("2027-01-04", 2, 250600, { symbol: "TCS" })], []);
    expect(replayed.ok && [...replayed.positions.keys()].toSorted()).toEqual(["NIFTYBEES", "TCS"]);
  });

  it("stops at `until`, counting that day", () => {
    const replayed = replay([buy("2027-01-04", 10, 100), sell("2027-01-05", 4, 100), sell("2027-01-06", 4, 100)], [], "2027-01-05");
    expect(replayed.ok && replayed.positions.get("NIFTYBEES")?.quantity).toBe(6);
  });
});

describe("splits", () => {
  it("scales every lot's shares from the ex-date, keeping cost and day", () => {
    const held = position([buy("2027-01-04", 10, 250000), buy("2027-02-01", 3, 260000)], [action({ day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5 })]);
    expect(held.lots.map((lot) => [lot.day, lot.quantity, lot.costPaise])).toEqual([
      ["2027-01-04", 50, 2500000],
      ["2027-02-01", 15, 780000],
    ]);
    expect(held).toMatchObject({ quantity: 65, costPaise: 3280000 });
  });

  it("comes before the ex-date's own trades: a buy that day is at the new price", () => {
    const held = position([buy("2027-01-04", 2, 100000), buy("2027-03-01", 5, 20000)], [action({ day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5 })]);
    expect(held.quantity).toBe(15);
  });

  it("rounds a consolidation down once, over the lots by largest remainder, noting the cash fraction", () => {
    const held = position([buy("2027-01-04", 7, 1000), buy("2027-01-05", 8, 1000)], [action({ day: "2027-03-01", kind: "split", perHeld: 10, newShares: 1 })]);
    // 15 shares become 1.5: one whole share, to the lot with the larger remainder (8 → 0.8).
    expect(held.lots.map((lot) => [lot.day, lot.quantity])).toEqual([["2027-01-05", 1]]);
    expect(held.fractions).toEqual([{ actionId: "a-2027-03-01", day: "2027-03-01", shares: 0.5 }]);
    // The lot left with no whole share books its cost as a loss until its cash is logged.
    expect(held.realisedPaise).toBe(-7000);
  });

  it("does nothing to a symbol you didn't hold on the ex-date", () => {
    const held = position([buy("2027-04-01", 2, 100)], [action({ day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5 })]);
    expect(held.quantity).toBe(2);
  });
});

describe("bonus issues", () => {
  it("adds a zero-cost lot per lot on the ex-date, after the lots held, keeping each lot's loan", () => {
    const held = position(
      [buy("2027-01-04", 10, 100000, { loanId: "loan-1" }), buy("2027-01-05", 4, 100000)],
      [action({ day: "2027-03-01", kind: "bonus", perHeld: 2, newShares: 1 })],
    );
    expect(held.lots.map((lot) => [lot.day, lot.quantity, lot.costPaise, lot.loanId, lot.bonus])).toEqual([
      ["2027-01-04", 10, 1000000, "loan-1", false],
      ["2027-01-05", 4, 400000, null, false],
      ["2027-03-01", 5, 0, "loan-1", true],
      ["2027-03-01", 2, 0, null, true],
    ]);
    expect(held).toMatchObject({ quantity: 21, costPaise: 1400000 });
  });

  it("allots on the whole holding: two 1-share lots on 1 for 2 get one bonus share between them", () => {
    const held = position([buy("2027-01-04", 1, 100), buy("2027-01-05", 1, 100)], [action({ day: "2027-03-01", kind: "bonus", perHeld: 2, newShares: 1 })]);
    expect(held.quantity).toBe(3);
    expect(held.fractions).toEqual([]);
  });

  it("sells the bought shares before the bonus ones, as tax does", () => {
    const held = position(
      [buy("2027-01-04", 2, 10000), sell("2027-04-01", 2, 15000)],
      [action({ day: "2027-03-01", kind: "bonus", perHeld: 1, newShares: 1 })],
    );
    expect(held.sales[0]).toMatchObject({ costPaise: 20000, realisedPaise: 10000 });
    expect(held.lots).toEqual([expect.objectContaining({ quantity: 2, costPaise: 0, bonus: true })]);
  });

  it("notes a fraction of a share paid in cash", () => {
    const held = position([buy("2027-01-04", 3, 100)], [action({ day: "2027-03-01", kind: "bonus", perHeld: 2, newShares: 1 })]);
    expect(held.quantity).toBe(4);
    expect(held.fractions).toEqual([{ actionId: "a-2027-03-01", day: "2027-03-01", shares: 0.5 }]);
  });
});

describe("holdingsByDay", () => {
  it("gives each day's shares after that day's trades and actions", () => {
    const byDay = holdingsByDay(
      [buy("2027-01-04", 10, 100), sell("2027-01-06", 4, 100), buy("2027-01-06", 1, 500, { symbol: "TCS" })],
      [action({ day: "2027-01-07", kind: "split", perHeld: 1, newShares: 2 })],
      ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"],
    );
    const on = (day: string) => Object.fromEntries([...(byDay.get(day) ?? [])].map(([symbol, held]) => [symbol, [held.quantity, held.costPaise]]));
    expect(on("2027-01-03")).toEqual({});
    expect(on("2027-01-05")).toEqual({ NIFTYBEES: [10, 1000] });
    expect(on("2027-01-06")).toEqual({ NIFTYBEES: [6, 600], TCS: [1, 500] });
    expect(on("2027-01-07")).toEqual({ NIFTYBEES: [12, 600], TCS: [1, 500] });
  });

  it("skips an oversold sell rather than guessing", () => {
    const byDay = holdingsByDay([buy("2027-01-04", 1, 100), sell("2027-01-05", 5, 100)], [], ["2027-01-05"]);
    expect(byDay.get("2027-01-05")?.get("NIFTYBEES")).toEqual({ quantity: 1, costPaise: 100 });
  });
});
