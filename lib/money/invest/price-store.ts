import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import { readAll, type PagedReply } from "@/lib/supabase/read-all";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { ACTION_KINDS, PRICE_SOURCES, SIDES, type CorporateAction, type MarketDay, type PriceSource, type SymbolInfo, type Trade } from "./model";

/*
 * The scheduled price run's reads and writes (docs/MONEY.md, round 2), with
 * the secret key: the route checks the cron secret before anything here runs.
 */

export const LEASE_MS = 90_000;
/** Rows a write sends at once: the symbol lists are about 3,000. */
const BATCH = 500;

export type Read<T> = { ok: true; value: T } | { ok: false; error: string };
export type Wrote = { ok: true } | { ok: false; error: string };

export interface RunInputs {
  symbolsAt: number | null;
  trades: Trade[];
  actions: CorporateAction[];
  marketDays: Map<string, MarketDay>;
  /** The days NSE's close is in, by symbol. */
  nseCloses: Map<string, Set<string>>;
}

export interface CloseRow {
  symbol: string;
  day: string;
  closePaise: number;
  source: PriceSource;
}

export interface QuoteRow {
  symbol: string;
  pricePaise: number;
  prevClosePaise: number | null;
  marketAt: number;
}

export interface RunRecord {
  at: number;
  ok: boolean;
  error: string | null;
  summary: Record<string, unknown>;
  symbolsAt: number | null;
}

export interface PriceStore {
  /** Takes the one-run-at-a-time lease for 90 s; false when another run holds it. */
  acquireLease(now: number): Promise<boolean>;
  releaseLease(): Promise<void>;
  inputs(): Promise<Read<RunInputs>>;
  /** Today's closes, by symbol, from any source. */
  closesOn(day: string): Promise<Read<Map<string, PriceSource>>>;
  /** Writes NSE's lists, then marks any symbol they no longer have as unlisted. */
  saveSymbols(symbols: readonly SymbolInfo[], at: number): Promise<Wrote>;
  saveCloses(rows: readonly CloseRow[], at: number): Promise<Wrote>;
  saveQuotes(rows: readonly QuoteRow[], at: number): Promise<Wrote>;
  saveMarketDay(day: string, open: boolean, at: number): Promise<Wrote>;
  finishRun(record: RunRecord): Promise<Wrote>;
}

const iso = (at: number) => new Date(at).toISOString();
const time = (text: string | null) => (text === null ? null : Date.parse(text));
type Reply = { error: { message?: string } | null; status: number };
const wrote = (reply: Reply): Wrote => (reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : { ok: true });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tradeRow = z.object({
  id: z.string(),
  day,
  symbol: z.string(),
  side: z.enum(SIDES),
  quantity: z.number().int(),
  price_paise: z.number().int(),
  charges_paise: z.number().int(),
  loan_id: z.string().nullable(),
  created_at: z.string(),
});
const actionRow = z.object({ id: z.string(), symbol: z.string(), day, kind: z.enum(ACTION_KINDS), per_held: z.number().int(), new_shares: z.number().int() });
const marketRow = z.object({ day, open: z.boolean(), fetched_at: z.string() });
const closeDayRow = z.object({ symbol: z.string(), day });
const stateRow = z.object({ symbols_at: z.string().nullable() });

function checked<T>(what: string, schema: z.ZodType<T>, reply: PagedReply): Read<T> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  const parsed = schema.safeParse(reply.data);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: `Supabase returned ${what} in an unexpected shape.` };
}

async function inBatches<T>(rows: readonly T[], write: (batch: T[]) => PromiseLike<Reply>): Promise<Wrote> {
  for (let from = 0; from < rows.length; from += BATCH) {
    const result = wrote(await write(rows.slice(from, from + BATCH)));
    if (!result.ok) return result;
  }
  return { ok: true };
}

/** The store, writing with `write`, a client holding the secret key; with none, every step says so. */
export function createSupabasePriceStore(write: SupabaseClient | null): PriceStore {
  if (!write) return noPriceStore();
  return {
    async acquireLease(now) {
      const { data, error } = await write
        .from("mn_price_state")
        .update({ lease_until: iso(now + LEASE_MS) })
        .eq("id", 1)
        .or(`lease_until.is.null,lease_until.lt."${iso(now)}"`)
        .select("id");
      return !error && Array.isArray(data) && data.length === 1;
    },
    async releaseLease() {
      await write.from("mn_price_state").update({ lease_until: null }).eq("id", 1);
    },
    async inputs() {
      const [state, trades, actions, markets, closes] = await Promise.all([
        write.from("mn_price_state").select("symbols_at").eq("id", 1).maybeSingle(),
        readAll((from, to) => write.from("mn_trades").select("id, day, symbol, side, quantity, price_paise, charges_paise, loan_id, created_at").order("day").order("id").range(from, to)),
        readAll((from, to) => write.from("mn_corporate_actions").select("id, symbol, day, kind, per_held, new_shares").order("day").order("id").range(from, to)),
        readAll((from, to) => write.from("mn_market_days").select("day, open, fetched_at").order("day").range(from, to)),
        readAll((from, to) => write.from("mn_closes").select("symbol, day").eq("source", "nse").order("symbol").order("day").range(from, to), 500_000),
      ]);
      if (state.error) return { ok: false, error: supabaseReason(state.error, state.status) };
      const stateRead = stateRow.nullable().safeParse(state.data);
      if (!stateRead.success) return { ok: false, error: "Supabase returned the price state in an unexpected shape." };
      const tradeRows = checked("trades", z.array(tradeRow), trades);
      if (!tradeRows.ok) return tradeRows;
      const actionRows = checked("splits and bonus issues", z.array(actionRow), actions);
      if (!actionRows.ok) return actionRows;
      const marketRows = checked("market days", z.array(marketRow), markets);
      if (!marketRows.ok) return marketRows;
      const closeRows = checked("closes", z.array(closeDayRow), closes);
      if (!closeRows.ok) return closeRows;
      const nseCloses = new Map<string, Set<string>>();
      for (const row of closeRows.value) nseCloses.set(row.symbol, (nseCloses.get(row.symbol) ?? new Set()).add(row.day));
      return {
        ok: true,
        value: {
          symbolsAt: time(stateRead.data?.symbols_at ?? null),
          trades: tradeRows.value.map((row) => ({
            id: row.id,
            day: row.day,
            symbol: row.symbol,
            side: row.side,
            quantity: row.quantity,
            pricePaise: row.price_paise,
            chargesPaise: row.charges_paise,
            note: null,
            loanId: row.loan_id,
            createdAt: Date.parse(row.created_at),
          })),
          actions: actionRows.value.map((row) => ({ id: row.id, symbol: row.symbol, day: row.day, kind: row.kind, perHeld: row.per_held, newShares: row.new_shares, note: null })),
          marketDays: new Map(marketRows.value.map((row) => [row.day, { day: row.day, open: row.open, fetchedAt: Date.parse(row.fetched_at) }])),
          nseCloses,
        },
      };
    },
    async closesOn(on) {
      const reply = await write.from("mn_closes").select("symbol, source").eq("day", on);
      if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
      const rows = z.array(z.object({ symbol: z.string(), source: z.enum(PRICE_SOURCES) })).safeParse(reply.data);
      return rows.success ? { ok: true, value: new Map(rows.data.map((row) => [row.symbol, row.source])) } : { ok: false, error: "Supabase returned closes in an unexpected shape." };
    },
    async saveSymbols(symbols, at) {
      const rows = symbols.map((each) => ({ symbol: each.symbol, isin: each.isin, name: each.name, kind: each.kind, series: each.series, listed: true, refreshed_at: iso(at) }));
      const saved = await inBatches(rows, (batch) => write.from("mn_symbols").upsert(batch, { onConflict: "symbol" }));
      if (!saved.ok) return saved;
      return wrote(await write.from("mn_symbols").update({ listed: false }).lt("refreshed_at", iso(at)).eq("listed", true));
    },
    saveCloses: (rows, at) =>
      inBatches(
        rows.map((row) => ({ symbol: row.symbol, day: row.day, close_paise: row.closePaise, source: row.source, fetched_at: iso(at) })),
        (batch) => write.from("mn_closes").upsert(batch, { onConflict: "symbol,day" }),
      ),
    saveQuotes: (rows, at) =>
      inBatches(
        rows.map((row) => ({ symbol: row.symbol, price_paise: row.pricePaise, prev_close_paise: row.prevClosePaise, market_at: iso(row.marketAt), source: "yahoo", fetched_at: iso(at) })),
        (batch) => write.from("mn_quotes").upsert(batch, { onConflict: "symbol" }),
      ),
    saveMarketDay: async (on, open, at) => wrote(await write.from("mn_market_days").upsert({ day: on, open, fetched_at: iso(at) }, { onConflict: "day" })),
    async finishRun(record) {
      const changes = {
        last_run_at: iso(record.at),
        last_run: record.summary,
        last_error: record.error === null ? null : record.error.slice(0, 2000),
        ...(record.ok ? { last_ok_at: iso(record.at) } : {}),
        ...(record.symbolsAt === null ? {} : { symbols_at: iso(record.symbolsAt) }),
      };
      return wrote(await write.from("mn_price_state").update(changes).eq("id", 1));
    },
  };
}

function noPriceStore(): PriceStore {
  const refused = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    // Let the run through, so its first read says the key is missing rather than "busy".
    acquireLease: async () => true,
    releaseLease: async () => {},
    inputs: refused,
    closesOn: refused,
    saveSymbols: refused,
    saveCloses: refused,
    saveQuotes: refused,
    saveMarketDay: refused,
    finishRun: refused,
  };
}
