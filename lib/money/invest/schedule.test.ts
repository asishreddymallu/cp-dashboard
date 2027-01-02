import { describe, expect, it } from "vitest";
import { DAY_MS, istDayAt } from "@/lib/date";
import type { MarketDay } from "./model";
import { due, istMinutes, missingDays, shutToday, type DueInput } from "./schedule";

// Tue 5 Jan 2027 is a trading day; Sat 9 Jan isn't.
const at = (hour: number, minute: number, day = "2027-01-05") => istDayAt(day, hour, minute);
const input = (now: number, more: Partial<DueInput> = {}): DueInput => ({
  now,
  symbolsAt: now - DAY_MS,
  held: ["RELIANCE"],
  today: null,
  closedToday: new Set(),
  ...more,
});

describe("istMinutes", () => {
  it("counts minutes past midnight in India", () => {
    expect(istMinutes(at(0, 0))).toBe(0);
    expect(istMinutes(at(9, 15))).toBe(555);
    expect(istMinutes(at(23, 59))).toBe(1439);
  });
});

describe("due", () => {
  it("reads the symbol lists on the very first run, at any hour, even with nothing held", () => {
    for (const now of [at(2, 7), at(12, 22), at(20, 52, "2027-01-09")]) {
      expect(due(input(now, { symbolsAt: null, held: [] })).symbols).toBe(true);
    }
  });

  it("reads them again once they're a week old, and not before", () => {
    expect(due(input(at(3, 7), { symbolsAt: at(3, 7) - 7 * DAY_MS })).symbols).toBe(true);
    expect(due(input(at(3, 7), { symbolsAt: at(3, 7) - 6 * DAY_MS })).symbols).toBe(false);
  });

  it.each([
    ["before the market opens", 9, 7, { quotes: false, provisional: false, official: false }],
    ["at the open", 9, 22, { quotes: true, provisional: false, official: false }],
    ["in the closing session", 15, 37, { quotes: true, provisional: false, official: false }],
    ["after the close, before NSE's file", 15, 52, { quotes: false, provisional: true, official: false }],
    ["once NSE's file may be out", 16, 37, { quotes: false, provisional: false, official: true }],
    ["late at night", 23, 52, { quotes: false, provisional: false, official: true }],
  ])("on a trading day, %s", (_, hour, minute, expected) => {
    expect(due(input(at(hour, minute)))).toEqual({ symbols: false, ...expected });
  });

  it("does nothing for prices at the weekend, or with nothing held", () => {
    expect(due(input(at(11, 7, "2027-01-09")))).toEqual({ symbols: false, quotes: false, provisional: false, official: false });
    expect(due(input(at(11, 7), { held: [] }))).toEqual({ symbols: false, quotes: false, provisional: false, official: false });
  });

  it("stops once today's file is recorded", () => {
    const today: MarketDay = { day: "2027-01-05", open: true, fetchedAt: at(16, 37) };
    expect(due(input(at(16, 52), { today })).official).toBe(false);
  });

  it("skips Yahoo's close once every holding has one for today", () => {
    expect(due(input(at(15, 52), { closedToday: new Set(["RELIANCE"]) })).provisional).toBe(false);
  });
});

describe("shutToday", () => {
  it("says the market was shut only late, and only when Yahoo had no close either", () => {
    expect(shutToday(at(23, 7), new Set())).toBe(true);
    expect(shutToday(at(22, 52), new Set())).toBe(false);
    expect(shutToday(at(23, 7), new Set(["RELIANCE"]))).toBe(false);
  });
});

describe("missingDays", () => {
  const now = at(10, 7, "2027-01-08"); // Fri 8 Jan
  const trade = (symbol: string, day: string, createdAt = at(9, 0, "2027-01-08")) => ({ symbol, day, createdAt });

  it("lists the weekdays from the first trade to yesterday, newest first", () => {
    expect(missingDays({ now, trades: [trade("RELIANCE", "2027-01-01")], nseCloses: new Map(), marketDays: new Map() })).toEqual([
      "2027-01-07",
      "2027-01-06",
      "2027-01-05",
      "2027-01-04",
      "2027-01-01",
    ]);
  });

  it("skips days with NSE's close, days known shut, and stops at the limit", () => {
    const marketDays = new Map([["2027-01-06", { day: "2027-01-06", open: false, fetchedAt: 0 }]]);
    const nseCloses = new Map([["RELIANCE", new Set(["2027-01-07"])]]);
    expect(missingDays({ now, trades: [trade("RELIANCE", "2027-01-01")], nseCloses, marketDays }, 2)).toEqual(["2027-01-05", "2027-01-04"]);
  });

  it("reads a day again when a trade for it was written after the day's file was read", () => {
    const read = at(18, 0, "2027-01-05");
    const marketDays = new Map([["2027-01-05", { day: "2027-01-05", open: true, fetchedAt: read }]]);
    const nseCloses = new Map([["RELIANCE", new Set(["2027-01-05", "2027-01-06", "2027-01-07"])]]);
    const trades = [trade("RELIANCE", "2027-01-05", read - 1), trade("TCS", "2027-01-05", read + 1)];
    expect(missingDays({ now, trades, nseCloses, marketDays })).toEqual(["2027-01-07", "2027-01-06", "2027-01-05"]);
    // Once read after the TCS trade, a day TCS didn't trade on (no close) isn't asked for again.
    const reread = new Map([
      ["2027-01-05", { day: "2027-01-05", open: true, fetchedAt: read + 2 }],
      ["2027-01-06", { day: "2027-01-06", open: true, fetchedAt: read + 2 }],
      ["2027-01-07", { day: "2027-01-07", open: true, fetchedAt: read + 2 }],
    ]);
    expect(missingDays({ now, trades, nseCloses, marketDays: reread })).toEqual([]);
  });

  it("asks for nothing with no trades", () => {
    expect(missingDays({ now, trades: [], nseCloses: new Map(), marketDays: new Map() })).toEqual([]);
  });
});
