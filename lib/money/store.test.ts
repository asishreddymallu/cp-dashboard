import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { loadLedger } from "./load";
import { createSupabaseMoneyWrites } from "./store";

const SPEND = { id: "s1", day: "2027-01-05", amount_paise: 5000, remarks: "canteen", kind: "need", category_id: "c1", category_by: "guess" };

function ledgerRoutes(spends: unknown[] = [SPEND]) {
  return [
    on("GET", "mn_categories", () => jsonResponse([{ id: "c1", name: "Canteen" }])),
    on("GET", "mn_spends", () => jsonResponse(spends)),
    on("GET", "mn_credits", () => jsonResponse([{ id: "r1", day: "2027-01-06", amount_paise: 2500, reason: "Rahul", repays_id: "s1" }])),
    on("GET", "mn_allowances", () => jsonResponse([{ id: "a1", day: "2027-01-01", amount_paise: 800000, note: null }])),
    on("GET", "mn_family_loan", () => jsonResponse([{ id: "l1", day: "2027-01-02", kind: "borrowed", amount_paise: 100000, purpose: "investing", note: "index fund" }])),
  ];
}

describe("loadLedger", () => {
  it("reads every table and names its fields as the app does", async () => {
    const { supabase } = supabaseWith(...ledgerRoutes());
    expect(await loadLedger(supabase)).toEqual({
      ok: true,
      data: {
        categories: [{ id: "c1", name: "Canteen" }],
        spends: [{ id: "s1", day: "2027-01-05", amountPaise: 5000, remarks: "canteen", kind: "need", categoryId: "c1", categoryBy: "guess" }],
        credits: [{ id: "r1", day: "2027-01-06", amountPaise: 2500, reason: "Rahul", repaysId: "s1" }],
        allowances: [{ id: "a1", day: "2027-01-01", amountPaise: 800000, note: null }],
        loan: [{ id: "l1", day: "2027-01-02", kind: "borrowed", amountPaise: 100000, purpose: "investing", note: "index fund" }],
      },
    });
  });

  it("says when a row's shape is off, such as an amount as text", async () => {
    const { supabase } = supabaseWith(...ledgerRoutes([{ ...SPEND, amount_paise: "50.00" }]));
    expect(await loadLedger(supabase)).toEqual({ ok: false, error: "Supabase returned expenses in an unexpected shape." });
  });

  it("passes a refusal on", async () => {
    const [, ...rest] = ledgerRoutes();
    const { supabase } = supabaseWith(on("GET", "mn_categories", refused("permission denied for table mn_categories")), ...rest);
    expect(await loadLedger(supabase)).toEqual({ ok: false, error: "permission denied for table mn_categories" });
  });
});

describe("the money writes", () => {
  it("insert expenses once, leaving one already there as it was", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "mn_spends", created));
    const row = { ...SPEND, kind: "need" as const, category_by: "guess" as const, updated_at: "now" };
    expect(await createSupabaseMoneyWrites(supabase).insertSpends([row])).toEqual({ ok: true, id: "s1" });
    expect(sent(fake, 0).prefer).toContain("resolution=ignore-duplicates");
    expect(sent(fake, 0).params.get("on_conflict")).toBe("id");
  });

  it("read an expense with its repayments", async () => {
    const { supabase } = supabaseWith(
      on("GET", "mn_spends", () => jsonResponse({ amount_paise: 100000, kind: "want", remarks: "zing" })),
      on("GET", "mn_credits", () => jsonResponse([{ id: "r1", amount_paise: 50000 }])),
    );
    expect(await createSupabaseMoneyWrites(supabase).expense("s1")).toEqual({
      ok: true,
      expense: { amountPaise: 100000, kind: "want", remarks: "zing", repayments: [{ id: "r1", amountPaise: 50000 }] },
    });
  });

  it("merge categories through the server-only function", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "rpc/mn_merge_categories", () => jsonResponse(2)));
    expect(await createSupabaseMoneyWrites(supabase).mergeCategories("a", "b")).toEqual({ ok: true, id: "b" });
    expect(sent(fake, 0).body).toEqual({ p_from: "a", p_into: "b" });
  });

  it("say so for every write and read with no secret key", async () => {
    const writes = createSupabaseMoneyWrites(null);
    expect(await writes.deleteSpend("s1")).toEqual({ ok: false, error: NO_SECRET_KEY, constraint: null });
    expect(await writes.loanMoves()).toEqual({ ok: false, error: NO_SECRET_KEY });
    expect(await writes.fundedBuys("l1")).toEqual({ ok: false, error: NO_SECRET_KEY });
  });
});

describe("each money write", () => {
  const row = { id: "r1", day: "2027-01-05", amount_paise: 100, updated_at: "now" };

  it("categories: read by name, add, rename, delete", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "mn_categories", () => jsonResponse([{ id: "c1", name: "Cab" }])),
      on("POST", "mn_categories", () => jsonResponse({ id: "c2" }, 201)),
      on("PATCH", "mn_categories", () => jsonResponse([{ id: "c1" }])),
      on("DELETE", "mn_categories", () => jsonResponse([{ id: "c1" }])),
    );
    const writes = createSupabaseMoneyWrites(supabase);
    expect(await writes.categories()).toEqual({ ok: true, rows: [{ id: "c1", name: "Cab" }] });
    expect(await writes.insertCategory("Travel")).toEqual({ ok: true, id: "c2" });
    expect(await writes.renameCategory("c1", "Taxi", "now")).toEqual({ ok: true, id: "c1" });
    expect(sent(fake, 2).body).toEqual({ name: "Taxi", updated_at: "now" });
    expect(await writes.deleteCategory("c1")).toEqual({ ok: true, id: "c1" });
  });

  it("expenses: update by id with its other columns, delete, and say when one isn't there", async () => {
    const { supabase, fake } = supabaseWith(
      on("PATCH", "mn_spends", () => jsonResponse([{ id: "s1" }])),
      on("DELETE", "mn_spends", () => jsonResponse([])),
      on("GET", "mn_spends", () => jsonResponse(null)),
      on("GET", "mn_credits", () => jsonResponse([])),
    );
    const writes = createSupabaseMoneyWrites(supabase);
    const spend = { ...SPEND, kind: "need" as const, category_by: "guess" as const, updated_at: "now" };
    expect(await writes.updateSpend(spend)).toEqual({ ok: true, id: "s1" });
    expect(sent(fake, 0).params.get("id")).toBe("eq.s1");
    expect(sent(fake, 0).body).not.toHaveProperty("id");
    expect((await writes.deleteSpend("gone")).ok).toBe(false);
    expect(await writes.expense("gone")).toEqual({ ok: true, expense: null });
  });

  it("credits, the allowance and the loan: upsert on the id, and delete", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "mn_credits", () => jsonResponse({ id: "r1" }, 201)),
      on("DELETE", "mn_credits", () => jsonResponse([{ id: "r1" }])),
      on("POST", "mn_allowances", () => jsonResponse({ id: "r1" }, 201)),
      on("DELETE", "mn_allowances", () => jsonResponse([{ id: "r1" }])),
      on("GET", "mn_family_loan", () => jsonResponse([{ id: "l1", kind: "borrowed", amount_paise: 100 }])),
      on("POST", "mn_family_loan", () => jsonResponse({ id: "r1" }, 201)),
      on("DELETE", "mn_family_loan", () => jsonResponse([{ id: "r1" }])),
      on("HEAD", "mn_trades", () => new Response(null, { status: 200, headers: { "content-range": "*/2" } })),
    );
    const writes = createSupabaseMoneyWrites(supabase);
    expect(await writes.upsertCredit({ ...row, reason: "movie", repays_id: null })).toEqual({ ok: true, id: "r1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("id");
    expect(await writes.deleteCredit("r1")).toEqual({ ok: true, id: "r1" });
    expect(await writes.upsertAllowance({ ...row, note: null })).toEqual({ ok: true, id: "r1" });
    expect(await writes.deleteAllowance("r1")).toEqual({ ok: true, id: "r1" });
    expect(await writes.loanMoves()).toEqual({ ok: true, rows: [{ id: "l1", kind: "borrowed", amount_paise: 100 }] });
    expect(await writes.upsertLoanMove({ ...row, kind: "repaid", purpose: null, note: null })).toEqual({ ok: true, id: "r1" });
    expect(await writes.deleteLoanMove("r1")).toEqual({ ok: true, id: "r1" });
    expect(await writes.fundedBuys("l1")).toEqual({ ok: true, count: 2 });
  });

  it("pass a refused read on", async () => {
    const { supabase } = supabaseWith(
      on("GET", "mn_categories", refused("permission denied for table mn_categories")),
      on("GET", "mn_family_loan", refused("permission denied for table mn_family_loan")),
      on("GET", "mn_spends", refused("permission denied for table mn_spends")),
      on("GET", "mn_credits", () => jsonResponse([])),
    );
    const writes = createSupabaseMoneyWrites(supabase);
    expect(await writes.categories()).toMatchObject({ ok: false });
    expect(await writes.loanMoves()).toMatchObject({ ok: false });
    expect(await writes.expense("s1")).toMatchObject({ ok: false });
  });

  it("say so for each of them with no secret key", async () => {
    const writes = createSupabaseMoneyWrites(null);
    const answers = await Promise.all([
      writes.categories(),
      writes.insertCategory("x"),
      writes.renameCategory("x", "y", "now"),
      writes.deleteCategory("x"),
      writes.mergeCategories("x", "y"),
      writes.insertSpends([]),
      writes.updateSpend({ ...SPEND, kind: "need", category_by: null, updated_at: "now" }),
      writes.expense("x"),
      writes.upsertCredit({ ...row, reason: "x", repays_id: null }),
      writes.deleteCredit("x"),
      writes.upsertAllowance({ ...row, note: null }),
      writes.deleteAllowance("x"),
      writes.upsertLoanMove({ ...row, kind: "repaid", purpose: null, note: null }),
      writes.deleteLoanMove("x"),
    ]);
    expect(answers.every((answer) => !answer.ok && answer.error === NO_SECRET_KEY)).toBe(true);
  });
});
