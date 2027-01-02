import { describe, expect, it } from "vitest";
import type { Written } from "@/lib/supabase/written";
import { deleteAction, deleteDividend, deleteTrade, saveAction, saveDividend, saveTrade, searchSymbols, type InvestChangeDeps } from "./change";
import type { CorporateAction, SymbolInfo, Trade } from "./model";
import type { InvestWrites } from "./store";

const NOW = new Date("2027-01-06T06:30:00Z"); // Wed 6 Jan, 12:00 in India
const AT = NOW.toISOString();
const TRADE = "11111111-1111-4111-8111-111111111111";
const SELL = "22222222-2222-4222-8222-222222222222";
const LOAN = "33333333-3333-4333-8333-333333333333";
const ACTION = "44444444-4444-4444-8444-444444444444";
const RELIANCE: SymbolInfo = { symbol: "RELIANCE", isin: "INE002A01018", name: "Reliance Industries Limited", kind: "equity", series: "EQ", listed: true };

const held: Trade = { id: TRADE, day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 10, pricePaise: 124000, chargesPaise: 0, note: null, loanId: null, createdAt: 1 };
const sold: Trade = { ...held, id: SELL, day: "2027-01-05", side: "sell", quantity: 8, createdAt: 2 };

type Reads = Pick<InvestWrites, "searchSymbols" | "symbol" | "history" | "loanMove">;

function fakeWrites(reads: Partial<Reads> = {}, results: Partial<Record<keyof InvestWrites, Written>> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: keyof InvestWrites) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return results[name] ?? { ok: true, id: "ok" };
    };
  const writes: InvestWrites = {
    searchSymbols: async () => ({ ok: true, rows: [RELIANCE] }),
    symbol: async (symbol) => ({ ok: true, info: symbol === "RELIANCE" ? RELIANCE : null }),
    history: async () => ({ ok: true, trades: [held, sold], actions: [] }),
    loanMove: async () => ({ ok: true, move: { kind: "borrowed", purpose: "investing" } }),
    upsertTrade: record("upsertTrade"),
    deleteTrade: record("deleteTrade"),
    upsertAction: record("upsertAction"),
    deleteAction: record("deleteAction"),
    upsertDividend: record("upsertDividend"),
    deleteDividend: record("deleteDividend"),
    ...reads,
  };
  return { calls, writes };
}

const deps = (writes: InvestWrites, isOwner = true): InvestChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });
const trade = (changes: Record<string, unknown> = {}) => ({
  id: "55555555-5555-4555-8555-555555555555",
  day: "2027-01-06",
  symbol: "reliance",
  side: "buy",
  quantity: 2,
  pricePaise: 125050,
  chargesPaise: 1593,
  note: " first ",
  loanId: null,
  ...changes,
});
const action = (changes: Record<string, unknown> = {}) => ({ id: ACTION, symbol: "RELIANCE", day: "2027-01-06", kind: "split", perHeld: 1, newShares: 5, note: null, ...changes });

describe("every investment change", () => {
  it("refuses anyone but the owner, writing nothing", async () => {
    const { calls, writes } = fakeWrites();
    for (const change of [saveTrade, deleteTrade, saveAction, deleteAction, saveDividend, deleteDividend, searchSymbols]) {
      expect(await change({}, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your investments." });
    }
    expect(calls).toEqual([]);
  });
});

describe("searchSymbols", () => {
  it("asks for at most 8 by what was typed, and nothing for nothing", async () => {
    const asked: unknown[][] = [];
    const { writes } = fakeWrites({
      searchSymbols: async (query, limit) => {
        asked.push([query, limit]);
        return { ok: true, rows: [RELIANCE] };
      },
    });
    expect(await searchSymbols({ query: " reli " }, deps(writes))).toEqual({ ok: true, rows: [RELIANCE] });
    expect(await searchSymbols({ query: "  " }, deps(writes))).toEqual({ ok: true, rows: [] });
    expect(asked).toEqual([["reli", 8]]);
    expect(await searchSymbols({ query: "x".repeat(41) }, deps(writes))).toEqual({ ok: false, error: "Search with fewer characters." });
  });
});

describe("saveTrade", () => {
  it("saves a buy of a real symbol, upper-casing it and trimming the note", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveTrade(trade(), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([
      ["upsertTrade", { id: "55555555-5555-4555-8555-555555555555", day: "2027-01-06", symbol: "RELIANCE", side: "buy", quantity: 2, price_paise: 125050, charges_paise: 1593, note: "first", loan_id: null, updated_at: AT }],
    ]);
  });

  it.each([
    ["a day that hasn't come", { day: "2027-01-07" }, "That day hasn't come yet: log it on the day."],
    ["a symbol NSE doesn't list", { symbol: "NOTREAL" }, "NOTREAL isn't on NSE's list of stocks and ETFs."],
    ["a symbol that can't be one", { symbol: "TATA STEEL" }, "That isn't an NSE symbol, like RELIANCE or NIFTYBEES."],
    ["half a share", { quantity: 1.5 }, "How many shares is whole shares."],
    ["no shares", { quantity: 0 }, "How many shares can't be 0."],
    ["a price of ₹0", { pricePaise: 0 }, "A price can't be ₹0."],
    ["a price over ₹10 lakh", { pricePaise: 100_000_001 }, "A share's price is at most ₹10,00,000."],
    ["negative charges", { chargesPaise: -1 }, "Charges can't be below ₹0."],
    ["a sell paid for by the loan", { side: "sell", quantity: 1, loanId: LOAN }, "Only a buy is paid for by the family loan."],
  ])("refuses %s", async (_, changes, error) => {
    const { calls, writes } = fakeWrites();
    expect(await saveTrade(trade(changes), deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it("refuses a sell of more than was held that day, naming the day and the shares", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveTrade(trade({ side: "sell", quantity: 3 }), deps(writes))).toEqual({
      ok: false,
      error: "That's more than you held: on Wed 6 Jan you'd have held 2 shares of RELIANCE, and the sell that day is of 3 shares.",
    });
    expect(calls).toEqual([]);
  });

  it("checks an edit in place of the trade it changes: lowering a buy under a later sell is refused", async () => {
    const { writes } = fakeWrites();
    const lowered = trade({ id: TRADE, day: "2027-01-04", quantity: 5 });
    expect(await saveTrade(lowered, deps(writes))).toMatchObject({ ok: false, error: expect.stringContaining("on Tue 5 Jan you'd have held 5 shares of RELIANCE, and the sell that day is of 8 shares") });
    expect(await saveTrade(trade({ id: TRADE, day: "2027-01-04", quantity: 8 }), deps(writes))).toEqual({ ok: true, id: "ok" });
  });

  it("takes a buy paid for by an investing borrowing, and refuses any other loan movement", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveTrade(trade({ loanId: LOAN }), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls[0]?.[1]).toMatchObject({ loan_id: LOAN });
    for (const move of [null, { kind: "borrowed", purpose: "other" }, { kind: "repaid", purpose: null }]) {
      const other = fakeWrites({ loanMove: async () => ({ ok: true, move }) });
      expect(await saveTrade(trade({ loanId: LOAN }), deps(other.writes))).toEqual({ ok: false, error: "That isn't a family-loan borrowing for investing." });
    }
  });

  it("passes a failed read on", async () => {
    const { writes } = fakeWrites({ history: async () => ({ ok: false, error: "permission denied for table mn_trades" }) });
    expect(await saveTrade(trade(), deps(writes))).toEqual({ ok: false, error: "permission denied for table mn_trades" });
  });
});

describe("putting a deleted trade back", () => {
  it("keeps its first-written time, so it keeps its place among the day's trades", async () => {
    const { calls, writes } = fakeWrites();
    const first = Date.parse("2027-01-06T04:00:00Z");
    expect(await saveTrade(trade({ createdAt: first }), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls[0]?.[1]).toMatchObject({ created_at: "2027-01-06T04:00:00.000Z" });
    const edited = fakeWrites();
    await saveTrade(trade(), deps(edited.writes));
    expect(edited.calls[0]?.[1]).not.toHaveProperty("created_at");
  });
});

describe("deleteTrade", () => {
  it("deletes a trade no later sell needs", async () => {
    const { calls, writes } = fakeWrites();
    expect(await deleteTrade({ id: SELL }, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([["deleteTrade", SELL]]);
  });

  it("won't delete a buy a later sell needs", async () => {
    const { calls, writes } = fakeWrites();
    expect(await deleteTrade({ id: TRADE }, deps(writes))).toEqual({
      ok: false,
      error: "Without it, a later sell is more than you held: on Tue 5 Jan you'd have held 0 shares of RELIANCE, and the sell that day is of 8 shares.",
    });
    expect(calls).toEqual([]);
  });
});

describe("splits and bonus issues", () => {
  it("saves a split of a real symbol", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveAction(action(), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([["upsertAction", { id: ACTION, symbol: "RELIANCE", day: "2027-01-06", kind: "split", per_held: 1, new_shares: 5, note: null, updated_at: AT }]]);
  });

  it.each([
    ["a split that changes nothing", { perHeld: 2, newShares: 2 }, "A split changes the number of shares: 1 → 5, or 10 → 1."],
    ["a ratio over 1000", { newShares: 1001 }, "That's over 1,000."],
    ["a kind that isn't either", { kind: "merger" }, "That's a split or a bonus issue."],
    ["a day that hasn't come", { day: "2027-01-07" }, "That day hasn't come yet: log it on the day."],
  ])("refuses %s", async (_, changes, error) => {
    const { writes } = fakeWrites();
    expect(await saveAction(action(changes), deps(writes))).toEqual({ ok: false, error });
  });

  it("refuses a consolidation that leaves a later sell more than was held", async () => {
    const { writes } = fakeWrites();
    expect(await saveAction(action({ day: "2027-01-05", perHeld: 10, newShares: 1 }), deps(writes))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^With it, a later sell is more than you held: on Tue 5 Jan you'd have held 1 share of RELIANCE/),
    });
  });

  it("says when the symbol has that kind of action on that day already", async () => {
    const { writes } = fakeWrites({}, { upsertAction: { ok: false, error: "duplicate", constraint: "mn_corporate_actions_once" } });
    expect(await saveAction(action(), deps(writes))).toEqual({ ok: false, error: "RELIANCE has a split on that day already." });
  });

  it("won't delete a split a later sell needs", async () => {
    const split: CorporateAction = { id: ACTION, symbol: "RELIANCE", day: "2027-01-05", kind: "split", perHeld: 1, newShares: 2, note: null };
    const { writes } = fakeWrites({ history: async () => ({ ok: true, trades: [held, { ...sold, quantity: 15 }], actions: [split] }) });
    expect(await deleteAction({ id: ACTION }, deps(writes))).toMatchObject({ ok: false, error: expect.stringMatching(/^Without it, a later sell is more than you held/) });
    const free = fakeWrites();
    expect(await deleteAction({ id: ACTION }, deps(free.writes))).toEqual({ ok: true, id: "ok" });
  });
});

describe("dividends", () => {
  it("saves one for a real symbol, and deletes one", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveDividend({ id: ACTION, symbol: "RELIANCE", day: "2027-01-06", amountPaise: 5500, note: null }, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(await deleteDividend({ id: ACTION }, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([
      ["upsertDividend", { id: ACTION, symbol: "RELIANCE", day: "2027-01-06", amount_paise: 5500, note: null, updated_at: AT }],
      ["deleteDividend", ACTION],
    ]);
  });

  it("refuses ₹0 and a symbol NSE doesn't list", async () => {
    const { writes } = fakeWrites();
    expect(await saveDividend({ id: ACTION, symbol: "RELIANCE", day: "2027-01-06", amountPaise: 0, note: null }, deps(writes))).toEqual({ ok: false, error: "A dividend can't be ₹0." });
    expect(await saveDividend({ id: ACTION, symbol: "NOTREAL", day: "2027-01-06", amountPaise: 5, note: null }, deps(writes))).toEqual({ ok: false, error: "NOTREAL isn't on NSE's list of stocks and ETFs." });
  });
});
