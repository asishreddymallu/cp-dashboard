import { describe, expect, it } from "vitest";
import { istDayAt } from "@/lib/date";
import { priceNow } from "./price-now";
import type { PriceStore, QuoteRow } from "./price-store";

const NOW = istDayAt("2027-01-05", 11, 0);
const CHART = {
  chart: {
    result: [
      {
        meta: { regularMarketPrice: 1250.5, regularMarketTime: istDayAt("2027-01-05", 10, 58) / 1000 },
        timestamp: [istDayAt("2027-01-04", 9, 15) / 1000, istDayAt("2027-01-05", 9, 15) / 1000],
        indicators: { quote: [{ close: [1240, 1250.5] }] },
      },
    ],
    error: null,
  },
};

function store(saved: QuoteRow[]): PriceStore {
  return { saveQuotes: async (rows: readonly QuoteRow[]) => (saved.push(...rows), { ok: true as const }) } as unknown as PriceStore;
}

describe("priceNow", () => {
  it("saves Yahoo's latest price with the close before it", async () => {
    const saved: QuoteRow[] = [];
    const fetchFn = async () => new Response(JSON.stringify(CHART));
    expect(await priceNow("RELIANCE", { store: store(saved), fetchFn, now: NOW })).toEqual({ ok: true });
    expect(saved).toEqual([{ symbol: "RELIANCE", pricePaise: 125050, prevClosePaise: 124000, marketAt: istDayAt("2027-01-05", 10, 58) }]);
  });

  it("says why it couldn't, saving nothing", async () => {
    const saved: QuoteRow[] = [];
    expect(await priceNow("RELIANCE", { store: store(saved), fetchFn: async () => new Response("", { status: 429 }), now: NOW })).toEqual({ ok: false, error: "Yahoo answered 429." });
    expect(await priceNow("RELIANCE", { store: store(saved), fetchFn: async () => new Response("<html>"), now: NOW })).toMatchObject({ ok: false });
    expect(await priceNow("RELIANCE", { store: store(saved), fetchFn: () => Promise.reject(new Error("fetch failed")), now: NOW })).toEqual({ ok: false, error: "fetch failed" });
    expect(saved).toEqual([]);
  });
});
