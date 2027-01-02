import { istDay } from "@/lib/date";
import type { FetchFn } from "@/lib/probe/run";
import type { PriceStore } from "./price-store";
import { closeBefore, parseYahooChart, YAHOO_USER_AGENT, yahooChartUrl } from "./yahoo";

/*
 * A price for a symbol right after its first trade is logged (docs/MONEY.md,
 * round 2), so a new holding never shows without one until the next run:
 * Yahoo's latest price, as the run keeps it. Best effort: on any failure the
 * schedule fills it in within 15 minutes.
 */

export async function priceNow(symbol: string, deps: { store: PriceStore; fetchFn: FetchFn; now: number }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const reply = await deps.fetchFn(yahooChartUrl(symbol), { headers: { "user-agent": YAHOO_USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!reply.ok) return { ok: false, error: `Yahoo answered ${reply.status}.` };
    const parsed = parseYahooChart(await reply.json());
    if (!parsed.ok) return parsed;
    const { chart } = parsed;
    return await deps.store.saveQuotes([{ symbol, pricePaise: chart.pricePaise, prevClosePaise: closeBefore(chart, istDay(chart.marketAt)), marketAt: chart.marketAt }], deps.now);
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
