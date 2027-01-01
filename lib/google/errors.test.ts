import { describe, expect, test } from "vitest";
import { sortApiError, sortTokenFailure } from "./errors";

/** Google's error body, as its REST APIs send it. */
function googleError(code: number, status: string, message: string, reason?: string, infoReason?: string) {
  return {
    error: {
      code,
      message,
      status,
      ...(reason ? { errors: [{ message, domain: "global", reason }] } : {}),
      ...(infoReason ? { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: infoReason, domain: "googleapis.com" }] } : {}),
    },
  };
}

describe("sortApiError", () => {
  test("a refusal is blocked, with Google's status, reason and message exactly", () => {
    const body = googleError(403, "PERMISSION_DENIED", "@ClassroomApiDisabled The user is not permitted to access the Classroom API.", "forbidden");

    expect(sortApiError(403, body, "Classroom API")).toEqual({
      status: "blocked",
      summary: "Google refused: IITH's settings may not allow this.",
      google: {
        httpStatus: 403,
        status: "PERMISSION_DENIED",
        reason: "forbidden",
        message: "@ClassroomApiDisabled The user is not permitted to access the Classroom API.",
      },
    });
  });

  test("an API not turned on in the Google Cloud project is Kernel's setup, not IITH: an error", () => {
    const body = googleError(403, "PERMISSION_DENIED", "Google Calendar API has not been used in project 123 before or it is disabled.", "accessNotConfigured", "SERVICE_DISABLED");

    expect(sortApiError(403, body, "Google Calendar API")).toMatchObject({
      status: "error",
      summary: "The Google Calendar API isn't turned on in Kernel's Google Cloud project: turn it on, then run the trial again.",
      google: { reason: "SERVICE_DISABLED" },
    });
  });

  test.each(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "quotaExceeded", "usageLimits"])(
    "Google Calendar's usage limit (403 %s) is an error, not IITH blocking Kernel",
    (reason) => {
      const body = googleError(403, "PERMISSION_DENIED", "Calendar usage limits exceeded.", reason);

      expect(sortApiError(403, body, "Google Calendar API")).toMatchObject({
        status: "error",
        summary: "Google's usage limits stopped this: try again later.",
        google: { reason },
      });
    },
  );

  test("a scope Google says wasn't granted is not allowed", () => {
    const body = googleError(403, "PERMISSION_DENIED", "Request had insufficient authentication scopes.", "insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT");

    expect(sortApiError(403, body, "Google Calendar API")).toMatchObject({
      status: "not_allowed",
      google: { reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" },
    });
  });

  test.each([
    [401, "UNAUTHENTICATED", "Google didn't accept the access token."],
    [429, "RESOURCE_EXHAUSTED", "Google says too many requests: try again in a minute."],
    [500, "INTERNAL", "Google answered HTTP 500."],
  ])("HTTP %i is an error", (code, status, summary) => {
    expect(sortApiError(code, googleError(code, status, "Something"), "Google Calendar API")).toMatchObject({
      status: "error",
      summary,
      google: { httpStatus: code, status, reason: null, message: "Something" },
    });
  });

  test("a body that isn't Google's error is an error that says so", () => {
    expect(sortApiError(502, "<html>", "Classroom API")).toEqual({
      status: "error",
      summary: "Google answered HTTP 502.",
      google: { httpStatus: 502, status: null, reason: null, message: "The reply wasn't Google's JSON." },
    });
  });
});

describe("sortTokenFailure", () => {
  test("admin_policy_enforced is blocked: IITH's admins have blocked Kernel", () => {
    expect(
      sortTokenFailure({ ok: false, status: 400, error: "admin_policy_enforced", description: "Blocked by admin" }),
    ).toEqual({
      status: "blocked",
      summary: "Google refused the saved connection: IITH's admins block Kernel.",
      google: { httpStatus: 400, status: null, reason: "admin_policy_enforced", message: "Blocked by admin" },
    });
  });

  test("invalid_grant is an error that asks you to connect again", () => {
    expect(
      sortTokenFailure({ ok: false, status: 400, error: "invalid_grant", description: "Token has been expired or revoked." }),
    ).toMatchObject({
      status: "error",
      summary: "Google no longer accepts the saved connection: connect again.",
      google: { reason: "invalid_grant", message: "Token has been expired or revoked." },
    });
  });

  test("no reply is an error in Kernel's words", () => {
    expect(
      sortTokenFailure({ ok: false, status: null, error: "timeout", description: "No answer from Google within 8 s." }),
    ).toEqual({
      status: "error",
      summary: "Couldn't reach Google to refresh the connection.",
      google: { httpStatus: null, status: null, reason: "timeout", message: "No answer from Google within 8 s." },
    });
  });
});
