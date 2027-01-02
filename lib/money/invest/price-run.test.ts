import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DAY_MS, istDayAt } from "@/lib/date";
import type { MarketDay, PriceSource, SymbolInfo, Trade } from "./model";
import { runPrices, type PriceRunDeps } from "./price-run";
import type { CloseRow, PriceStore, QuoteRow, RunInputs, RunRecord } from "./price-store";

const UDIFF_HEADER = "TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric";
const udiffRow = (symbol: string, close: string) => `2027-01-05,2027-01-05,CM,NSE,STK,1,INE002A01018,${symbol},EQ,,,,,${symbol} LTD,1,1,1,${close},${close}`;
const bhavZip = (rows: string[]) => zipSync({ "bhav.csv": strToU8([UDIFF_HEADER, ...rows].join("\n")) });
const EQUITY_HEADER = "SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE";
const ETF_HEADER = "Symbol,Underlying Asset,SecurityName,DateofListing,MarketLot,ISINNumber,FaceValue,ETF Underlying,Underlying Key";
const equityList = (count: number) => [EQUITY_HEADER, ...Array.from({ length: count }, (_, index) => `S${index},Company ${index},EQ,01-JAN-2000,1,1,INE000A0100${index % 10},1`)].join("\n");
const etfList = (count: number) => [ETF_HEADER, ...Array.from({ length: count }, (_, index) => `E${index},Index ${index},ETF${index},01-Jan-10,1,INF000A0100${index % 10},1,EQUITY,x`)].join("\n");
const yahoo = (price: number, marketAt: number, closes: [number, number][]) => ({
  chart: {
    result: [
      {
        meta: { regularMarketPrice: price, regularMarketTime: marketAt / 1000 },
        timestamp: closes.map(([at]) => at / 1000),
        indicators: { quote: [{ close: closes.map(([, close]) => close) }] },
      },
    ],
    error: null,
  },
});

const buy = (symbol: string, day: string, createdAt = 0): Trade => ({
  id: `${symbol}-${day}`,
  day,
  symbol,
  side: "buy",
  quantity: 10,
  pricePaise: 100000,
  chargesPaise: 0,
  note: null,
  loanId: null,
  createdAt,
});

interface Fake extends PriceStore {
  saved: { symbols: SymbolInfo[]; closes: CloseRow[]; quotes: QuoteRow[]; marketDays: { day: string; open: boolean }[]; runs: RunRecord[]; leases: number };
}

function fakeStore(inputs: Partial<RunInputs> = {}, closedToday: Map<string, PriceSource> = new Map(), lease = true): Fake {
  const saved: Fake["saved"] = { symbols: [], closes: [], quotes: [], marketDays: [], runs: [], leases: 0 };
  return {
    saved,
    acquireLease: async () => {
      saved.leases += lease ? 1 : 0;
      return lease;
    },
    releaseLease: async () => {
      saved.leases -= 1;
    },
    inputs: async () => ({ ok: true, value: { symbolsAt: Date.now(), trades: [], actions: [], marketDays: new Map(), nseCloses: new Map(), ...inputs } }),
    closesOn: async () => ({ ok: true, value: closedToday }),
    saveSymbols: async (symbols) => {
      saved.symbols.push(...symbols);
      return { ok: true };
    },
    saveCloses: async (rows) => {
      saved.closes.push(...rows);
      return { ok: true };
    },
    saveQuotes: async (rows) => {
      saved.quotes.push(...rows);
      return { ok: true };
    },
    saveMarketDay: async (day, open) => {
      saved.marketDays.push({ day, open });
      return { ok: true };
    },
    finishRun: async (record) => {
      saved.runs.push(record);
      return { ok: true };
    },
  };
}

/** A fetch that answers by URL from `routes`, 404 otherwise, recording what was asked. */
function fakeFetch(routes: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetchFn = async (url: string) => {
    asked.push(url);
    const match = Object.keys(routes).find((part) => url.includes(part));
    return match ? (routes[match] as () => Response)() : new Response("not found", { status: 404 });
  };
  return { fetchFn, asked };
}

const deps = (store: PriceStore, fetchFn: PriceRunDeps["fetchFn"], now: number): PriceRunDeps => ({ store, fetchFn, now, pause: async () => {} });
const json = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });

describe("runPrices", () => {
  it("answers busy, touching nothing, when another run holds the lease", async () => {
    const store = fakeStore({}, new Map(), false);
    const { fetchFn, asked } = fakeFetch({});
    expect(await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 11, 7)))).toEqual({ status: "busy" });
    expect(asked).toEqual([]);
  });

  it("reads NSE's symbol lists on the first run, at night with nothing held, so trades can be logged at once", async () => {
    const store = fakeStore({ symbolsAt: null });
    const { fetchFn } = fakeFetch({ "EQUITY_L.csv": () => new Response(equityList(1200)), "eq_etfseclist.csv": () => new Response(etfList(60)) });
    const now = istDayAt("2027-01-09", 2, 7);
    const run = await runPrices(deps(store, fetchFn, now));
    expect(run).toEqual({ status: "done", ok: true, steps: { symbols: { equities: 1200, etfs: 60 } } });
    expect(store.saved.symbols).toHaveLength(1260);
    expect(store.saved.runs).toEqual([{ at: now, ok: true, error: null, summary: { symbols: { equities: 1200, etfs: 60 } }, symbolsAt: now }]);
    expect(store.saved.leases).toBe(0);
  });

  it("keeps the old lists when NSE's answer isn't a list, and says so", async () => {
    const store = fakeStore({ symbolsAt: null });
    const { fetchFn } = fakeFetch({ "EQUITY_L.csv": () => new Response("<html>"), "eq_etfseclist.csv": () => new Response(etfList(60)) });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-09", 2, 7)));
    expect(run).toMatchObject({ status: "done", ok: false, error: "symbols: NSE's lists had only 0 stocks and 60 ETFs: not saved." });
    expect(store.saved.symbols).toEqual([]);
    expect(store.saved.runs[0]).toMatchObject({ ok: false, symbolsAt: null });
  });

  it("fetches each holding's price during market hours, from the close before its day", async () => {
    const now = istDayAt("2027-01-05", 11, 7);
    const marketAt = istDayAt("2027-01-05", 11, 5);
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: now }]]) });
    const { fetchFn } = fakeFetch({ "RELIANCE.NS": json(yahoo(1250.5, marketAt, [[istDayAt("2027-01-04", 9, 15), 1240], [istDayAt("2027-01-05", 9, 15), 1250.5]])) });
    const run = await runPrices(deps(store, fetchFn, now));
    expect(run).toMatchObject({ status: "done", ok: true, steps: { quotes: { prices: 1 } } });
    expect(store.saved.quotes).toEqual([{ symbol: "RELIANCE", pricePaise: 125050, prevClosePaise: 124000, marketAt }]);
  });

  it("stops asking Yahoo at a 429 and reports it", async () => {
    const store = fakeStore({ trades: [buy("A", "2027-01-05"), buy("B", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]) });
    const { fetchFn, asked } = fakeFetch({ "A.NS": () => new Response("Too Many Requests", { status: 429 }) });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 11, 7)));
    expect(run).toMatchObject({ ok: false, error: "quotes: Yahoo answered 429 (too many requests): stopped for this run." });
    expect(asked.filter((url) => url.includes("yahoo"))).toHaveLength(1);
  });

  it("keeps Yahoo's close after the market shuts, until NSE's is out", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]) });
    const closeAt = istDayAt("2027-01-05", 9, 15);
    const { fetchFn } = fakeFetch({ "RELIANCE.NS": json(yahoo(1255, istDayAt("2027-01-05", 15, 40), [[closeAt, 1255]])) });
    await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 15, 52)));
    expect(store.saved.closes).toEqual([{ symbol: "RELIANCE", day: "2027-01-05", closePaise: 125500, source: "yahoo" }]);
  });

  it("reads NSE's file for the day from 16:30, recording the market open", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]) });
    const { fetchFn } = fakeFetch({ "20270105_F_0000": () => new Response(bhavZip([udiffRow("RELIANCE", "1256.40"), udiffRow("TCS", "2500")])) });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 16, 37)));
    expect(run).toMatchObject({ ok: true, steps: { official: { closes: 1 } } });
    expect(store.saved.closes).toEqual([{ symbol: "RELIANCE", day: "2027-01-05", closePaise: 125640, source: "nse" }]);
    expect(store.saved.marketDays).toEqual([{ day: "2027-01-05", open: true }]);
  });

  it("waits for NSE's file without an error, and records the day shut only late with no close from Yahoo", async () => {
    const history = new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]);
    const early = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: history });
    expect(await runPrices(deps(early, fakeFetch({}).fetchFn, istDayAt("2027-01-05", 16, 37)))).toMatchObject({ ok: true, steps: { official: { waiting: true } } });
    expect(early.saved.marketDays).toEqual([]);
    const late = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: history });
    expect(await runPrices(deps(late, fakeFetch({}).fetchFn, istDayAt("2027-01-05", 23, 7)))).toMatchObject({ ok: true, steps: { official: { shut: true } } });
    expect(late.saved.marketDays).toEqual([{ day: "2027-01-05", open: false }]);
  });

  it("fills in earlier days' closes, a shut day recorded as shut", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-04", 0)] });
    const { fetchFn } = fakeFetch({ "20270104_F_0000": () => new Response(bhavZip([udiffRow("RELIANCE", "1240")])) });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-06", 2, 7)));
    expect(run).toMatchObject({ ok: true, steps: { history: { days: 1, shut: 1 } } });
    expect(store.saved.marketDays).toEqual([
      { day: "2027-01-05", open: false },
      { day: "2027-01-04", open: true },
    ]);
    expect(store.saved.closes).toEqual([{ symbol: "RELIANCE", day: "2027-01-04", closePaise: 124000, source: "nse" }]);
  });

  it("passes over an earlier day that fails, reads the older ones, and keeps today's prices fresh", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-01", 0)] });
    const { fetchFn } = fakeFetch({
      "20270105_F_0000": () => new Response("busy", { status: 503 }),
      "20270101_F_0000": () => new Response(bhavZip([udiffRow("RELIANCE", "1230.70")])),
    });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-06", 2, 7)));
    expect(run).toMatchObject({ ok: false, error: "history: NSE answered 503 for 2027-01-05.", steps: { history: { days: 1, shut: 1 } } });
    expect(store.saved.closes).toEqual([{ symbol: "RELIANCE", day: "2027-01-01", closePaise: 123070, source: "nse" }]);
    // The run still counts as going through: only an earlier day failed.
    expect(store.saved.runs[0]).toMatchObject({ ok: true, error: "history: NSE answered 503 for 2027-01-05." });
  });

  it("leaves the rest of the history for the next run after two failures in a row", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2026-12-28", 0)] });
    const { fetchFn, asked } = fakeFetch({ "nsearchives": () => new Response("busy", { status: 503 }) });
    await runPrices(deps(store, fetchFn, istDayAt("2027-01-06", 2, 7)));
    expect(asked).toHaveLength(2);
    expect(store.saved.runs[0]?.ok).toBe(true);
  });

  it("counts a failed step for today's prices as a failed run", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]) });
    const { fetchFn } = fakeFetch({ "20270105_F_0000": () => new Response("busy", { status: 503 }) });
    await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 16, 37)));
    expect(store.saved.runs[0]).toMatchObject({ ok: false, error: "official: NSE answered 503 for 2027-01-05." });
  });

  it("refuses a file far larger than a day's prices, without unzipping it", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-05")], marketDays: new Map([["2027-01-04", { day: "2027-01-04", open: true, fetchedAt: 1 }]]) });
    const { fetchFn } = fakeFetch({ "20270105_F_0000": () => new Response("x", { headers: { "content-length": "50000000" } }) });
    const run = await runPrices(deps(store, fetchFn, istDayAt("2027-01-05", 16, 37)));
    expect(run).toMatchObject({ ok: false, error: "official: NSE's file for 2027-01-05 was far larger than a day's prices." });
    expect(store.saved.closes).toEqual([]);
  });

  it("asks every source not to redirect", async () => {
    const inits: (RequestInit | undefined)[] = [];
    const store = fakeStore({ symbolsAt: null });
    const fetchFn = async (_url: string, init?: RequestInit) => {
      inits.push(init);
      return new Response("", { status: 404 });
    };
    await runPrices(deps(store, fetchFn, istDayAt("2027-01-09", 2, 7)));
    expect(inits.length).toBeGreaterThan(0);
    expect(inits.every((init) => init?.redirect === "error")).toBe(true);
  });

  it("says why when it can't read what it needs, still recording the run", async () => {
    const store = { ...fakeStore(), inputs: async () => ({ ok: false as const, error: "permission denied" }) };
    const run = await runPrices(deps(store, fakeFetch({}).fetchFn, istDayAt("2027-01-05", 11, 7)));
    expect(run).toEqual({ status: "done", ok: false, error: "inputs: permission denied", steps: { inputs: { error: "permission denied" } } });
  });

  it("reads nothing for prices at the weekend with the lists fresh", async () => {
    const store = fakeStore({ trades: [buy("RELIANCE", "2027-01-08")], symbolsAt: istDayAt("2027-01-09", 2, 7) - DAY_MS, marketDays: new Map<string, MarketDay>([["2027-01-08", { day: "2027-01-08", open: true, fetchedAt: 1 }]]), nseCloses: new Map([["RELIANCE", new Set(["2027-01-08"])]]) });
    const { fetchFn, asked } = fakeFetch({});
    expect(await runPrices(deps(store, fetchFn, istDayAt("2027-01-09", 11, 7)))).toEqual({ status: "done", ok: true, steps: {} });
    expect(asked).toEqual([]);
  });
});
