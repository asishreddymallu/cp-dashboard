"use server";

import { after } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import type { Change } from "@/lib/change-result";
import * as invest from "@/lib/money/invest/change";
import { tradeEntryData as entryData, type TradeEntryData } from "@/lib/money/invest/entry";
import { loadPortfolio } from "@/lib/money/invest/load";
import type { SymbolInfo } from "@/lib/money/invest/model";
import { priceNow } from "@/lib/money/invest/price-now";
import { investChangeDeps, priceRunDeps } from "@/lib/money/invest/server";
import { investmentsOf } from "@/lib/money/invest/views";
import { loadLedger } from "@/lib/money/load";
import { createClient } from "@/lib/supabase/server";

/*
 * Investments' changes (Money, round 2), for quick entry's Trade tab and the
 * Investments page. Each checks the owner and validates its input
 * (lib/money/invest/change.ts); the page refreshes itself after a change.
 */

/** What the Trade tab needs when it opens: what you hold, and the family loan's investing borrowings. */
export async function tradeEntryData(): Promise<{ ok: true; data: TradeEntryData } | { ok: false; error: string }> {
  if ((await getOwnerSession()) === null) return { ok: false, error: "You're signed out. Sign in again to log a trade." };
  const supabase = await createClient();
  const [portfolio, ledger] = await Promise.all([loadPortfolio(supabase), loadLedger(supabase)]);
  if (!portfolio.ok) return { ok: false, error: `Couldn't read your investments: ${portfolio.error}` };
  if (!ledger.ok) return { ok: false, error: `Couldn't read the family loan: ${ledger.error}` };
  return { ok: true, data: entryData(investmentsOf(portfolio.data, Date.now()).holdings, ledger.data.loan) };
}

export async function searchSymbols(input: unknown): Promise<{ ok: true; rows: SymbolInfo[] } | { ok: false; error: string }> {
  return invest.searchSymbols(input, investChangeDeps());
}

/**
 * A buy or a sell. After a buy is saved, once the reply has gone (after()),
 * the symbol's price is fetched, so a new holding shows one before the next run.
 */
export async function saveTrade(input: unknown): Promise<Change> {
  const saved = await invest.saveTrade(input, investChangeDeps());
  const trade = input as { symbol?: unknown; side?: unknown };
  if (saved.ok && trade.side === "buy") {
    const symbol = String(trade.symbol ?? "").trim().toUpperCase();
    after(async () => {
      const priced = await priceNow(symbol, priceRunDeps());
      if (!priced.ok) console.error(`[investments] no price yet for ${symbol}:`, priced.error);
    });
  }
  return saved;
}

export async function deleteTrade(input: unknown): Promise<Change> {
  return invest.deleteTrade(input, investChangeDeps());
}

export async function saveAction(input: unknown): Promise<Change> {
  return invest.saveAction(input, investChangeDeps());
}

export async function deleteAction(input: unknown): Promise<Change> {
  return invest.deleteAction(input, investChangeDeps());
}

export async function saveDividend(input: unknown): Promise<Change> {
  return invest.saveDividend(input, investChangeDeps());
}

export async function deleteDividend(input: unknown): Promise<Change> {
  return invest.deleteDividend(input, investChangeDeps());
}
