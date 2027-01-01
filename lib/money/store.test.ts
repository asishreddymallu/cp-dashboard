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
  });
});
