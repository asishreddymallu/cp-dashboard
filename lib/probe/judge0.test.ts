import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse, requestHeaders } from "@/test/fake-fetch";
import { judge0Headers, pickCppLanguage, runJudge0Probe, summarizeJudge0Result } from "./judge0";

const RAPID = { url: "https://judge0-ce.p.rapidapi.com", apiKey: "rapid-key" };
const GCC14 = { id: 105, name: "C++ (GCC 14.1.0)" };
const LANGUAGES = [
  { id: 52, name: "C++ (GCC 7.4.0)" },
  { id: 54, name: "C++ (GCC 9.2.0)" },
  GCC14,
  { id: 76, name: "C++ (Clang 7.0.1)" },
  { id: 71, name: "Python (3.8.1)" },
];

function submission(statusId: number, description: string, extra: Record<string, unknown> = {}) {
  return { status: { id: statusId, description }, ...extra };
}

const noSleep = async () => {};

describe("judge0Headers", () => {
  test("uses RapidAPI headers for a rapidapi.com host", () => {
    expect(judge0Headers(RAPID)).toEqual({
      "content-type": "application/json",
      "x-rapidapi-key": "rapid-key",
      "x-rapidapi-host": "judge0-ce.p.rapidapi.com",
    });
  });

  test("uses X-Auth-Token for any other host with a key", () => {
    const headers = judge0Headers({ url: "https://judge0.example.test", apiKey: "token" });

    expect(headers).toEqual({ "content-type": "application/json", "x-auth-token": "token" });
  });

  test("sends no auth header without a key", () => {
    expect(judge0Headers({ url: "https://ce.judge0.com", apiKey: null })).toEqual({
      "content-type": "application/json",
    });
  });
});

describe("pickCppLanguage", () => {
  test("picks the newest GCC C++ and ignores Clang and other languages", () => {
    expect(pickCppLanguage(LANGUAGES)).toEqual(GCC14);
  });

  test("compares versions as numbers, not text", () => {
    const languages = [
      { id: 54, name: "C++ (GCC 9.2.0)" },
      { id: 90, name: "C++ (GCC 10.2.0)" },
    ];

    expect(pickCppLanguage(languages)).toEqual({ id: 90, name: "C++ (GCC 10.2.0)" });
  });

  test("returns null without a GCC C++ or for malformed input", () => {
    expect(pickCppLanguage([{ id: 71, name: "Python (3.8.1)" }])).toBeNull();
    expect(pickCppLanguage("nope")).toBeNull();
  });
});

describe("summarizeJudge0Result", () => {
  test("succeeds when the program printed the expected sum", () => {
    const result = submission(3, "Accepted", { stdout: "5\n", time: "0.002", memory: 3_400 });

    const outcome = summarizeJudge0Result(result, GCC14);

    expect(outcome).toMatchObject({ ok: true, verdict: "compiled_and_ran" });
    expect(outcome.details).toEqual({
      languageId: 105,
      language: "C++ (GCC 14.1.0)",
      time: "0.002",
      memoryKb: 3_400,
    });
  });

  test("reports wrong output when it ran but printed something else", () => {
    const outcome = summarizeJudge0Result(submission(3, "Accepted", { stdout: "6\n" }), GCC14);

    expect(outcome).toMatchObject({ ok: false, verdict: "wrong_output" });
  });

  test("reports a compile error with the compiler output", () => {
    const result = submission(6, "Compilation Error", { compile_output: "error: expected ';'" });

    const outcome = summarizeJudge0Result(result, GCC14);

    expect(outcome).toMatchObject({ ok: false, verdict: "compile_error" });
    expect(outcome.details).toMatchObject({ compileOutput: "error: expected ';'" });
  });

  test("reports other final statuses as run_failed with their description", () => {
    const outcome = summarizeJudge0Result(submission(11, "Runtime Error (NZEC)"), GCC14);

    expect(outcome).toMatchObject({ ok: false, verdict: "run_failed" });
    expect(outcome.message).toContain("Runtime Error (NZEC)");
  });

  test("reports a malformed submission as unexpected_response", () => {
    expect(summarizeJudge0Result({ nope: true }, GCC14)).toMatchObject({
      ok: false,
      verdict: "unexpected_response",
    });
  });
});

describe("runJudge0Probe", () => {
  test("returns not_configured without JUDGE0_URL and makes no request", async () => {
    const fetchFn = fakeFetch();

    const outcome = await runJudge0Probe(null, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "not_configured", httpStatus: null });
    expect(fetchFn.calls).toHaveLength(0);
  });

  test("lists languages, submits C++, polls until done and reports success", async () => {
    // Arrange
    const polls = [submission(2, "Processing"), submission(3, "Accepted", { stdout: "5\n" })];
    const fetchFn = fakeFetch(
      (url) => (url.endsWith("/languages") ? jsonResponse(LANGUAGES) : undefined),
      (url, init) =>
        init?.method === "POST" ? jsonResponse({ token: "tok-1" }, 201) : undefined,
      (url) => (url.includes("/submissions/tok-1") ? jsonResponse(polls.shift()) : undefined),
    );
    let sleeps = 0;
    const sleep = async () => {
      sleeps += 1;
    };

    // Act
    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep });

    // Assert
    expect(outcome).toMatchObject({ ok: true, verdict: "compiled_and_ran" });
    expect(sleeps).toBe(2);
    const submitted = JSON.parse(String(fetchFn.calls[1]?.init?.body));
    expect(submitted).toMatchObject({ language_id: 105, stdin: "2 3\n" });
    expect(submitted.source_code).toContain("int main");
    for (let i = 0; i < fetchFn.calls.length; i += 1) {
      expect(requestHeaders(fetchFn, i)).toMatchObject({ "x-rapidapi-key": "rapid-key" });
    }
  });

  test("reports auth_failed when Judge0 rejects the key", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ message: "not subscribed" }, 403));

    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "auth_failed", httpStatus: 403 });
  });

  test("reports rate_limited when the quota is used up", async () => {
    const fetchFn = fakeFetch(
      (url) => (url.endsWith("/languages") ? jsonResponse(LANGUAGES) : undefined),
      () => jsonResponse({ message: "quota" }, 429),
    );

    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "rate_limited", httpStatus: 429 });
  });

  test("reports no_cpp_language when the instance has no GCC C++", async () => {
    const fetchFn = fakeFetch(() => jsonResponse([{ id: 71, name: "Python (3.8.1)" }]));

    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "no_cpp_language" });
  });

  test("reports unexpected_response when the submit reply has no token", async () => {
    const fetchFn = fakeFetch(
      (url) => (url.endsWith("/languages") ? jsonResponse(LANGUAGES) : undefined),
      () => jsonResponse({ error: "bad request" }, 201),
    );

    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "unexpected_response" });
  });

  test("stops polling once its overall time budget is spent", async () => {
    // Arrange: every request takes 10 s on a fake clock; sleeps take 1 s.
    let clock = 0;
    const slow = (response: Response) => {
      clock += 10_000;
      return response;
    };
    const fetchFn = fakeFetch(
      (url) => (url.endsWith("/languages") ? slow(jsonResponse(LANGUAGES)) : undefined),
      (url, init) =>
        init?.method === "POST" ? slow(jsonResponse({ token: "tok-3" }, 201)) : undefined,
      () => slow(jsonResponse(submission(1, "In Queue"))),
    );
    const sleep = async (ms: number) => {
      clock += ms;
    };

    // Act
    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep, now: () => clock });

    // Assert: languages + submit + 3 polls, well under the 10-poll cap.
    expect(outcome).toMatchObject({ ok: false, verdict: "timeout_waiting" });
    expect(fetchFn.calls).toHaveLength(5);
  });

  test("gives up with timeout_waiting when the run never finishes", async () => {
    const fetchFn = fakeFetch(
      (url) => (url.endsWith("/languages") ? jsonResponse(LANGUAGES) : undefined),
      (url, init) =>
        init?.method === "POST" ? jsonResponse({ token: "tok-2" }, 201) : undefined,
      () => jsonResponse(submission(1, "In Queue")),
    );

    const outcome = await runJudge0Probe(RAPID, { fetch: fetchFn, sleep: noSleep });

    expect(outcome).toMatchObject({ ok: false, verdict: "timeout_waiting" });
  });
});
