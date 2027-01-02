import { describe, expect, it } from "vitest";
import { closeBefore, parseYahooChart, yahooChartUrl } from "./yahoo";

// Yahoo's reply for RELIANCE.NS on Sat 2 Jan 2027 (range=5d, interval=1d), trimmed.
const RELIANCE = {
  chart: {
    result: [
      {
        meta: {
          currency: "INR",
          regularMarketPrice: 1230.7,
          regularMarketTime: 1798798170,
          currentTradingPeriod: { regular: { start: 1798775100, end: 1798797600 } },
        },
        timestamp: [1798429500, 1798515900, 1798602300, 1798688700, 1798775100],
        indicators: { quote: [{ close: [1230.4000244140625, 1221, 1220.699951171875, 1231, 1230.699951171875] }] },
      },
    ],
    error: null,
  },
};

describe("yahooChartUrl", () => {
  it("asks for the NSE listing, escaping the symbol", () => {
    expect(yahooChartUrl("RELIANCE")).toBe("https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d");
    expect(yahooChartUrl("M&M")).toContain("/chart/M%26M.NS?");
  });
});

describe("parseYahooChart", () => {
  it("reads the price, when it traded, the session's day and each day's close in paise", () => {
    const parsed = parseYahooChart(RELIANCE);
    expect(parsed).toEqual({
      ok: true,
      chart: {
        pricePaise: 123070,
        marketAt: 1798798170000,
        sessionDay: "2027-01-01",
        closes: [
          { day: "2026-12-28", closePaise: 123040 },
          { day: "2026-12-29", closePaise: 122100 },
          { day: "2026-12-30", closePaise: 122070 },
          { day: "2026-12-31", closePaise: 123100 },
          { day: "2027-01-01", closePaise: 123070 },
        ],
      },
    });
    expect(parsed.ok && closeBefore(parsed.chart, "2027-01-01")).toBe(123100);
    expect(parsed.ok && closeBefore(parsed.chart, "2026-12-28")).toBeNull();
  });

  it("skips a day Yahoo has no close for", () => {
    const gappy = structuredClone(RELIANCE);
    const quote = gappy.chart.result[0]?.indicators.quote[0];
    if (quote) quote.close = [1230.4, null as unknown as number, 1220.7, 1231, 1230.7];
    const parsed = parseYahooChart(gappy);
    expect(parsed.ok && parsed.chart.closes.map((close) => close.day)).toEqual(["2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("says why when Yahoo has no chart, or answers in another shape", () => {
    expect(parseYahooChart({ chart: { result: null, error: { code: "Not Found", description: "No data found, symbol may be delisted" } } })).toEqual({
      ok: false,
      error: "No data found, symbol may be delisted",
    });
    expect(parseYahooChart("Too Many Requests")).toEqual({ ok: false, error: "Yahoo's reply wasn't in the shape Kernel reads." });
  });
});
