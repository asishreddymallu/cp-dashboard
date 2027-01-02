import { describe, expect, it } from "vitest";
import type { Spend } from "./model";
import {
  categoryLines,
  categoryUse,
  creditEdit,
  dayGroups,
  monthCredits,
  monthParam,
  monthsSoFar,
  monthTitle,
  noteEdit,
  shiftMonth,
  spendEdit,
  yearParam,
} from "./views";

const spend = (id: string, day: string, amountPaise: number, categoryId: string | null = null): Spend => ({
  id,
  day,
  amountPaise,
  remarks: id,
  kind: "need",
  categoryId,
  categoryBy: categoryId === null ? null : "you",
});

describe("which month or year the address asks for", () => {
  it("names a month", () => {
    expect(monthTitle("2027-01")).toBe("January 2027");
    expect(monthTitle("2027-12")).toBe("December 2027");
  });

  it.each([
    ["2027-01", "2027-01"],
    ["2027-03", "2027-03"],
    ["2027-04", null],
    ["2026-12", null],
    ["2027-13", null],
    ["2027-1", null],
    ["january", null],
    [undefined, null],
  ])("reads %s as %s in March 2027", (text, month) => {
    expect(monthParam(text, "2027-03")).toBe(month);
  });

  it.each([
    ["2027", 2028, 2027],
    ["2028", 2028, 2028],
    [["2027", "2028"], 2028, 2027],
    ["2026", 2028, 2028],
    ["2029", 2028, 2028],
    ["twenty", 2028, 2028],
    [undefined, 2028, 2028],
  ])("reads ?year=%j as %i when it's %i", (text, current, year) => {
    expect(yearParam(text, current)).toBe(year);
  });

  it("lists every month so far, newest first", () => {
    expect(monthsSoFar("2027-03")).toEqual(["2027-03", "2027-02", "2027-01"]);
    expect(monthsSoFar("2028-01")).toHaveLength(13);
  });

  it("steps months across years", () => {
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2027-12", 1)).toBe("2028-01");
    expect(shiftMonth("2027-05", 0)).toBe("2027-05");
  });
});

describe("a month's expenses", () => {
  const spends = [spend("a", "2027-01-05", 5000), spend("b", "2027-01-07", 200), spend("c", "2027-01-05", 100), spend("d", "2027-02-01", 1)];

  it("group by day, newest day first, each in the order logged, with the day's total", () => {
    expect(dayGroups(spends, "2027-01")).toEqual([
      { day: "2027-01-07", spends: [spends[1]], totalPaise: 200 },
      { day: "2027-01-05", spends: [spends[0], spends[2]], totalPaise: 5100 },
    ]);
  });

  it("list the month's credits and later repayments of its expenses, newest first", () => {
    const credits = [
      { id: "late", day: "2027-02-03", amountPaise: 100, reason: "Rahul", repaysId: "a" },
      { id: "in", day: "2027-01-10", amountPaise: 100, reason: "movie", repaysId: null },
      { id: "other", day: "2027-02-04", amountPaise: 100, reason: "x", repaysId: null },
    ];
    expect(monthCredits(credits, spends, "2027-01").map((credit) => credit.id)).toEqual(["late", "in"]);
  });
});

describe("categories", () => {
  it("list spending by category, biggest first, with shares and the untagged named", () => {
    const lines = categoryLines(
      new Map([
        ["food", 7500],
        ["", 2500],
        ["gone", 0],
      ]),
      [{ id: "food", name: "Food" }],
    );
    expect(lines).toEqual([
      { id: "food", name: "Food", amountPaise: 7500, percent: 75 },
      { id: "", name: "Untagged", amountPaise: 2500, percent: 25 },
    ]);
    expect(categoryLines(new Map(), [])).toEqual([]);
  });

  it("count each category's expenses", () => {
    expect(Object.fromEntries(categoryUse([spend("a", "2027-01-01", 1, "food"), spend("b", "2027-01-01", 1, "food"), spend("c", "2027-01-01", 1)]))).toEqual({ food: 2 });
  });
});

describe("reading the edit forms back", () => {
  it("reads an expense's fields, the category as yours", () => {
    expect(spendEdit("s", { amount: "12.5", text: "chai", day: "2027-01-05", kind: "want", category: " Drink " }, { category: null, categoryBy: null })).toEqual({
      ok: true,
      input: { id: "s", day: "2027-01-05", amountPaise: 1250, remarks: "chai", kind: "want", category: "Drink", categoryBy: "you" },
    });
    expect(spendEdit("s", { amount: "12.5", text: "chai", day: "2027-01-05", kind: "want", category: "" }, { category: null, categoryBy: null })).toMatchObject({ input: { category: null } });
  });

  it("keeps a kept guess a guess when only the amount changes, and makes a changed category yours", () => {
    const fields = { amount: "60", text: "canteen", day: "2027-01-05", kind: "need" as const };
    const saved = { category: "Canteen", categoryBy: "guess" as const };
    expect(spendEdit("s", { ...fields, category: "canteen" }, saved)).toMatchObject({ input: { category: "canteen", categoryBy: "guess" } });
    expect(spendEdit("s", { ...fields, category: "Snacks" }, saved)).toMatchObject({ input: { categoryBy: "you" } });
    expect(spendEdit("s", { ...fields, category: "Canteen" }, { category: "Canteen", categoryBy: "you" })).toMatchObject({ input: { categoryBy: "you" } });
  });

  it("refuses an amount it can't read", () => {
    expect(spendEdit("s", { amount: "fifty", text: "chai", day: "2027-01-05", kind: "want", category: "" }, { category: null, categoryBy: null })).toEqual({ ok: false, error: "Type an amount, like 50 or 12.50." });
    expect(creditEdit("c", { amount: "", text: "x", day: "2027-01-05", repaysId: "" })).toMatchObject({ ok: false });
  });

  it("reads a credit, a blank repays as none", () => {
    expect(creditEdit("c", { amount: "500", text: "movie", day: "2027-01-05", repaysId: "" })).toEqual({
      ok: true,
      input: { id: "c", day: "2027-01-05", amountPaise: 50000, reason: "movie", repaysId: null },
    });
  });

  it("reads an allowance or a loan movement, a blank note as none", () => {
    expect(noteEdit("a", { amount: "8,000", text: " ", day: "2027-01-01" })).toEqual({ ok: true, input: { id: "a", day: "2027-01-01", amountPaise: 800000, note: null } });
    expect(noteEdit("l", { amount: "100", text: "fund", day: "2027-01-01" }, { kind: "borrowed", purpose: "investing" })).toEqual({
      ok: true,
      input: { id: "l", day: "2027-01-01", amountPaise: 10000, note: "fund", kind: "borrowed", purpose: "investing" },
    });
  });
});
