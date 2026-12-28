import { describe, expect, test, vi } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { requestWatch, WATCH_ENDPOINT } from "./watch-request";

const INPUT = { problemId: "2305C", baseline: 403486266, since: 1798452000 };
const WAITING = {
  ok: true,
  handle: "Asish_Uchiha",
  baseline: 403486266,
  since: 1798452000,
  submission: null,
  saved: false,
};
const ACCEPTED = {
  ...WAITING,
  submission: {
    id: 403486300,
    verdict: "OK",
    passedTestCount: 12,
    timeMs: 46,
    memoryKb: 3240,
    url: "https://codeforces.com/contest/2305/submission/403486300",
  },
  saved: true,
};

describe("requestWatch", () => {
  test("posts the check as JSON to the watch route and returns its reply", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(ACCEPTED));

    await expect(requestWatch(INPUT, fetchFn)).resolves.toEqual(ACCEPTED);
    expect(fetchFn).toHaveBeenCalledWith(WATCH_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(INPUT),
    });
  });

  test("takes a reply with nothing to report yet", async () => {
    await expect(requestWatch(INPUT, async () => jsonResponse(WAITING))).resolves.toEqual(WAITING);
  });

  test("passes the route's own failures through", async () => {
    const busy = { ok: false, error: "Codeforces user.status: Call limit exceeded", retryable: true, since: 1798452000 };

    await expect(requestWatch(INPUT, async () => jsonResponse(busy))).resolves.toEqual(busy);
  });

  test.each([401, 403])("says you're signed out when the proxy answers %i", async (status) => {
    await expect(requestWatch(INPUT, async () => jsonResponse({ error: "Sign in required" }, status))).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to watch for the verdict.",
      retryable: false,
      since: null,
    });
  });

  test("treats anything else that comes back as worth another try", async () => {
    await expect(requestWatch(INPUT, async () => textResponse("<html>gateway</html>", 504))).resolves.toEqual({
      ok: false,
      error: "The dashboard answered HTTP 504.",
      retryable: true,
      since: null,
    });
    await expect(requestWatch(INPUT, async () => jsonResponse({ ...ACCEPTED, saved: "yes" }))).resolves.toMatchObject({
      ok: false,
      retryable: true,
    });
  });

  test("won't take a submission link that isn't on Codeforces", async () => {
    const elsewhere = { ...ACCEPTED, submission: { ...ACCEPTED.submission, url: "javascript:alert(1)" } };

    await expect(requestWatch(INPUT, async () => jsonResponse(elsewhere))).resolves.toMatchObject({ ok: false });
  });

  test("rejects when the request doesn't get through", async () => {
    const offline = async (): Promise<Response> => {
      throw new TypeError("NetworkError when attempting to fetch resource.");
    };

    await expect(requestWatch(INPUT, offline)).rejects.toThrow("NetworkError");
  });
});
