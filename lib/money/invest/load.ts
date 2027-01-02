import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import { readAll, READ_PAGE, type PagedReply } from "@/lib/supabase/read-all";
import { ACTION_KINDS, PRICE_SOURCES, SIDES, type Portfolio } from "./model";
import { symbolRow } from "./store";

/*
 * Investments' reads, with the signed-in session (RLS: the owner's only).
 * Like Spending, it's small enough to read whole: trades a few hundred a
 * year, closes one per held symbol per trading day.
 */

export type InvestLoad<T> = { ok: true; data: T } | { ok: false; error: string };

/** Closes can be many (symbols × trading days): enough for 20 symbols over 50 years. */
const MAX_CLOSES = 250 * READ_PAGE;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const paise = z.number().int().positive();

const tradeRow = z.object({
  id: z.string(),
  day,
  symbol: z.string(),
  side: z.enum(SIDES),
  quantity: z.number().int().positive(),
  price_paise: paise,
  charges_paise: z.number().int().nonnegative(),
  note: z.string().nullable(),
  loan_id: z.string().nullable(),
  created_at: z.string(),
});
const actionRow = z.object({
  id: z.string(),
  symbol: z.string(),
  day,
  kind: z.enum(ACTION_KINDS),
  per_held: z.number().int().positive(),
  new_shares: z.number().int().positive(),
  note: z.string().nullable(),
});
const dividendRow = z.object({ id: z.string(), symbol: z.string(), day, amount_paise: paise, note: z.string().nullable() });
const closeRow = z.object({ symbol: z.string(), day, close_paise: paise, source: z.enum(PRICE_SOURCES) });
const quoteRow = z.object({
  symbol: z.string(),
  price_paise: paise,
  prev_close_paise: paise.nullable(),
  market_at: z.string(),
  source: z.enum(PRICE_SOURCES),
  fetched_at: z.string(),
});
const stateRow = z.object({
  last_run_at: z.string().nullable(),
  last_ok_at: z.string().nullable(),
  last_error: z.string().nullable(),
  symbols_at: z.string().nullable(),
});

function checked<T>(what: string, schema: z.ZodType<T>, reply: PagedReply): InvestLoad<T> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  const rows = schema.safeParse(reply.data);
  return rows.success ? { ok: true, data: rows.data } : { ok: false, error: `Supabase returned ${what} in an unexpected shape.` };
}

const time = (text: string | null) => (text === null ? null : Date.parse(text));

/** Everything Investments holds, with the names of the symbols you've traded. */
export async function loadPortfolio(supabase: SupabaseClient): Promise<InvestLoad<Portfolio>> {
  const [trades, actions, dividends, closes, quotes, state] = await Promise.all([
    readAll((from, to) => supabase.from("mn_trades").select("id, day, symbol, side, quantity, price_paise, charges_paise, note, loan_id, created_at").order("day").order("created_at").order("id").range(from, to)),
    readAll((from, to) => supabase.from("mn_corporate_actions").select("id, symbol, day, kind, per_held, new_shares, note").order("day").order("id").range(from, to)),
    readAll((from, to) => supabase.from("mn_dividends").select("id, symbol, day, amount_paise, note").order("day").order("id").range(from, to)),
    readAll((from, to) => supabase.from("mn_closes").select("symbol, day, close_paise, source").order("day").order("symbol").range(from, to), MAX_CLOSES),
    readAll((from, to) => supabase.from("mn_quotes").select("symbol, price_paise, prev_close_paise, market_at, source, fetched_at").order("symbol").range(from, to)),
    supabase.from("mn_price_state").select("last_run_at, last_ok_at, last_error, symbols_at").eq("id", 1).maybeSingle(),
  ]);
  const tradeRows = checked("trades", z.array(tradeRow), trades);
  if (!tradeRows.ok) return tradeRows;
  const actionRows = checked("splits and bonus issues", z.array(actionRow), actions);
  if (!actionRows.ok) return actionRows;
  const dividendRows = checked("dividends", z.array(dividendRow), dividends);
  if (!dividendRows.ok) return dividendRows;
  const closeRows = checked("closes", z.array(closeRow), closes);
  if (!closeRows.ok) return closeRows;
  const quoteRows = checked("prices", z.array(quoteRow), quotes);
  if (!quoteRows.ok) return quoteRows;
  const stateRows = checked("the price state", stateRow.nullable(), state);
  if (!stateRows.ok) return stateRows;

  const traded = [...new Set([...tradeRows.data, ...actionRows.data, ...dividendRows.data].map((row) => row.symbol))].toSorted();
  const symbols = traded.length === 0 ? { data: [], error: null, status: 200 } : await supabase.from("mn_symbols").select("symbol, isin, name, kind, series, listed").in("symbol", traded);
  const symbolRows = checked("symbols", z.array(symbolRow), symbols);
  if (!symbolRows.ok) return symbolRows;

  const priceState = stateRows.data;
  return {
    ok: true,
    data: {
      symbols: symbolRows.data.toSorted((a, b) => a.symbol.localeCompare(b.symbol)),
      trades: tradeRows.data.map((row) => ({
        id: row.id,
        day: row.day,
        symbol: row.symbol,
        side: row.side,
        quantity: row.quantity,
        pricePaise: row.price_paise,
        chargesPaise: row.charges_paise,
        note: row.note,
        loanId: row.loan_id,
        createdAt: Date.parse(row.created_at),
      })),
      actions: actionRows.data.map((row) => ({ id: row.id, symbol: row.symbol, day: row.day, kind: row.kind, perHeld: row.per_held, newShares: row.new_shares, note: row.note })),
      dividends: dividendRows.data.map((row) => ({ id: row.id, symbol: row.symbol, day: row.day, amountPaise: row.amount_paise, note: row.note })),
      closes: closeRows.data.map((row) => ({ symbol: row.symbol, day: row.day, closePaise: row.close_paise, source: row.source })),
      quotes: quoteRows.data.map((row) => ({
        symbol: row.symbol,
        pricePaise: row.price_paise,
        prevClosePaise: row.prev_close_paise,
        marketAt: Date.parse(row.market_at),
        source: row.source,
        fetchedAt: Date.parse(row.fetched_at),
      })),
      state: {
        lastRunAt: time(priceState?.last_run_at ?? null),
        lastOkAt: time(priceState?.last_ok_at ?? null),
        lastError: priceState?.last_error ?? null,
        symbolsAt: time(priceState?.symbols_at ?? null),
      },
    },
  };
}
