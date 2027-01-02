import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { createSupabasePriceStore } from "./price-store";

const AT = Date.parse("2027-01-05T11:07:00Z");

function inputRoutes(trades: unknown[] = [{ id: "t1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 10, price_paise: 124000, charges_paise: 0, loan_id: null, created_at: "2027-01-04T10:00:00+00:00" }]) {
  return [
    on("GET", "mn_price_state", () => jsonResponse({ symbols_at: "2027-01-02T10:00:00+00:00" })),
    on("GET", "mn_trades", () => jsonResponse(trades)),
    on("GET", "mn_corporate_actions", () => jsonResponse([{ id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "split", per_held: 1, new_shares: 5 }])),
    on("GET", "mn_market_days", () => jsonResponse([{ day: "2027-01-04", open: true, fetched_at: "2027-01-04T11:05:00+00:00" }])),
    on("GET", "mn_closes", () => jsonResponse([{ symbol: "RELIANCE", day: "2027-01-04" }])),
  ];
}

describe("the price store's reads", () => {
  it("reads what a run needs, named as the app names it", async () => {
    const { supabase } = supabaseWith(...inputRoutes());
    const read = await createSupabasePriceStore(supabase).inputs();
    expect(read).toEqual({
      ok: true,
      value: {
        symbolsAt: Date.parse("2027-01-02T10:00:00Z"),
        trades: [{ id: "t1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 10, pricePaise: 124000, chargesPaise: 0, note: null, loanId: null, createdAt: Date.parse("2027-01-04T10:00:00Z") }],
        actions: [{ id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5, note: null }],
        marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: Date.parse("2027-01-04T11:05:00Z") }]]),
        nseCloses: new Map([["RELIANCE", new Set(["2027-01-04"])]]),
      },
    });
  });

  it("asks only for NSE's closes for the history", async () => {
    const { supabase, fake } = supabaseWith(...inputRoutes());
    await createSupabasePriceStore(supabase).inputs();
    const closes = fake.calls.map((_, index) => sent(fake, index)).find((request) => request.table === "mn_closes");
    expect(closes?.params.get("source")).toBe("eq.nse");
  });

  it("says when a row's shape is off, or a read is refused", async () => {
    const [, , ...rest] = inputRoutes();
    const odd = supabaseWith(on("GET", "mn_price_state", () => jsonResponse({ symbols_at: null })), on("GET", "mn_trades", () => jsonResponse([{ id: "t1", quantity: "ten" }])), ...rest);
    expect(await createSupabasePriceStore(odd.supabase).inputs()).toEqual({ ok: false, error: "Supabase returned trades in an unexpected shape." });
    const denied = supabaseWith(on("GET", "mn_price_state", refused("permission denied for table mn_price_state")), ...inputRoutes().slice(1));
    expect(await createSupabasePriceStore(denied.supabase).inputs()).toEqual({ ok: false, error: "permission denied for table mn_price_state" });
  });

  it("reads a day's closes by symbol", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "mn_closes", () => jsonResponse([{ symbol: "RELIANCE", source: "yahoo" }])));
    expect(await createSupabasePriceStore(supabase).closesOn("2027-01-05")).toEqual({ ok: true, value: new Map([["RELIANCE", "yahoo"]]) });
    expect(sent(fake, 0).params.get("day")).toBe("eq.2027-01-05");
  });
});

describe("the price store's writes", () => {
  it("takes the lease only when it's free or has run out", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", "mn_price_state", () => jsonResponse([{ id: 1 }])));
    expect(await createSupabasePriceStore(supabase).acquireLease(AT)).toBe(true);
    const request = sent(fake, 0);
    expect(request.body).toEqual({ lease_until: "2027-01-05T11:08:30.000Z" });
    expect(request.params.get("or")).toBe('(lease_until.is.null,lease_until.lt."2027-01-05T11:07:00.000Z")');
    const held = supabaseWith(on("PATCH", "mn_price_state", () => jsonResponse([])));
    expect(await createSupabasePriceStore(held.supabase).acquireLease(AT)).toBe(false);
  });

  it("writes the symbol lists in batches of 500, then marks the rest unlisted", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "mn_symbols", created), on("PATCH", "mn_symbols", noContent));
    const symbols = Array.from({ length: 1200 }, (_, index) => ({ symbol: `S${index}`, isin: null, name: `S ${index}`, kind: "equity" as const, series: "EQ", listed: true }));
    expect(await createSupabasePriceStore(supabase).saveSymbols(symbols, AT)).toEqual({ ok: true });
    const requests = fake.calls.map((_, index) => sent(fake, index));
    expect(requests.map((request) => [request.method, Array.isArray(request.body) ? request.body.length : request.body])).toEqual([
      ["POST", 500],
      ["POST", 500],
      ["POST", 200],
      ["PATCH", { listed: false }],
    ]);
    expect(requests[0]?.params.get("on_conflict")).toBe("symbol");
    expect(requests[3]?.params.get("refreshed_at")).toBe("lt.2027-01-05T11:07:00.000Z");
  });

  it("writes closes, quotes and market days by their keys", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "mn_closes", created), on("POST", "mn_quotes", created), on("POST", "mn_market_days", created));
    const store = createSupabasePriceStore(supabase);
    await store.saveCloses([{ symbol: "RELIANCE", day: "2027-01-05", closePaise: 125640, source: "nse" }], AT);
    await store.saveQuotes([{ symbol: "RELIANCE", pricePaise: 125050, prevClosePaise: 124000, marketAt: AT }], AT);
    await store.saveMarketDay("2027-01-05", true, AT);
    expect(sent(fake, 0)).toMatchObject({ table: "mn_closes", body: [{ symbol: "RELIANCE", day: "2027-01-05", close_paise: 125640, source: "nse", fetched_at: "2027-01-05T11:07:00.000Z" }] });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("symbol,day");
    expect(sent(fake, 1)).toMatchObject({ table: "mn_quotes", body: [{ symbol: "RELIANCE", price_paise: 125050, prev_close_paise: 124000, market_at: "2027-01-05T11:07:00.000Z", source: "yahoo" }] });
    expect(sent(fake, 2)).toMatchObject({ table: "mn_market_days", body: { day: "2027-01-05", open: true, fetched_at: "2027-01-05T11:07:00.000Z" } });
  });

  it("records a good run as the last that went through, and a failed one's error only", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", "mn_price_state", noContent));
    const store = createSupabasePriceStore(supabase);
    await store.finishRun({ at: AT, ok: true, error: null, summary: { quotes: { prices: 2 } }, symbolsAt: AT });
    await store.finishRun({ at: AT, ok: false, error: "x".repeat(2100), summary: {}, symbolsAt: null });
    expect(sent(fake, 0).body).toEqual({ last_run_at: "2027-01-05T11:07:00.000Z", last_run: { quotes: { prices: 2 } }, last_error: null, last_ok_at: "2027-01-05T11:07:00.000Z", symbols_at: "2027-01-05T11:07:00.000Z" });
    expect(sent(fake, 1).body).toEqual({ last_run_at: "2027-01-05T11:07:00.000Z", last_run: {}, last_error: "x".repeat(2000) });
  });

  it("passes a refused write on", async () => {
    const { supabase } = supabaseWith(on("POST", "mn_closes", refused("permission denied for table mn_closes")));
    expect(await createSupabasePriceStore(supabase).saveCloses([{ symbol: "A", day: "2027-01-05", closePaise: 1, source: "nse" }], AT)).toEqual({
      ok: false,
      error: "permission denied for table mn_closes",
    });
  });

  it("says the key is missing at every step without one, rather than answering busy", async () => {
    const store = createSupabasePriceStore(null);
    expect(await store.acquireLease(AT)).toBe(true);
    expect(await store.inputs()).toEqual({ ok: false, error: NO_SECRET_KEY });
    expect(await store.saveCloses([], AT)).toEqual({ ok: false, error: NO_SECRET_KEY });
  });
});
