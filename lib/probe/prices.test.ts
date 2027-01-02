import { describe, expect, it } from "vitest";
import { probePriceSources } from "./prices";

const CHART = {
  chart: {
    result: [{ meta: { regularMarketPrice: 1230.7, regularMarketTime: 1798798170 }, timestamp: [], indicators: { quote: [{ close: [] }] } }],
    error: null,
  },
};

function fetchWith(nse: () => Response | Promise<Response>, yahoo: () => Response | Promise<Response>) {
  const asked: { url: string; agent: string | null }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    asked.push({ url, agent: new Headers(init?.headers).get("user-agent") });
    return url.includes("nsearchives") ? nse() : yahoo();
  };
  return { fetchFn, asked };
}

describe("probePriceSources", () => {
  it("passes when NSE's archives and Yahoo's chart both answer, with RELIANCE's price", async () => {
    const { fetchFn, asked } = fetchWith(() => new Response("SYMBOL\n"), () => new Response(JSON.stringify(CHART)));
    expect(await probePriceSources(fetchFn)).toEqual({
      ok: true,
      verdict: "prices_reachable",
      message: "NSE's archives and Yahoo's chart both answer.",
      httpStatus: 200,
      details: { nse: 200, yahoo: 200, reliancePaise: 123070, relianceAt: "2027-01-01T10:09:30.000Z" },
    });
    expect(asked.every((request) => request.agent?.startsWith("Kernel/1.0"))).toBe(true);
  });

  it("fails, naming each answer, when NSE refuses", async () => {
    const { fetchFn } = fetchWith(() => new Response("Access Denied", { status: 403 }), () => new Response(JSON.stringify(CHART)));
    expect(await probePriceSources(fetchFn)).toMatchObject({ ok: false, verdict: "prices_blocked", message: "NSE answered 403; Yahoo answered 200.", httpStatus: 200 });
  });

  it("fails when Yahoo is rate-limited or can't be reached", async () => {
    const limited = fetchWith(() => new Response("SYMBOL\n"), () => new Response("Too Many Requests", { status: 429 }));
    expect(await probePriceSources(limited.fetchFn)).toMatchObject({ ok: false, httpStatus: 429, message: "NSE answered 200; Yahoo answered 429." });
    const offline = fetchWith(() => new Response("SYMBOL\n"), () => Promise.reject(new Error("fetch failed")));
    expect(await probePriceSources(offline.fetchFn)).toMatchObject({ ok: false, details: { nse: 200, yahoo: "fetch failed" } });
  });

  it("fails when Yahoo answers in a shape Kernel doesn't read", async () => {
    const { fetchFn } = fetchWith(() => new Response("SYMBOL\n"), () => new Response("<html>"));
    expect(await probePriceSources(fetchFn)).toMatchObject({ ok: false, message: "NSE answered 200; Yahoo answered 200 (Yahoo's reply wasn't in the shape Kernel reads.)." });
  });
});
