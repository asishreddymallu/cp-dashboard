import { describe, expect, test, vi } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { requestSolution, SOLUTIONS_ENDPOINT } from "./solution-request";

const INPUT = { problemId: "2305C", submissionId: 403486300, language: "cpp" as const, code: "int main() {}\n" };
const COMMIT = "https://github.com/someone/cp-solutions/commit/0123456789abcdef0123456789abcdef01234567";
const SAVED = {
  ok: true,
  solution: { status: "committed", url: COMMIT, path: "codeforces/2305/C.cpp" },
  clearedFromUpsolve: true,
};

describe("requestSolution", () => {
  test("posts the code as JSON to the solutions route and returns its reply", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(SAVED));
    const signal = AbortSignal.timeout(50_000);

    await expect(requestSolution(INPUT, fetchFn, signal)).resolves.toEqual(SAVED);
    expect(fetchFn).toHaveBeenCalledWith(SOLUTIONS_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(INPUT),
      signal,
    });
  });

  test.each([
    ["kept for the system tests", { status: "pending", reason: "Waiting for the system tests.", wait: "tests" }],
    ["kept while another request commits it", { status: "pending", reason: "Saving now.", wait: "busy" }],
    ["skipped", { status: "skipped", reason: "A later Accepted is already saved." }],
  ])("takes a solution %s", async (_, solution) => {
    const reply = { ok: true, solution, clearedFromUpsolve: false };
    await expect(requestSolution(INPUT, async () => jsonResponse(reply))).resolves.toEqual(reply);
  });

  test("passes on a refusal and whether to try again", async () => {
    const refusal = { ok: false, error: "Submission 1 isn't an Accepted.", retryable: false };
    await expect(requestSolution(INPUT, async () => jsonResponse(refusal))).resolves.toEqual(refusal);
  });

  test.each([401, 403])("says you're signed out on HTTP %i", async (status) => {
    await expect(requestSolution(INPUT, async () => jsonResponse({}, status))).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to save the solution.",
      retryable: false,
    });
  });

  test.each([
    ["isn't JSON", textResponse("<html>Bad gateway</html>", 502)],
    ["links a commit away from GitHub", jsonResponse({ ...SAVED, solution: { ...SAVED.solution, url: "https://evil.example/x" } })],
    ["has a status it doesn't know", jsonResponse({ ...SAVED, solution: { status: "lost" } })],
    ["waits for something it doesn't know", jsonResponse({ ...SAVED, solution: { status: "pending", reason: "x", wait: "later" } })],
    ["leaves out whether the queue was cleared", jsonResponse({ ok: true, solution: SAVED.solution })],
  ])("treats a reply that %s as one to retry", async (_, response) => {
    await expect(requestSolution(INPUT, async () => response)).resolves.toMatchObject({ ok: false, retryable: true });
  });
});
