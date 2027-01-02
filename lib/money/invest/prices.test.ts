import { describe, expect, it } from "vitest";
import { istDayAt, MINUTE_MS } from "@/lib/date";
import type { Close, Quote } from "./model";
import { currentPrices, priceHealth, STALE_AFTER_MS } from "./prices";

const close = (symbol: string, day: string, closePaise: number, source: Close["source"] = "nse"): Close => ({ symbol, day, closePaise, source });
const quote = (symbol: string, at: number, pricePaise: number, prevClosePaise: number | null): Quote => ({
  symbol,
  pricePaise,
  prevClosePaise,
  marketAt: at,
  source: "yahoo",
  fetchedAt: at,
});

describe("currentPrices", () => {
  it("takes today's quote over yesterday's close, measuring the change from that close", () => {
    const at = istDayAt("2027-01-05", 11, 30);
    const prices = currentPrices([close("RELIANCE", "2027-01-01", 123070), close("RELIANCE", "2027-01-04", 124000)], [quote("RELIANCE", at, 125000, null)]);
    expect(prices.get("RELIANCE")).toEqual({ symbol: "RELIANCE", pricePaise: 125000, prevClosePaise: 124000, day: "2027-01-05", at, source: "yahoo" });
  });

  it("uses the quote's own previous close when Yahoo gave one", () => {
    const at = istDayAt("2027-01-05", 11, 30);
    expect(currentPrices([], [quote("TCS", at, 250000, 249000)]).get("TCS")?.prevClosePaise).toBe(249000);
  });

  it("takes the day's official close over a quote from the same day", () => {
    const prices = currentPrices(
      [close("RELIANCE", "2027-01-04", 124000), close("RELIANCE", "2027-01-05", 125500)],
      [quote("RELIANCE", istDayAt("2027-01-05", 15, 29), 125600, 124000)],
    );
    expect(prices.get("RELIANCE")).toEqual({ symbol: "RELIANCE", pricePaise: 125500, prevClosePaise: 124000, day: "2027-01-05", at: null, source: "nse" });
  });

  it("gives a first close no previous one, and keeps symbols apart", () => {
    const prices = currentPrices([close("TCS", "2027-01-04", 250600, "yahoo"), close("NIFTYBEES", "2027-01-04", 28926)], []);
    expect(prices.get("TCS")).toMatchObject({ pricePaise: 250600, prevClosePaise: null, source: "yahoo" });
    expect(prices.get("NIFTYBEES")?.pricePaise).toBe(28926);
    expect(prices.size).toBe(2);
  });
});

describe("priceHealth", () => {
  const now = istDayAt("2027-01-05", 12, 0);

  it("is fine when a run went through in the last 45 minutes", () => {
    expect(priceHealth({ lastRunAt: now - 5 * MINUTE_MS, lastOkAt: now - 5 * MINUTE_MS, lastError: null, symbolsAt: null }, now)).toEqual({ kind: "ok" });
  });

  it("says no run has gone through yet", () => {
    expect(priceHealth({ lastRunAt: null, lastOkAt: null, lastError: null, symbolsAt: null }, now)).toEqual({ kind: "never", error: null });
  });

  it("is stale when no run has gone through for over 45 minutes", () => {
    const lastOkAt = now - STALE_AFTER_MS - MINUTE_MS;
    expect(priceHealth({ lastRunAt: lastOkAt, lastOkAt, lastError: null, symbolsAt: null }, now)).toEqual({ kind: "stale", lastOkAt, error: null });
  });

  it("is stale at once when the last run failed, with its error", () => {
    const state = { lastRunAt: now - MINUTE_MS, lastOkAt: now - 16 * MINUTE_MS, lastError: "Yahoo answered 429.", symbolsAt: null };
    expect(priceHealth(state, now)).toEqual({ kind: "stale", lastOkAt: now - 16 * MINUTE_MS, error: "Yahoo answered 429." });
  });

  it("forgets an old error once a run goes through", () => {
    const state = { lastRunAt: now - MINUTE_MS, lastOkAt: now - MINUTE_MS, lastError: "Yahoo answered 429.", symbolsAt: null };
    expect(priceHealth(state, now)).toEqual({ kind: "ok" });
  });
});
