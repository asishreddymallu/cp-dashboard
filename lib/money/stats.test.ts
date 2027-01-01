import { describe, expect, it } from "vitest";
import { EMPTY_LEDGER, type Kind, type Ledger, type Spend } from "./model";
import { moneyYears, monthStats, monthsOf, netOf, outstanding, repaidByExpense, yearStats } from "./stats";

const spend = (id: string, day: string, rupees: number, kind: Kind, categoryId: string | null = null): Spend => ({
  id,
  day,
  amountPaise: rupees * 100,
  remarks: id,
  kind,
  categoryId,
  categoryBy: categoryId === null ? null : "you",
});

const LEDGER: Ledger = {
  ...EMPTY_LEDGER,
  spends: [
    spend("zing", "2027-01-05", 1000, "want", "food"),
    spend("canteen", "2027-01-05", 50, "need", "food"),
    spend("books", "2027-01-20", 300, "need", null),
    spend("mess", "2027-01-10", 3500, "father", "mess"),
    spend("feb-chai", "2027-02-01", 20, "need", "food"),
  ],
  credits: [
    // Rahul repays ₹500 of the Zing dinner in February: it counts in January.
    { id: "c1", day: "2027-02-02", amountPaise: 50000, reason: "Rahul for zing", repaysId: "zing" },
    { id: "c2", day: "2027-01-12", amountPaise: 50000, reason: "movie ticket", repaysId: null },
  ],
  allowances: [{ id: "a1", day: "2027-01-01", amountPaise: 800000, note: null }],
  loan: [
    { id: "l1", day: "2027-01-02", kind: "borrowed", amountPaise: 2000000, purpose: "investing", note: null },
    { id: "l2", day: "2027-01-20", kind: "repaid", amountPaise: 500000, purpose: null, note: null },
    { id: "l3", day: "2027-02-03", kind: "repaid", amountPaise: 100000, purpose: null, note: null },
  ],
};

describe("a month's numbers", () => {
  const january = monthStats(LEDGER, "2027-01");

  it("nets a friend's repayment against the expense, in the expense's month", () => {
    expect(january.want).toBe(50000);
    expect(january.repaid).toBe(50000);
  });

  it("counts Need and Want as my spending, and never Father's", () => {
    expect(january.need).toBe(35000);
    expect(january.spent).toBe(85000);
    expect(january.father).toBe(350000);
  });

  it("counts credits that repay nothing, and the allowance", () => {
    expect(january.credits).toBe(50000);
    expect(january.allowance).toBe(800000);
  });

  it("leaves allowance + credits − my spending, with Father's outside it", () => {
    expect(january.left).toBe(800000 + 50000 - 85000);
  });

  it("carries nothing forward: February has no allowance, so it's over", () => {
    expect(monthStats(LEDGER, "2027-02")).toMatchObject({ spent: 2000, credits: 0, allowance: 0, left: -2000, repaid: 0 });
  });

  it("sums the family loan's borrowed and repaid in the month", () => {
    expect(january).toMatchObject({ borrowed: 2000000, repaidToFamily: 500000 });
  });

  it("splits my spending by category, the untagged under an empty id", () => {
    expect(Object.fromEntries(january.byCategory)).toEqual({ food: 55000, "": 30000 });
  });

  it("is all zeros for a month with nothing", () => {
    expect(monthStats(LEDGER, "2027-07")).toMatchObject({ spent: 0, father: 0, credits: 0, allowance: 0, left: 0 });
  });
});

describe("repayments", () => {
  it("never take an expense below zero", () => {
    const repaid = repaidByExpense([{ id: "c", day: "2027-01-06", amountPaise: 999999, reason: "x", repaysId: "canteen" }]);
    expect(netOf(spend("canteen", "2027-01-05", 50, "need"), repaid)).toBe(0);
  });
});

describe("a year's numbers", () => {
  it("has twelve months and their totals", () => {
    const year = yearStats(LEDGER, 2027);
    expect(year.months.map((m) => m.month)).toEqual(monthsOf(2027));
    expect(year.total).toMatchObject({ spent: 87000, father: 350000, allowance: 800000, left: 765000 - 2000, borrowed: 2000000, repaidToFamily: 600000 });
    expect(year.total.byCategory.get("food")).toBe(57000);
  });
});

describe("the family loan", () => {
  it("owes all borrowed less all repaid", () => {
    expect(outstanding(LEDGER.loan)).toBe(1400000);
  });

  it("owes what it did on a day", () => {
    expect(outstanding(LEDGER.loan, "2027-01-31")).toBe(1500000);
    expect(outstanding(LEDGER.loan, "2027-01-01")).toBe(0);
  });
});

describe("the years Money covers", () => {
  it("runs from the first year to this one, or to the latest row", () => {
    expect(moneyYears(EMPTY_LEDGER, 2027, 2027)).toEqual([2027]);
    expect(moneyYears(LEDGER, 2027, 2028)).toEqual([2027, 2028]);
  });
});
