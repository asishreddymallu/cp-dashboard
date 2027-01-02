import { describe, expect, it } from "vitest";
import type { Written } from "@/lib/supabase/written";
import {
  FUTURE_DAY,
  deleteAllowance,
  deleteCategory,
  deleteCredit,
  deleteLoanMove,
  deleteSpend,
  logSpends,
  mergeCategories,
  renameCategory,
  saveAllowance,
  saveCredit,
  saveLoanMove,
  saveSpend,
  type MoneyChangeDeps,
} from "./change";
import type { MoneyWrites, RepaidExpense } from "./store";

// 18:00 on Tuesday 5 Jan 2027 in India.
const NOW = new Date("2027-01-05T12:30:00Z");
const AT = NOW.toISOString();
const ZING = "11111111-1111-4111-8111-111111111111";
const CHAI = "22222222-2222-4222-8222-222222222222";
const CREDIT = "33333333-3333-4333-8333-333333333333";
const LOAN = "44444444-4444-4444-8444-444444444444";
const FOOD = "55555555-5555-4555-8555-555555555555";

const zing = (repayments: RepaidExpense["repayments"] = [], kind: RepaidExpense["kind"] = "want"): RepaidExpense => ({
  amountPaise: 100000,
  kind,
  remarks: "zing dinner",
  repayments,
});

type Reads = Pick<MoneyWrites, "categories" | "expense" | "loanMoves" | "fundedBuys">;

function fakeWrites(reads: Partial<Reads> = {}, results: Partial<Record<keyof MoneyWrites, Written>> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: keyof MoneyWrites) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return results[name] ?? { ok: true, id: name === "insertCategory" ? "new-category" : "ok" };
    };
  const writes: MoneyWrites = {
    insertCategory: record("insertCategory"),
    renameCategory: record("renameCategory"),
    deleteCategory: record("deleteCategory"),
    mergeCategories: record("mergeCategories"),
    insertSpends: record("insertSpends"),
    updateSpend: record("updateSpend"),
    deleteSpend: record("deleteSpend"),
    upsertCredit: record("upsertCredit"),
    deleteCredit: record("deleteCredit"),
    upsertAllowance: record("upsertAllowance"),
    deleteAllowance: record("deleteAllowance"),
    upsertLoanMove: record("upsertLoanMove"),
    deleteLoanMove: record("deleteLoanMove"),
    categories: async () => ({ ok: true, rows: [{ id: FOOD, name: "Food" }] }),
    expense: async () => ({ ok: true, expense: zing() }),
    loanMoves: async () => ({ ok: true, rows: [{ id: LOAN, kind: "borrowed", amount_paise: 2000000 }] }),
    fundedBuys: async () => ({ ok: true, count: 0 }),
    ...reads,
  };
  return { calls, writes };
}

const deps = (writes: MoneyWrites, isOwner = true): MoneyChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });

const spend = (changes: Record<string, unknown> = {}) => ({
  id: ZING,
  day: "2027-01-05",
  amountPaise: 100000,
  remarks: "zing dinner",
  kind: "want",
  category: "food",
  categoryBy: "guess",
  ...changes,
});

describe("every money change", () => {
  it("refuses a signed-out caller before anything", async () => {
    const { calls, writes } = fakeWrites();
    const changes = [logSpends, saveSpend, deleteSpend, saveCredit, deleteCredit, saveAllowance, deleteAllowance, saveLoanMove, deleteLoanMove, renameCategory, deleteCategory, mergeCategories];
    for (const change of changes) {
      expect(await change({}, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your money." });
    }
    expect(calls).toEqual([]);
  });

  it("refuses input it can't read, with the first reason", async () => {
    const { writes } = fakeWrites();
    expect(await deleteSpend({ id: "nope" }, deps(writes))).toEqual({ ok: false, error: "That isn't a row here." });
    expect(await saveAllowance({ id: CREDIT, day: "2027-01-05", amountPaise: 0, note: null }, deps(writes))).toEqual({ ok: false, error: "An amount can't be ₹0." });
    expect(await saveAllowance({ id: CREDIT, day: "2027-01-05", amountPaise: 12.5, note: null }, deps(writes))).toEqual({ ok: false, error: "Amounts are whole paise." });
  });
});

describe("logging expenses", () => {
  it("writes each with its category matched in any case, once however often it's sent", async () => {
    const { calls, writes } = fakeWrites();
    const result = await logSpends({ spends: [spend(), spend({ id: CHAI, amountPaise: 200, remarks: "chai", kind: "need", category: null })] }, deps(writes));
    expect(result).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([
      [
        "insertSpends",
        [
          { id: ZING, day: "2027-01-05", amount_paise: 100000, remarks: "zing dinner", kind: "want", category_id: FOOD, category_by: "guess", updated_at: AT },
          { id: CHAI, day: "2027-01-05", amount_paise: 200, remarks: "chai", kind: "need", category_id: null, category_by: null, updated_at: AT },
        ],
      ],
    ]);
  });

  it("adds a category you don't have, once for the whole line", async () => {
    const { calls, writes } = fakeWrites();
    await logSpends({ spends: [spend({ category: "Cab" }), spend({ id: CHAI, category: "cab" })] }, deps(writes));
    expect(calls[0]).toEqual(["insertCategory", "Cab"]);
    const inserted = calls[1]?.[1] as { category_id: string }[];
    expect(inserted.map((row) => row.category_id)).toEqual(["new-category", "new-category"]);
  });

  it("refuses a day that hasn't come yet, in India time", async () => {
    const { calls, writes } = fakeWrites();
    expect(await logSpends({ spends: [spend({ day: "2027-01-06" })] }, deps(writes))).toEqual({ ok: false, error: FUTURE_DAY });
    expect(calls).toEqual([]);
  });

  it("says why a new category can't be added", async () => {
    const { writes } = fakeWrites({}, { insertCategory: { ok: false, error: "duplicate", constraint: "mn_categories_name" } });
    expect(await logSpends({ spends: [spend({ category: "Cab" })] }, deps(writes))).toEqual({ ok: false, error: "You have a category called “Cab” already." });
  });

  it.each([
    ["no expenses", { spends: [] }, "Nothing to log."],
    ["a kind that isn't Need, Want or Father", { spends: [spend({ kind: "mother" })] }, "An expense is Need, Want or Father."],
    ["empty words", { spends: [spend({ remarks: "  " })] }, "Say what it was."],
  ])("refuses %s", async (_, input, error) => {
    const { writes } = fakeWrites();
    expect(await logSpends(input, deps(writes))).toEqual({ ok: false, error });
  });
});

describe("changing an expense", () => {
  it("updates it, your category now yours", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveSpend(spend({ categoryBy: "you" }), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([["updateSpend", expect.objectContaining({ id: ZING, category_id: FOOD, category_by: "you" })]]);
  });

  it("won't make a repaid expense Father's, or less than what was repaid", async () => {
    const { writes } = fakeWrites({ expense: async () => ({ ok: true, expense: zing([{ id: CREDIT, amountPaise: 50000 }]) }) });
    expect(await saveSpend(spend({ kind: "father" }), deps(writes))).toEqual({ ok: false, error: "Friends repaid part of this, so it can't be Father's." });
    expect(await saveSpend(spend({ amountPaise: 40000 }), deps(writes))).toEqual({ ok: false, error: "Friends repaid ₹500 of this: it can't be less than that." });
  });

  it("says when it's gone", async () => {
    const { writes } = fakeWrites({ expense: async () => ({ ok: true, expense: null }) });
    expect(await saveSpend(spend(), deps(writes))).toEqual({ ok: false, error: "It isn't there any more: reload the page." });
  });

  it("explains why a repaid expense can't be deleted", async () => {
    const { writes } = fakeWrites({}, { deleteSpend: { ok: false, error: "fk", constraint: "mn_credits_repays_id_fkey" } });
    expect(await deleteSpend({ id: ZING }, deps(writes))).toEqual({ ok: false, error: "Friends repaid part of this: delete or unlink that repayment first." });
  });
});

describe("credits and repayments", () => {
  const credit = (changes: Record<string, unknown> = {}) => ({ id: CREDIT, day: "2027-01-05", amountPaise: 50000, reason: "Rahul for zing", repaysId: ZING, ...changes });

  it("saves a repayment that fits in what's left of the expense", async () => {
    const { calls, writes } = fakeWrites({ expense: async () => ({ ok: true, expense: zing([{ id: "other", amountPaise: 50000 }]) }) });
    expect(await saveCredit(credit(), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([["upsertCredit", { id: CREDIT, day: "2027-01-05", amount_paise: 50000, reason: "Rahul for zing", repays_id: ZING, updated_at: AT }]]);
  });

  it("refuses a repayment past what's left, counting the others but not its own old amount", async () => {
    const { writes } = fakeWrites({ expense: async () => ({ ok: true, expense: zing([{ id: "other", amountPaise: 60000 }, { id: CREDIT, amountPaise: 10000 }]) }) });
    expect(await saveCredit(credit(), deps(writes))).toEqual({ ok: false, error: "Only ₹400 of “zing dinner” is left to repay." });
    expect(await saveCredit(credit({ amountPaise: 40000 }), deps(writes))).toEqual({ ok: true, id: "ok" });
  });

  it("refuses to repay a Father expense, or one that's gone", async () => {
    const father = fakeWrites({ expense: async () => ({ ok: true, expense: zing([], "father") }) });
    expect(await saveCredit(credit(), deps(father.writes))).toEqual({ ok: false, error: "Father's expenses aren't yours, so friends don't repay them here." });
    const gone = fakeWrites({ expense: async () => ({ ok: true, expense: null }) });
    expect(await saveCredit(credit(), deps(gone.writes))).toEqual({ ok: false, error: "The expense it repays isn't there any more." });
  });

  it("saves a credit that repays nothing without reading any expense", async () => {
    const { calls, writes } = fakeWrites({ expense: async () => ({ ok: false, error: "should not read" }) });
    expect(await saveCredit(credit({ repaysId: null, reason: "movie ticket" }), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toHaveLength(1);
  });

  it("passes a failed read on", async () => {
    const { writes } = fakeWrites({ expense: async () => ({ ok: false, error: "offline" }) });
    expect(await saveCredit(credit(), deps(writes))).toEqual({ ok: false, error: "offline" });
  });
});

describe("the allowance", () => {
  it("saves one, a blank note as none, and deletes one", async () => {
    const { calls, writes } = fakeWrites();
    await saveAllowance({ id: CREDIT, day: "2027-01-01", amountPaise: 800000, note: " " }, deps(writes));
    await deleteAllowance({ id: CREDIT }, deps(writes));
    expect(calls).toEqual([
      ["upsertAllowance", { id: CREDIT, day: "2027-01-01", amount_paise: 800000, note: null, updated_at: AT }],
      ["deleteAllowance", CREDIT],
    ]);
  });
});

describe("the family loan", () => {
  const move = (changes: Record<string, unknown> = {}) => ({ id: CREDIT, day: "2027-01-05", kind: "repaid", amountPaise: 500000, purpose: null, note: null, ...changes });

  it("takes a repayment within what's owed, and refuses one past it", async () => {
    const { writes } = fakeWrites();
    expect(await saveLoanMove(move(), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(await saveLoanMove(move({ amountPaise: 2500000 }), deps(writes))).toEqual({
      ok: false,
      error: "That's more than you owe: it would leave ₹5,000 repaid past the loan.",
    });
  });

  it("counts a changed borrowing at its new amount", async () => {
    const { writes } = fakeWrites({
      loanMoves: async () => ({ ok: true, rows: [{ id: LOAN, kind: "borrowed", amount_paise: 2000000 }, { id: "r", kind: "repaid", amount_paise: 1500000 }] }),
    });
    expect(await saveLoanMove(move({ id: LOAN, kind: "borrowed", purpose: "investing", amountPaise: 1000000 }), deps(writes))).toMatchObject({ ok: false });
    expect(await saveLoanMove(move({ id: LOAN, kind: "borrowed", purpose: "investing", amountPaise: 1500000 }), deps(writes))).toEqual({ ok: true, id: "ok" });
  });

  it("won't delete a borrowing the repayments need", async () => {
    const { writes } = fakeWrites({
      loanMoves: async () => ({ ok: true, rows: [{ id: LOAN, kind: "borrowed", amount_paise: 2000000 }, { id: "r", kind: "repaid", amount_paise: 500000 }] }),
    });
    expect(await deleteLoanMove({ id: LOAN }, deps(writes))).toEqual({
      ok: false,
      error: "Without this borrowing, your repayments would be more than you owe: change those first.",
    });
    // A repayment can always go: it only raises what's owed.
    expect(await deleteLoanMove({ id: "66666666-6666-4666-8666-666666666666" }, deps(writes))).toEqual({ ok: true, id: "ok" });
  });

  it("won't make a borrowing that paid for buys anything but investing, and explains a refused delete", async () => {
    const asked: string[] = [];
    const { writes } = fakeWrites(
      {
        fundedBuys: async (loanId) => {
          asked.push(loanId);
          return { ok: true, count: 2 };
        },
      },
      { deleteLoanMove: { ok: false, error: 'violates foreign key constraint "mn_trades_loan_id_fkey"', constraint: "mn_trades_loan_id_fkey" } },
    );
    const funds = "Buys on Investments say this borrowing paid for them: change those first.";
    expect(await saveLoanMove(move({ id: LOAN, kind: "borrowed", purpose: "other", amountPaise: 2000000 }), deps(writes))).toEqual({ ok: false, error: funds });
    expect(asked).toEqual([LOAN]);
    // Kept as investing, the buys' link stands: nothing to ask.
    expect(await saveLoanMove(move({ id: LOAN, kind: "borrowed", purpose: "investing", amountPaise: 2000000 }), deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(asked).toEqual([LOAN]);
    expect(await deleteLoanMove({ id: LOAN }, deps(writes))).toEqual({ ok: false, error: funds });
  });

  it("passes on a failed look at the buys", async () => {
    const { writes } = fakeWrites({ fundedBuys: async () => ({ ok: false, error: "permission denied for table mn_trades" }) });
    expect(await saveLoanMove(move(), deps(writes))).toEqual({ ok: false, error: "permission denied for table mn_trades" });
  });

  it.each([
    ["a borrowing with no purpose", { kind: "borrowed", purpose: null }],
    ["a repayment with a purpose", { kind: "repaid", purpose: "other" }],
  ])("refuses %s", async (_, changes) => {
    const { writes } = fakeWrites();
    expect(await saveLoanMove(move(changes), deps(writes))).toEqual({ ok: false, error: "Say what a borrowing was for; a repayment has no purpose." });
  });
});

describe("categories", () => {
  it("renames one, and says when the name is taken", async () => {
    const { calls, writes } = fakeWrites();
    await renameCategory({ id: FOOD, name: " Dinner " }, deps(writes));
    expect(calls).toEqual([["renameCategory", FOOD, "Dinner", AT]]);
    const taken = fakeWrites({}, { renameCategory: { ok: false, error: "dup", constraint: "mn_categories_name" } });
    expect(await renameCategory({ id: FOOD, name: "Cab" }, deps(taken.writes))).toEqual({ ok: false, error: "You have a category called “Cab” already." });
  });

  it("explains why one with expenses can't be deleted", async () => {
    const { writes } = fakeWrites({}, { deleteCategory: { ok: false, error: "fk", constraint: "mn_spends_category_id_fkey" } });
    expect(await deleteCategory({ id: FOOD }, deps(writes))).toEqual({ ok: false, error: "It has expenses: merge it into another category instead." });
  });

  it("merges one into another, and not into itself", async () => {
    const { calls, writes } = fakeWrites();
    expect(await mergeCategories({ from: FOOD, into: ZING }, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([["mergeCategories", FOOD, ZING]]);
    expect(await mergeCategories({ from: FOOD, into: FOOD }, deps(writes))).toEqual({ ok: false, error: "Pick another category to merge into." });
  });
});
