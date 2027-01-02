import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import { readAll } from "@/lib/supabase/read-all";
import { NO_SECRET_KEY, answer, first, type Found, type Written } from "@/lib/supabase/written";
import { ACTION_KINDS, SIDES, SYMBOL_KINDS, type ActionKind, type CorporateAction, type Side, type SymbolInfo, type Trade } from "./model";

/*
 * Investments' writes (mn_trades, mn_corporate_actions, mn_dividends), made
 * with the secret key after the owner check (lib/money/invest/change.ts),
 * and the reads a change makes first.
 */

export interface TradeRow {
  id: string;
  day: string;
  symbol: string;
  side: Side;
  quantity: number;
  price_paise: number;
  charges_paise: number;
  note: string | null;
  loan_id: string | null;
  updated_at: string;
  /** Only when Undo puts a deleted trade back: it keeps its place among the day's. */
  created_at?: string;
}

export interface ActionRow {
  id: string;
  symbol: string;
  day: string;
  kind: ActionKind;
  per_held: number;
  new_shares: number;
  note: string | null;
  updated_at: string;
}

export interface DividendRow {
  id: string;
  symbol: string;
  day: string;
  amount_paise: number;
  note: string | null;
  updated_at: string;
}

/** The trades and actions a change checks the holdings against. */
export interface History {
  trades: Trade[];
  actions: CorporateAction[];
}

export interface InvestWrites {
  /** NSE's symbols whose symbol starts with, or whose name holds, `query`: at most `limit`. */
  searchSymbols(query: string, limit: number): Promise<Found<{ rows: SymbolInfo[] }>>;
  /** The symbol as NSE lists it, or null. */
  symbol(symbol: string): Promise<Found<{ info: SymbolInfo | null }>>;
  history(): Promise<Found<History>>;
  /** A family-loan movement's kind and purpose, or null when it isn't there. */
  loanMove(id: string): Promise<Found<{ move: { kind: string; purpose: string | null } | null }>>;
  upsertTrade(row: TradeRow): Promise<Written>;
  deleteTrade(id: string): Promise<Written>;
  upsertAction(row: ActionRow): Promise<Written>;
  deleteAction(id: string): Promise<Written>;
  upsertDividend(row: DividendRow): Promise<Written>;
  deleteDividend(id: string): Promise<Written>;
}

type Reply = { data: unknown; error: { message?: string } | null; status: number };
const refusedRead = (reply: Reply): { ok: false; error: string } | null =>
  reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : null;

export const symbolRow = z.object({
  symbol: z.string(),
  isin: z.string().nullable(),
  name: z.string(),
  kind: z.enum(SYMBOL_KINDS),
  series: z.string().nullable(),
  listed: z.boolean(),
});
const SYMBOL_COLUMNS = "symbol, isin, name, kind, series, listed";
const tradeRow = z.object({
  id: z.string(),
  day: z.string(),
  symbol: z.string(),
  side: z.enum(SIDES),
  quantity: z.number().int(),
  price_paise: z.number().int(),
  charges_paise: z.number().int(),
  loan_id: z.string().nullable(),
  created_at: z.string(),
});
const actionRow = z.object({ id: z.string(), symbol: z.string(), day: z.string(), kind: z.enum(ACTION_KINDS), per_held: z.number().int(), new_shares: z.number().int() });

const asSymbol = (row: z.infer<typeof symbolRow>): SymbolInfo => ({ ...row });
/** Characters PostgREST's filter syntax or LIKE gives a meaning to: dropped from a search. */
const FILTER_CHARACTERS = /[,()*%_\\:"']/g;

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabaseInvestWrites(write: SupabaseClient | null): InvestWrites {
  if (!write) return noInvestWrites();
  return {
    async searchSymbols(query, limit) {
      const words = query.replace(FILTER_CHARACTERS, " ").trim();
      if (words === "") return { ok: true, rows: [] };
      const reply = await write
        .from("mn_symbols")
        .select(SYMBOL_COLUMNS)
        .or(`symbol.ilike.${words.toUpperCase()}*,name.ilike.*${words}*`)
        .eq("listed", true)
        .order("symbol")
        .limit(limit);
      const refused = refusedRead(reply);
      if (refused) return refused;
      const rows = z.array(symbolRow).safeParse(reply.data);
      return rows.success ? { ok: true, rows: rows.data.map(asSymbol) } : { ok: false, error: "Supabase returned symbols in an unexpected shape." };
    },
    async symbol(symbol) {
      const reply = await write.from("mn_symbols").select(SYMBOL_COLUMNS).eq("symbol", symbol).maybeSingle();
      const refused = refusedRead(reply);
      if (refused) return refused;
      const row = symbolRow.nullable().safeParse(reply.data);
      return row.success ? { ok: true, info: row.data ? asSymbol(row.data) : null } : { ok: false, error: "Supabase returned a symbol in an unexpected shape." };
    },
    async history() {
      const [trades, actions] = await Promise.all([
        readAll((from, to) => write.from("mn_trades").select("id, day, symbol, side, quantity, price_paise, charges_paise, loan_id, created_at").order("day").order("id").range(from, to)),
        readAll((from, to) => write.from("mn_corporate_actions").select("id, symbol, day, kind, per_held, new_shares").order("day").order("id").range(from, to)),
      ]);
      const refused = refusedRead(trades) ?? refusedRead(actions);
      if (refused) return refused;
      const tradeRows = z.array(tradeRow).safeParse(trades.data);
      const actionRows = z.array(actionRow).safeParse(actions.data);
      if (!tradeRows.success || !actionRows.success) return { ok: false, error: "Supabase returned trades in an unexpected shape." };
      return {
        ok: true,
        trades: tradeRows.data.map((row) => ({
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
        actions: actionRows.data.map((row) => ({ id: row.id, symbol: row.symbol, day: row.day, kind: row.kind, perHeld: row.per_held, newShares: row.new_shares, note: null })),
      };
    },
    async loanMove(id) {
      const reply = await write.from("mn_family_loan").select("kind, purpose").eq("id", id).maybeSingle();
      return refusedRead(reply) ?? { ok: true, move: (reply.data as { kind: string; purpose: string | null } | null) ?? null };
    },
    upsertTrade: async (row) => answer(await write.from("mn_trades").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteTrade: async (id) => first(await write.from("mn_trades").delete().eq("id", id).select("id")),
    upsertAction: async (row) => answer(await write.from("mn_corporate_actions").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteAction: async (id) => first(await write.from("mn_corporate_actions").delete().eq("id", id).select("id")),
    upsertDividend: async (row) => answer(await write.from("mn_dividends").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteDividend: async (id) => first(await write.from("mn_dividends").delete().eq("id", id).select("id")),
  };
}

function noInvestWrites(): InvestWrites {
  const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
  const unread = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    searchSymbols: unread,
    symbol: unread,
    history: unread,
    loanMove: unread,
    upsertTrade: none,
    deleteTrade: none,
    upsertAction: none,
    deleteAction: none,
    upsertDividend: none,
    deleteDividend: none,
  };
}
