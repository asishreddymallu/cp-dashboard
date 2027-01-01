import { describe, expect, it } from "vitest";
import { entryRequest, type EntryForm } from "./entry-request";

const IDS = ["id-1", "id-2", "id-3"];
const form = (changes: Partial<EntryForm> = {}): EntryForm => ({
  line: "",
  day: "2027-01-05",
  kind: null,
  overrides: {},
  repaysId: "",
  purpose: null,
  ids: IDS,
  ...changes,
});
const tag = (remarks: string) => (remarks === "canteen" ? "c1" : null);
const categories = [{ id: "c1", name: "Canteen" }];

describe("the Spend tab", () => {
  it("logs each expense with its id, the day, the guess and the kind", () => {
    expect(entryRequest("spend", form({ line: "50 ice cream hall 2 canteen", kind: "want" }), tag, categories)).toEqual({
      ok: true,
      action: "logSpends",
      input: {
        spends: [
          { id: "id-1", day: "2027-01-05", amountPaise: 5000, remarks: "ice cream hall", kind: "want", category: null, categoryBy: "guess" },
          { id: "id-2", day: "2027-01-05", amountPaise: 200, remarks: "canteen", kind: "want", category: "Canteen", categoryBy: "guess" },
        ],
      },
      logged: "Logged ₹52: 2 expenses.",
    });
  });

  it("names a single expense in the confirmation", () => {
    const request = entryRequest("spend", form({ line: "50 canteen", kind: "need" }), tag, categories);
    expect(request.ok && request.logged).toBe("Logged ₹50: “canteen”.");
  });

  it("asks for the kind, and for a line it can read", () => {
    expect(entryRequest("spend", form({ line: "50 canteen" }), tag, categories)).toEqual({ ok: false, error: "Pick Need, Want or Father.", focus: "kind" });
    expect(entryRequest("spend", form({ line: "canteen", kind: "need" }), tag, categories)).toMatchObject({ ok: false, focus: "line" });
  });
});

describe("the other tabs", () => {
  it("logs a credit, linked to the expense it repays", () => {
    expect(entryRequest("credit", form({ line: "500 for zing", repaysId: "zing" }), tag, categories)).toEqual({
      ok: true,
      action: "saveCredit",
      input: { id: "id-1", day: "2027-01-05", amountPaise: 50000, reason: "zing", repaysId: "zing" },
      logged: "Logged ₹500 repaid.",
    });
    const plain = entryRequest("credit", form({ line: "500 for movie ticket" }), tag, categories);
    expect(plain).toMatchObject({ ok: true, input: { repaysId: null }, logged: "Logged ₹500 in: “movie ticket”." });
  });

  it("logs the allowance with its note, or none", () => {
    expect(entryRequest("allowance", form({ line: "8,000" }), tag, categories)).toMatchObject({
      ok: true,
      action: "saveAllowance",
      input: { amountPaise: 800000, note: null },
      logged: "Logged ₹8,000 allowance.",
    });
  });

  it("logs a borrowing with its purpose, and asks for one", () => {
    expect(entryRequest("borrowed", form({ line: "20000 index fund" }), tag, categories)).toEqual({
      ok: false,
      error: "Say what it's for: investing or other.",
      focus: "purpose",
    });
    expect(entryRequest("borrowed", form({ line: "20000 index fund", purpose: "investing" }), tag, categories)).toMatchObject({
      ok: true,
      action: "saveLoanMove",
      input: { kind: "borrowed", purpose: "investing", note: "index fund", amountPaise: 2000000 },
    });
  });

  it("logs a repayment to your parents with no purpose", () => {
    expect(entryRequest("repaid", form({ line: "5000", purpose: "investing" }), tag, categories)).toMatchObject({
      ok: true,
      input: { kind: "repaid", purpose: null, note: null },
      logged: "Logged ₹5,000 repaid to your parents.",
    });
  });

  it("asks a credit for its reason", () => {
    expect(entryRequest("credit", form({ line: "500" }), tag, categories)).toMatchObject({ ok: false, focus: "line" });
  });
});
