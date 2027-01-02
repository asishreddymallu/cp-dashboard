import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { loadPortfolio } from "./load";
import { createSupabaseInvestWrites } from "./store";

const SYMBOL = { symbol: "RELIANCE", isin: "INE002A01018", name: "Reliance Industries Limited", kind: "equity", series: "EQ", listed: true };
const TRADE = { id: "t1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 10, price_paise: 124000, charges_paise: 1593, note: null, loan_id: "l1", created_at: "2027-01-04T10:00:00+00:00" };
const ACTION = { id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "split", per_held: 1, new_shares: 5, note: null };

function portfolioRoutes(trades: unknown[] = [TRADE]) {
  return [
    on("GET", "mn_trades", () => jsonResponse(trades)),
    on("GET", "mn_corporate_actions", () => jsonResponse([ACTION])),
    on("GET", "mn_dividends", () => jsonResponse([{ id: "d1", symbol: "RELIANCE", day: "2027-02-10", amount_paise: 5500, note: "interim" }])),
    on("GET", "mn_closes", () => jsonResponse([{ symbol: "RELIANCE", day: "2027-01-04", close_paise: 124000, source: "nse" }])),
    on("GET", "mn_quotes", () => jsonResponse([{ symbol: "RELIANCE", price_paise: 125050, prev_close_paise: 124000, market_at: "2027-01-05T05:30:00+00:00", source: "yahoo", fetched_at: "2027-01-05T05:37:00+00:00" }])),
    on("GET", "mn_price_state", () => jsonResponse({ last_run_at: "2027-01-05T05:37:00+00:00", last_ok_at: "2027-01-05T05:37:00+00:00", last_error: null, symbols_at: "2027-01-02T10:00:00+00:00" })),
    on("GET", "mn_symbols", () => jsonResponse([SYMBOL])),
  ];
}

describe("loadPortfolio", () => {
  it("reads every table and names its fields as the app does", async () => {
    const { supabase, fake } = supabaseWith(...portfolioRoutes());
    expect(await loadPortfolio(supabase)).toEqual({
      ok: true,
      data: {
        symbols: [{ symbol: "RELIANCE", isin: "INE002A01018", name: "Reliance Industries Limited", kind: "equity", series: "EQ", listed: true }],
        trades: [{ id: "t1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 10, pricePaise: 124000, chargesPaise: 1593, note: null, loanId: "l1", createdAt: Date.parse("2027-01-04T10:00:00Z") }],
        actions: [{ id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "split", perHeld: 1, newShares: 5, note: null }],
        dividends: [{ id: "d1", symbol: "RELIANCE", day: "2027-02-10", amountPaise: 5500, note: "interim" }],
        closes: [{ symbol: "RELIANCE", day: "2027-01-04", closePaise: 124000, source: "nse" }],
        quotes: [{ symbol: "RELIANCE", pricePaise: 125050, prevClosePaise: 124000, marketAt: Date.parse("2027-01-05T05:30:00Z"), source: "yahoo", fetchedAt: Date.parse("2027-01-05T05:37:00Z") }],
        state: { lastRunAt: Date.parse("2027-01-05T05:37:00Z"), lastOkAt: Date.parse("2027-01-05T05:37:00Z"), lastError: null, symbolsAt: Date.parse("2027-01-02T10:00:00Z") },
      },
    });
    const symbols = fake.calls.map((_, index) => sent(fake, index)).find((request) => request.table === "mn_symbols");
    expect(symbols?.params.get("symbol")).toBe("in.(RELIANCE)");
  });

  it("asks for no symbols with nothing traded", async () => {
    const [, , , ...rest] = portfolioRoutes();
    const { supabase, fake } = supabaseWith(on("GET", "mn_trades", () => jsonResponse([])), on("GET", "mn_corporate_actions", () => jsonResponse([])), on("GET", "mn_dividends", () => jsonResponse([])), ...rest);
    const loaded = await loadPortfolio(supabase);
    expect(loaded.ok && loaded.data.symbols).toEqual([]);
    expect(fake.calls.some((call) => call.url.includes("mn_symbols"))).toBe(false);
  });

  it("says when a row's shape is off, or a read is refused", async () => {
    const odd = supabaseWith(...portfolioRoutes([{ ...TRADE, quantity: "ten" }]));
    expect(await loadPortfolio(odd.supabase)).toEqual({ ok: false, error: "Supabase returned trades in an unexpected shape." });
    const [, ...rest] = portfolioRoutes();
    const denied = supabaseWith(on("GET", "mn_trades", refused("permission denied for table mn_trades")), ...rest);
    expect(await loadPortfolio(denied.supabase)).toEqual({ ok: false, error: "permission denied for table mn_trades" });
  });
});

describe("the investment writes", () => {
  it("search symbols by symbol or name, listed only, dropping filter characters", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "mn_symbols", () => jsonResponse([SYMBOL])));
    const writes = createSupabaseInvestWrites(supabase);
    expect(await writes.searchSymbols("reli(a),nc_e*", 8)).toEqual({ ok: true, rows: [SYMBOL] });
    const request = sent(fake, 0);
    expect(request.params.get("or")).toBe("(symbol.ilike.RELI A  NC E*,name.ilike.*reli a  nc e*)");
    expect(request.params.get("listed")).toBe("eq.true");
    expect(request.params.get("limit")).toBe("8");
    expect(await writes.searchSymbols("()", 8)).toEqual({ ok: true, rows: [] });
    expect(fake.calls).toHaveLength(1);
  });

  it("find one symbol, or none", async () => {
    const found = supabaseWith(on("GET", "mn_symbols", () => jsonResponse(SYMBOL)));
    expect(await createSupabaseInvestWrites(found.supabase).symbol("RELIANCE")).toEqual({ ok: true, info: SYMBOL });
    const missing = supabaseWith(on("GET", "mn_symbols", () => jsonResponse(null)));
    expect(await createSupabaseInvestWrites(missing.supabase).symbol("NOTREAL")).toEqual({ ok: true, info: null });
  });

  it("read the history and a loan movement", async () => {
    const { supabase } = supabaseWith(
      on("GET", "mn_trades", () => jsonResponse([TRADE])),
      on("GET", "mn_corporate_actions", () => jsonResponse([ACTION])),
      on("GET", "mn_family_loan", () => jsonResponse({ kind: "borrowed", purpose: "investing" })),
    );
    const writes = createSupabaseInvestWrites(supabase);
    const history = await writes.history();
    expect(history.ok && history.trades[0]).toMatchObject({ id: "t1", pricePaise: 124000, loanId: "l1" });
    expect(history.ok && history.actions[0]).toMatchObject({ id: "a1", perHeld: 1, newShares: 5 });
    expect(await writes.loanMove("l1")).toEqual({ ok: true, move: { kind: "borrowed", purpose: "investing" } });
  });

  it("upsert and delete by id", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "mn_trades", () => jsonResponse({ id: "t1" }, 201)),
      on("DELETE", "mn_trades", () => jsonResponse([{ id: "t1" }])),
      on("POST", "mn_corporate_actions", () => jsonResponse({ id: "a1" }, 201)),
      on("DELETE", "mn_corporate_actions", () => jsonResponse([{ id: "a1" }])),
      on("POST", "mn_dividends", () => jsonResponse({ id: "d1" }, 201)),
      on("DELETE", "mn_dividends", () => jsonResponse([{ id: "d1" }])),
    );
    const writes = createSupabaseInvestWrites(supabase);
    const at = "2027-01-05T00:00:00Z";
    expect(await writes.upsertTrade({ id: "t1", day: "2027-01-04", symbol: "RELIANCE", side: "buy", quantity: 1, price_paise: 1, charges_paise: 0, note: null, loan_id: null, updated_at: at })).toEqual({ ok: true, id: "t1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("id");
    expect(await writes.deleteTrade("t1")).toEqual({ ok: true, id: "t1" });
    expect(await writes.upsertAction({ id: "a1", symbol: "RELIANCE", day: "2027-03-01", kind: "bonus", per_held: 1, new_shares: 1, note: null, updated_at: at })).toEqual({ ok: true, id: "a1" });
    expect(await writes.deleteAction("a1")).toEqual({ ok: true, id: "a1" });
    expect(await writes.upsertDividend({ id: "d1", symbol: "RELIANCE", day: "2027-02-10", amount_paise: 5500, note: null, updated_at: at })).toEqual({ ok: true, id: "d1" });
    expect(await writes.deleteDividend("d1")).toEqual({ ok: true, id: "d1" });
  });

  it("pass a refused read on", async () => {
    const { supabase } = supabaseWith(
      on("GET", "mn_symbols", refused("permission denied for table mn_symbols")),
      on("GET", "mn_trades", refused("permission denied for table mn_trades")),
      on("GET", "mn_corporate_actions", () => jsonResponse([])),
    );
    const writes = createSupabaseInvestWrites(supabase);
    expect(await writes.symbol("RELIANCE")).toEqual({ ok: false, error: "permission denied for table mn_symbols" });
    expect(await writes.history()).toEqual({ ok: false, error: "permission denied for table mn_trades" });
  });

  it("say the key is missing at every step without one", async () => {
    const writes = createSupabaseInvestWrites(null);
    expect(await writes.searchSymbols("rel", 8)).toEqual({ ok: false, error: NO_SECRET_KEY });
    expect(await writes.history()).toEqual({ ok: false, error: NO_SECRET_KEY });
    expect(await writes.deleteTrade("t1")).toEqual({ ok: false, error: NO_SECRET_KEY, constraint: null });
  });
});
