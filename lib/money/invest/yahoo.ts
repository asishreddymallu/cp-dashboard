import { z } from "zod";
import { istDay } from "@/lib/date";
import { pricePaise } from "./nse";

/*
 * Yahoo's chart endpoint (docs/MONEY.md, round 2): the price during market
 * hours, the close until NSE's file is out, and the fallback when it isn't.
 * It's unofficial and undocumented, so it can change or refuse without
 * notice: Kernel asks one symbol at a time, at most every 15 minutes, with
 * its own user agent, and stops a run at the first 429. Tested from Vercel's
 * Mumbai region on 2 Jan 2027: 40 symbols back to back all answered.
 */

export const YAHOO_USER_AGENT = "Kernel/1.0 (personal portfolio tracker)";

/** NSE's symbol as Yahoo names it: "RELIANCE.NS", "M%26M.NS". */
export function yahooChartUrl(symbol: string): string {
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(`${symbol}.NS`)}?range=5d&interval=1d`;
}

const finite = z.number().finite();
const chartShape = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({
            regularMarketPrice: finite,
            regularMarketTime: finite,
            currentTradingPeriod: z.object({ regular: z.object({ start: finite, end: finite }) }).optional(),
          }),
          timestamp: z.array(finite).optional(),
          indicators: z.object({ quote: z.array(z.object({ close: z.array(finite.nullable()).optional() })) }),
        }),
      )
      .nullable(),
    error: z.object({ code: z.string().optional(), description: z.string().optional() }).nullable().optional(),
  }),
});

export interface YahooChart {
  pricePaise: number;
  /** When the market traded at that price (ms). */
  marketAt: number;
  /** Each session's close, by India-time day, oldest first. */
  closes: { day: string; closePaise: number }[];
  /** The India-time day of the session Yahoo's market period belongs to: today's when the market opens today. */
  sessionDay: string | null;
}

/** The chart's reply, or why it can't be used. */
export function parseYahooChart(body: unknown): { ok: true; chart: YahooChart } | { ok: false; error: string } {
  const parsed = chartShape.safeParse(body);
  if (!parsed.success) return { ok: false, error: "Yahoo's reply wasn't in the shape Kernel reads." };
  const result = parsed.data.chart.result?.[0];
  if (!result) return { ok: false, error: parsed.data.chart.error?.description ?? "Yahoo had no chart for it." };
  const price = pricePaise(String(result.meta.regularMarketPrice));
  if (price === null) return { ok: false, error: "Yahoo's price wasn't a price." };
  const stamps = result.timestamp ?? [];
  const values = result.indicators.quote[0]?.close ?? [];
  const closes = stamps.flatMap((stamp, index) => {
    const value = values[index];
    const paise = value === null || value === undefined ? null : pricePaise(String(value));
    return paise === null ? [] : [{ day: istDay(stamp * 1000), closePaise: paise }];
  });
  const period = result.meta.currentTradingPeriod?.regular;
  return {
    ok: true,
    chart: {
      pricePaise: price,
      marketAt: result.meta.regularMarketTime * 1000,
      closes,
      sessionDay: period ? istDay(period.start * 1000) : null,
    },
  };
}

/** The close before `day`: what today's change is measured from. */
export function closeBefore(chart: YahooChart, day: string): number | null {
  const earlier = chart.closes.filter((close) => close.day < day);
  return earlier.at(-1)?.closePaise ?? null;
}
