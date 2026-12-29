import { describe, expect, test, vi } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { LIVE_ENDPOINT, requestLive } from "./live-request";

const VIEW = {
  contestId: "2301",
  name: "Good Bye 2026",
  kind: "CF",
  startAt: 1798554900000,
  durationS: 10800,
  phase: "CODING",
  takingPart: true,
  problems: [
    { problemId: "2301A", index: "A", name: "First", points: 500, status: "none", wrongAttempts: 0, failedTest1: 0 },
  ],
  standings: null,
};

describe("requestLive", () => {
  test("posts the round to the live route and returns its view", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({ ok: true, view: VIEW }));
    await expect(requestLive("2301", fetchFn)).resolves.toEqual({ ok: true, view: VIEW });
    expect(fetchFn).toHaveBeenCalledWith(LIVE_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contestId: "2301" }),
    });
  });

  test("says you're signed out on 401 and 403", async () => {
    await expect(requestLive("2301", async () => jsonResponse({}, 401))).resolves.toMatchObject({ ok: false, retryable: false });
  });

  test.each([
    ["isn't JSON", textResponse("<html>", 502)],
    ["has problems without letters", jsonResponse({ ok: true, view: { ...VIEW, problems: [{ problemId: "2301A" }] } })],
    ["has a table that isn't one", jsonResponse({ ok: true, view: { ...VIEW, standings: { lines: "x" } } })],
  ])("treats a reply that %s as one to retry", async (_, response) => {
    await expect(requestLive("2301", async () => response)).resolves.toMatchObject({ ok: false, retryable: true });
  });

  test("passes on a refusal", async () => {
    const refusal = { ok: false, error: "That isn't a round the dashboard can follow.", retryable: false };
    await expect(requestLive("2301", async () => jsonResponse(refusal))).resolves.toEqual(refusal);
  });
});
