import { describe, expect, test } from "vitest";
import { fakeFetch, requestHeaders } from "@/test/fake-fetch";
import { fetchWithTimeout, PROBE_USER_AGENT, readJson, runProbe } from "./run";

describe("runProbe", () => {
  test("wraps the outcome with probe name, region, timing and empty details", async () => {
    // Arrange
    const ticks = [1_000, 1_250];
    const now = () => ticks.shift() ?? 0;
    const check = async () => ({ ok: true, verdict: "ok", message: "fine", httpStatus: 200 });

    // Act
    const result = await runProbe("cf-api", check, { now, env: { VERCEL_REGION: "bom1" } });

    // Assert
    expect(result).toEqual({
      probe: "cf-api",
      ok: true,
      verdict: "ok",
      message: "fine",
      httpStatus: 200,
      details: {},
      region: "bom1",
      durationMs: 250,
      checkedAt: new Date(1_000).toISOString(),
    });
  });

  test("reports the region as local outside Vercel", async () => {
    const check = async () => ({ ok: true, verdict: "ok", message: "", httpStatus: 200 });

    const result = await runProbe("x", check, { env: {} });

    expect(result.region).toBe("local");
  });

  test("reports a timeout when a request hits its deadline", async () => {
    const check = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };

    const result = await runProbe("x", check, { env: {} });

    expect(result).toMatchObject({ ok: false, verdict: "timeout", httpStatus: null });
  });

  test("reports any other thrown error as a network error with its message", async () => {
    const check = async () => {
      throw new TypeError("fetch failed");
    };

    const result = await runProbe("x", check, { env: {} });

    expect(result).toMatchObject({
      ok: false,
      verdict: "network_error",
      message: "fetch failed",
      httpStatus: null,
    });
  });
});

describe("fetchWithTimeout", () => {
  test("sends the honest user agent, keeps method, body and headers, and skips caches", async () => {
    // Arrange
    const fetchFn = fakeFetch(() => new Response("ok"));

    // Act
    await fetchWithTimeout(fetchFn, "https://example.test/x", {
      method: "POST",
      headers: { "x-extra": "1" },
      body: "payload",
    });

    // Assert
    const init = fetchFn.calls[0]?.init;
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe("payload");
    expect(init?.cache).toBe("no-store");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(requestHeaders(fetchFn, 0)).toEqual({ "user-agent": PROBE_USER_AGENT, "x-extra": "1" });
  });
});

describe("readJson", () => {
  test("returns parsed JSON", async () => {
    expect(await readJson(new Response('{"a":1}'))).toEqual({ a: 1 });
  });

  test("returns undefined instead of throwing on a non-JSON body", async () => {
    expect(await readJson(new Response("<html>"))).toBeUndefined();
  });
});
