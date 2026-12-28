import { describe, expect, test, vi } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { RUN_ENDPOINT, requestRun } from "./run-request";

const INPUT = { language: "cpp", code: "int main() {}", tests: [{ input: "1\n", expected: null }], timeLimitMs: null };
const RAN = { ok: true, outcome: "ran", results: [] };

describe("requestRun", () => {
  test("posts the run as JSON to the run route and returns its result", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(RAN));

    await expect(requestRun(INPUT, fetchFn)).resolves.toEqual(RAN);
    expect(fetchFn).toHaveBeenCalledWith(RUN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(INPUT),
    });
  });

  test("passes the runner's own refusals through", async () => {
    const refusal = { ok: false, error: "That run request isn't one the runner can take." };

    await expect(requestRun(INPUT, async () => jsonResponse(refusal))).resolves.toEqual(refusal);
  });

  test.each([401, 403])("says you're signed out when the proxy answers %i", async (status) => {
    const fetchFn = async () => jsonResponse({ error: "Sign in required" }, status);

    await expect(requestRun(INPUT, fetchFn)).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to run code.",
    });
  });

  test("says what came back when it isn't a run result", async () => {
    await expect(requestRun(INPUT, async () => textResponse("<html>gateway</html>", 504))).resolves.toEqual({
      ok: false,
      error: "The runner answered HTTP 504. Try again.",
    });
    await expect(requestRun(INPUT, async () => jsonResponse({ ok: true, outcome: "maybe" }))).resolves.toMatchObject({
      ok: false,
    });
  });

  test("rejects when the request itself fails, for the caller to say so", async () => {
    const failure = new TypeError("Failed to fetch");

    await expect(requestRun(INPUT, async () => Promise.reject(failure))).rejects.toBe(failure);
  });
});
