import { EQUITY_LIST_URL } from "@/lib/money/invest/nse";
import { parseYahooChart, YAHOO_USER_AGENT, yahooChartUrl } from "@/lib/money/invest/yahoo";
import { fetchWithTimeout, readJson, type FetchFn, type ProbeOutcome } from "./run";

/**
 * Can this server reach Investments' price sources? NSE's archives (the
 * symbol list stands in for the daily files, on the same host) and Yahoo's
 * chart for RELIANCE. Both must answer for "ok".
 */
export async function probePriceSources(fetchFn: FetchFn = fetch): Promise<ProbeOutcome> {
  const headers = { "user-agent": YAHOO_USER_AGENT };
  const [nse, yahoo] = await Promise.all([
    fetchWithTimeout(fetchFn, EQUITY_LIST_URL, { headers }).catch((error: unknown) => error),
    fetchWithTimeout(fetchFn, yahooChartUrl("RELIANCE"), { headers }).catch((error: unknown) => error),
  ]);
  const nseStatus = nse instanceof Response ? nse.status : null;
  const yahooStatus = yahoo instanceof Response ? yahoo.status : null;
  const chart = yahoo instanceof Response && yahoo.ok ? parseYahooChart(await readJson(yahoo)) : null;
  const details = {
    nse: nseStatus ?? (nse instanceof Error ? nse.message : "no answer"),
    yahoo: yahooStatus ?? (yahoo instanceof Error ? yahoo.message : "no answer"),
    ...(chart?.ok ? { reliancePaise: chart.chart.pricePaise, relianceAt: new Date(chart.chart.marketAt).toISOString() } : {}),
  };
  const ok = nseStatus === 200 && chart?.ok === true;
  const message = ok
    ? "NSE's archives and Yahoo's chart both answer."
    : `NSE answered ${details.nse}; Yahoo answered ${details.yahoo}${chart && !chart.ok ? ` (${chart.error})` : ""}.`;
  return { ok, verdict: ok ? "prices_reachable" : "prices_blocked", message, httpStatus: ok ? 200 : (yahooStatus ?? nseStatus), details };
}
