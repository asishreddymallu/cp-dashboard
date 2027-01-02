import { describe, expect, it } from "vitest";
import { actionFormOf, actionRequest, actionWords, dividendFormOf, dividendRequest, loanLabel, symbolLabel, tradeEntryData, tradeFormOf, tradeInput, tradeRequest, type TradeForm } from "./entry";

const form = (changes: Partial<TradeForm> = {}): TradeForm => ({
  id: "t1",
  side: "buy",
  symbol: " niftybees ",
  quantity: "10",
  price: "289.26",
  charges: "15.93",
  note: "",
  day: "2027-01-04",
  loanId: "",
  ...changes,
});

describe("tradeRequest", () => {
  it("reads a buy into paise and whole shares, upper-casing the symbol", () => {
    expect(tradeRequest(form())).toEqual({
      ok: true,
      input: { id: "t1", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy", quantity: 10, pricePaise: 28926, chargesPaise: 1593, note: "", loanId: null },
      logged: "Bought 10 NIFTYBEES at ₹289.26.",
    });
  });

  it("takes empty charges as ₹0, grouped quantities and prices, and a loan on a buy only", () => {
    const bought = tradeRequest(form({ quantity: "1,000", price: "₹1,230.7", charges: " ", loanId: "l1" }));
    expect(bought).toMatchObject({ ok: true, input: { quantity: 1000, pricePaise: 123070, chargesPaise: 0, loanId: "l1" }, logged: "Bought 1,000 NIFTYBEES at ₹1,230.70." });
    const sold = tradeRequest(form({ side: "sell", loanId: "l1" }));
    expect(sold).toMatchObject({ ok: true, input: { side: "sell", loanId: null }, logged: "Sold 10 NIFTYBEES at ₹289.26." });
  });

  it.each([
    ["no symbol", { symbol: " " }, "symbol", "Type the NSE symbol, like RELIANCE or NIFTYBEES."],
    ["half a share", { quantity: "1.5" }, "quantity", "Type how many shares, a whole number."],
    ["no shares", { quantity: "0" }, "quantity", "Type how many shares, a whole number."],
    ["too many shares", { quantity: "10000001" }, "quantity", "That's over 1,00,00,000 shares."],
    ["no price", { price: "" }, "price", "Type the price of one share, like 1230.70."],
    ["a price of ₹0", { price: "0" }, "price", "Type the price of one share, like 1230.70."],
    ["charges that aren't an amount", { charges: "about 15" }, "charges", "Type the charges in rupees, like 15.93, or leave them empty."],
  ])("refuses %s, sending focus to its field", (_, changes, focus, error) => {
    expect(tradeRequest(form(changes))).toEqual({ ok: false, error, focus });
  });
});

describe("labels", () => {
  it("names a symbol with its company, marking an ETF whose name doesn't say so", () => {
    expect(symbolLabel({ symbol: "RELIANCE", name: "Reliance Industries Limited", kind: "equity" })).toBe("RELIANCE · Reliance Industries Limited");
    expect(symbolLabel({ symbol: "NIFTYBEES", name: "Nifty 50 ETF", kind: "etf" })).toBe("NIFTYBEES · Nifty 50 ETF");
    expect(symbolLabel({ symbol: "MON100", name: "Motilal Oswal Nasdaq 100", kind: "etf" })).toBe("MON100 · Motilal Oswal Nasdaq 100 (ETF)");
  });

  it("names a borrowing by its amount, day and note", () => {
    expect(loanLabel({ id: "l1", day: "2027-01-02", amountPaise: 2000000, note: "index fund" })).toBe("₹20,000 on Sat 2 Jan · index fund");
    expect(loanLabel({ id: "l1", day: "2027-01-02", amountPaise: 2000000, note: null })).toBe("₹20,000 on Sat 2 Jan");
  });
});

describe("tradeEntryData", () => {
  it("lists what's held by symbol, and the investing borrowings newest first", () => {
    const data = tradeEntryData(
      [
        { symbol: "TCS", name: "Tata Consultancy Services", quantity: 2 },
        { symbol: "NIFTYBEES", name: "Nifty 50 ETF", quantity: 5 },
      ],
      [
        { id: "a", day: "2027-01-02", kind: "borrowed", amountPaise: 2000000, purpose: "investing", note: "index fund" },
        { id: "b", day: "2027-01-03", kind: "borrowed", amountPaise: 100000, purpose: "other", note: null },
        { id: "c", day: "2027-01-05", kind: "borrowed", amountPaise: 500000, purpose: "investing", note: null },
        { id: "d", day: "2027-01-06", kind: "repaid", amountPaise: 100000, purpose: null, note: null },
      ],
    );
    expect(data).toEqual({
      held: [
        { symbol: "NIFTYBEES", name: "Nifty 50 ETF", quantity: 5 },
        { symbol: "TCS", name: "Tata Consultancy Services", quantity: 2 },
      ],
      loans: [
        { id: "c", day: "2027-01-05", amountPaise: 500000, note: null },
        { id: "a", day: "2027-01-02", amountPaise: 2000000, note: "index fund" },
      ],
    });
  });
});

describe("the edit forms", () => {
  const saved = { id: "t1", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy" as const, quantity: 10, pricePaise: 28926, chargesPaise: 0, note: null, loanId: "l1", createdAt: 1 };

  it("shows a saved trade to edit, and puts it back as it was for Undo", () => {
    expect(tradeFormOf(saved)).toEqual({ id: "t1", side: "buy", symbol: "NIFTYBEES", quantity: "10", price: "289.26", charges: "", note: "", day: "2027-01-04", loanId: "l1" });
    expect(tradeFormOf({ ...saved, chargesPaise: 1593, note: "first" })).toMatchObject({ charges: "15.93", note: "first" });
    // The form sends an empty note as "", which the server reads as none, as tradeInput's null.
    const { createdAt, ...restored } = tradeInput(saved);
    expect(createdAt).toBe(1);
    expect(tradeRequest(tradeFormOf(saved))).toMatchObject({ ok: true, input: { ...restored, note: "" } });
  });

  it("reads a dividend, or says what's wrong", () => {
    expect(dividendRequest({ id: "d1", symbol: " reliance", amount: "55", day: "2027-02-10", note: "" })).toEqual({ ok: true, input: { id: "d1", symbol: "RELIANCE", day: "2027-02-10", amountPaise: 5500, note: "" } });
    expect(dividendRequest({ id: "d1", symbol: "", amount: "55", day: "2027-02-10", note: "" })).toEqual({ ok: false, error: "Type the symbol that paid it." });
    expect(dividendRequest({ id: "d1", symbol: "TCS", amount: "0", day: "2027-02-10", note: "" })).toEqual({ ok: false, error: "Type the amount, like 120." });
    expect(dividendFormOf({ id: "d1", symbol: "TCS", day: "2027-02-10", amountPaise: 5550, note: null })).toEqual({ id: "d1", symbol: "TCS", amount: "55.50", day: "2027-02-10", note: "" });
  });

  it("reads a split or bonus, or says what's wrong, and says it in words", () => {
    const form = { id: "a1", symbol: "reliance", kind: "split" as const, perHeld: "1", newShares: "5", day: "2027-03-01", note: "" };
    expect(actionRequest(form)).toEqual({ ok: true, input: { id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5, note: "" } });
    expect(actionRequest({ ...form, newShares: "0" })).toEqual({ ok: false, error: "Type the split as whole shares, like 1 becomes 5." });
    expect(actionRequest({ ...form, kind: "bonus", perHeld: "1.5" })).toEqual({ ok: false, error: "Type the bonus as whole shares, like 1 for every 2." });
    expect(actionRequest({ ...form, symbol: " " })).toEqual({ ok: false, error: "Type the symbol." });
    const bonus = { id: "a1", symbol: "TCS", day: "2027-03-01", kind: "bonus" as const, perHeld: 2, newShares: 1, note: null };
    expect(actionFormOf(bonus)).toEqual({ id: "a1", symbol: "TCS", kind: "bonus", perHeld: "2", newShares: "1", day: "2027-03-01", note: "" });
    expect(actionWords(bonus)).toBe("Bonus: 1 for every 2");
    expect(actionWords({ kind: "split", perHeld: 1, newShares: 5 })).toBe("Split: 1 became 5");
  });
});
