import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse, textResponse } from "@/test/fake-fetch";
import {
  CF_HANDLE,
  CF_PROBLEM_URL,
  probeCodeforcesApi,
  probeCodeforcesProblem,
  summarizeProblemPage,
  summarizeUserStatus,
} from "./codeforces";

const STATEMENT_PAGE = '<div class="problem-statement"><div class="title">A. Watermelon</div></div>';

function snapshot(status: number, body: string, headers: Record<string, string> = {}) {
  return { status, headers: new Headers(headers), body };
}

describe("summarizeProblemPage", () => {
  test("succeeds when the statement is in the page", () => {
    const outcome = summarizeProblemPage(snapshot(200, STATEMENT_PAGE));

    expect(outcome).toMatchObject({ ok: true, verdict: "statement_fetched", httpStatus: 200 });
    expect(outcome.details).toMatchObject({ url: CF_PROBLEM_URL, bodyLength: STATEMENT_PAGE.length });
  });

  test("reports a Cloudflare challenge", () => {
    const outcome = summarizeProblemPage(snapshot(403, "", { "cf-mitigated": "challenge" }));

    expect(outcome).toMatchObject({ ok: false, verdict: "cloudflare_challenge", httpStatus: 403 });
  });

  test("reports any other page as unexpected, with the start of the body", () => {
    const outcome = summarizeProblemPage(snapshot(200, "<html>Login</html>"));

    expect(outcome).toMatchObject({ ok: false, verdict: "unexpected_page", httpStatus: 200 });
    expect(outcome.details).toMatchObject({ bodyStart: "<html>Login</html>" });
  });
});

describe("summarizeUserStatus", () => {
  test("summarises the latest submissions", () => {
    // Arrange
    const body = JSON.stringify({
      status: "OK",
      result: [
        {
          id: 1,
          creationTimeSeconds: 1_700_000_000,
          problem: { contestId: 4, index: "A", name: "Watermelon" },
          verdict: "OK",
          programmingLanguage: "C++17 (GCC 7-32)",
        },
        {
          id: 2,
          creationTimeSeconds: 1_700_000_060,
          problem: { index: "B", name: "Gym problem" },
          programmingLanguage: "C++20",
        },
      ],
    });

    // Act
    const outcome = summarizeUserStatus(snapshot(200, body));

    // Assert
    expect(outcome).toMatchObject({ ok: true, verdict: "ok", httpStatus: 200 });
    expect(outcome.details).toEqual({
      handle: CF_HANDLE,
      count: 2,
      latest: [
        {
          problem: "4A Watermelon",
          verdict: "OK",
          language: "C++17 (GCC 7-32)",
          submittedAt: "2023-11-14T22:13:20.000Z",
        },
        {
          problem: "B Gym problem",
          verdict: "TESTING",
          language: "C++20",
          submittedAt: "2023-11-14T22:14:20.000Z",
        },
      ],
    });
  });

  test("passes on the API's own failure comment", () => {
    const body = JSON.stringify({ status: "FAILED", comment: "handle: User not found" });

    const outcome = summarizeUserStatus(snapshot(400, body));

    expect(outcome).toMatchObject({
      ok: false,
      verdict: "api_failed",
      message: "handle: User not found",
      httpStatus: 400,
    });
  });

  test("reports a Cloudflare block before trying to parse", () => {
    const outcome = summarizeUserStatus(
      snapshot(403, "error code: 1020", { server: "cloudflare" }),
    );

    expect(outcome).toMatchObject({ verdict: "cloudflare_blocked", httpStatus: 403 });
  });

  test("reports non-JSON and wrongly shaped JSON as unexpected_response", () => {
    const html = summarizeUserStatus(snapshot(200, "<html>"));
    const shape = summarizeUserStatus(snapshot(200, JSON.stringify({ status: "OK" })));

    expect(html).toMatchObject({ ok: false, verdict: "unexpected_response" });
    expect(shape).toMatchObject({ ok: false, verdict: "unexpected_response" });
  });
});

describe("probe requests", () => {
  test("probeCodeforcesProblem fetches the fixed problem page", async () => {
    const fetchFn = fakeFetch(() => textResponse(STATEMENT_PAGE));

    const outcome = await probeCodeforcesProblem(fetchFn);

    expect(fetchFn.calls[0]?.url).toBe(CF_PROBLEM_URL);
    expect(outcome.verdict).toBe("statement_fetched");
  });

  test("probeCodeforcesApi asks for the five latest submissions of the handle", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ status: "OK", result: [] }));

    const outcome = await probeCodeforcesApi(fetchFn);

    expect(fetchFn.calls[0]?.url).toBe(
      "https://codeforces.com/api/user.status?handle=MalluAsishReddy&from=1&count=5",
    );
    expect(outcome).toMatchObject({ ok: true, verdict: "ok" });
  });
});
