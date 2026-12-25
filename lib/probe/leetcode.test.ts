import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse, requestHeaders, textResponse } from "@/test/fake-fetch";
import { LEETCODE_GRAPHQL_URL, probeLeetCodeAuth } from "./leetcode";

const ENV = { session: "session-secret-value", csrfToken: "csrf-secret-value" };

function signedIn(isSignedIn: boolean, username: string | null = "asish") {
  return jsonResponse({ data: { userStatus: { isSignedIn, username } } });
}

describe("probeLeetCodeAuth", () => {
  test("returns not_configured without cookies and makes no request", async () => {
    const fetchFn = fakeFetch();

    const outcome = await probeLeetCodeAuth(null, fetchFn);

    expect(outcome).toMatchObject({ ok: false, verdict: "not_configured", httpStatus: null });
    expect(fetchFn.calls).toHaveLength(0);
  });

  test("posts the userStatus query with the session cookie and CSRF header", async () => {
    // Arrange
    const fetchFn = fakeFetch(() => signedIn(true));

    // Act
    const outcome = await probeLeetCodeAuth(ENV, fetchFn);

    // Assert
    const call = fetchFn.calls[0];
    expect(call?.url).toBe(LEETCODE_GRAPHQL_URL);
    expect(call?.init?.method).toBe("POST");
    expect(JSON.parse(String(call?.init?.body)).query).toContain("userStatus");
    expect(requestHeaders(fetchFn, 0)).toMatchObject({
      cookie: "LEETCODE_SESSION=session-secret-value; csrftoken=csrf-secret-value",
      "x-csrftoken": "csrf-secret-value",
      referer: "https://leetcode.com/",
    });
    expect(outcome).toMatchObject({
      ok: true,
      verdict: "signed_in",
      httpStatus: 200,
      details: { username: "asish" },
    });
  });

  test("returns cookie_expired with refresh instructions when not signed in", async () => {
    const fetchFn = fakeFetch(() => signedIn(false, null));

    const outcome = await probeLeetCodeAuth(ENV, fetchFn);

    expect(outcome).toMatchObject({ ok: false, verdict: "cookie_expired", httpStatus: 200 });
    expect(outcome.message).toContain("LEETCODE_SESSION");
    expect(outcome.message).toContain("LEETCODE_CSRF_TOKEN");
  });

  test("never puts the cookie values in the result", async () => {
    const results = [
      await probeLeetCodeAuth(ENV, fakeFetch(() => signedIn(true))),
      await probeLeetCodeAuth(ENV, fakeFetch(() => signedIn(false))),
      await probeLeetCodeAuth(ENV, fakeFetch(() => textResponse("Forbidden", 403))),
    ];

    for (const outcome of results) {
      const serialized = JSON.stringify(outcome);
      expect(serialized).not.toContain(ENV.session);
      expect(serialized).not.toContain(ENV.csrfToken);
    }
  });

  test("reports a Cloudflare challenge", async () => {
    const fetchFn = fakeFetch(() => textResponse("", 403, { "cf-mitigated": "challenge" }));

    const outcome = await probeLeetCodeAuth(ENV, fetchFn);

    expect(outcome).toMatchObject({ ok: false, verdict: "cloudflare_challenge", httpStatus: 403 });
  });

  test("reports GraphQL errors with their message", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ errors: [{ message: "Cannot query field" }] }));

    const outcome = await probeLeetCodeAuth(ENV, fetchFn);

    expect(outcome).toMatchObject({
      ok: false,
      verdict: "graphql_error",
      message: "Cannot query field",
    });
  });

  test("reports anything else as unexpected_response with the start of the body", async () => {
    const fetchFn = fakeFetch(() => textResponse("CSRF verification failed.", 403));

    const outcome = await probeLeetCodeAuth(ENV, fetchFn);

    expect(outcome).toMatchObject({ ok: false, verdict: "unexpected_response", httpStatus: 403 });
    expect(outcome.details).toMatchObject({ bodyStart: "CSRF verification failed." });
  });
});
