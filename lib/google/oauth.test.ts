import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse, textResponse } from "@/test/fake-fetch";
import {
  accountFromIdToken,
  exchangeCode,
  newAuthRequest,
  pendingFromCookie,
  pendingToCookie,
  redirectUriFor,
  refreshAccessToken,
  revokeToken,
  statesMatch,
  type Pending,
} from "./oauth";

// Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
const GOOGLE = { clientId: CLIENT_ID, clientSecret: "test-client-secret-not-a-real-one", tokenKey: Buffer.alloc(32) };
const REDIRECT = "https://kernel-asish.vercel.app/api/google/callback";
const NOW = Date.parse("2027-01-02T10:00:00+05:30");

/** The form fields of the nth recorded request. */
function formOf(fetchFn: ReturnType<typeof fakeFetch>, index = 0): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(String(fetchFn.calls[index]?.init?.body ?? "")));
}

/** An ID token as Google's token endpoint returns it; the signature isn't read, as it came straight from Google. */
function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}.signature`;
}

const CLAIMS = {
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  sub: "112233445566778899",
  email: "owner@iith.ac.in",
  email_verified: true,
  hd: "iith.ac.in",
};

describe("redirectUriFor", () => {
  test.each([
    "https://kernel-asish.vercel.app",
    "https://cp-dashboard-mu.vercel.app",
    "http://localhost:3000",
  ])("gives %s its callback, as registered in Google Cloud", (origin) => {
    expect(redirectUriFor(origin)).toBe(`${origin}/api/google/callback`);
  });

  test.each([
    "https://cp-dashboard-git-google-trial-asish5.vercel.app",
    "http://kernel-asish.vercel.app",
    "https://kernel-asish.vercel.app.evil.example",
    "http://localhost:3001",
  ])("refuses %s, which Google wouldn't accept", (origin) => {
    expect(redirectUriFor(origin)).toBeNull();
  });
});

describe("newAuthRequest", () => {
  test("asks Google for a code, offline, with consent, the step's scopes on top of earlier ones, state and PKCE", () => {
    const request = newAuthRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, step: "classroom", loginHint: null });
    const url = new URL(request.url);

    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      response_type: "code",
      scope:
        "openid email https://www.googleapis.com/auth/classroom.courses.readonly " +
        "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state: request.state,
      code_challenge: createHash("sha256").update(request.verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    expect(request.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(request.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test("hints the connected account, and makes a new state and verifier each time", () => {
    const first = newAuthRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, step: "calendar", loginHint: "owner@iith.ac.in" });
    const second = newAuthRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, step: "calendar", loginHint: null });

    expect(new URL(first.url).searchParams.get("login_hint")).toBe("owner@iith.ac.in");
    expect(new URL(second.url).searchParams.has("login_hint")).toBe(false);
    expect(first.state).not.toBe(second.state);
    expect(first.verifier).not.toBe(second.verifier);
  });
});

describe("the pending request's cookie", () => {
  const pending: Pending = { state: "s".repeat(43), verifier: "v".repeat(43), step: "freebusy", startedAt: NOW };

  test("round-trips", () => {
    expect(pendingFromCookie(pendingToCookie(pending), NOW + 60_000)).toEqual(pending);
  });

  test("is nothing when missing, garbled, of an unknown step, or older than 10 minutes", () => {
    expect(pendingFromCookie(undefined, NOW)).toBeNull();
    expect(pendingFromCookie("not-json", NOW)).toBeNull();
    expect(pendingFromCookie(pendingToCookie({ ...pending, step: "gmail" as never }), NOW)).toBeNull();
    expect(pendingFromCookie(pendingToCookie(pending), NOW + 10 * 60_000 + 1)).toBeNull();
  });
});

describe("statesMatch", () => {
  test("is true only for the same state", () => {
    expect(statesMatch("abc", "abc")).toBe(true);
    expect(statesMatch("abc", "abd")).toBe(false);
    expect(statesMatch("abc", "abcd")).toBe(false);
    expect(statesMatch("", "")).toBe(false);
  });
});

describe("exchangeCode", () => {
  test("posts the code, the PKCE verifier and the client to Google's token endpoint, and reads the tokens", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({
        access_token: "ya29.access",
        expires_in: 3599,
        refresh_token: "1//0grefresh",
        scope: "openid https://www.googleapis.com/auth/userinfo.email",
        token_type: "Bearer",
        id_token: "a.b.c",
      }),
    );

    const reply = await exchangeCode({ google: GOOGLE, code: "4/0code", verifier: "v".repeat(43), redirectUri: REDIRECT }, fetchFn);

    expect(fetchFn.calls[0]?.url).toBe("https://oauth2.googleapis.com/token");
    expect(fetchFn.calls[0]?.init?.method).toBe("POST");
    expect(formOf(fetchFn)).toEqual({
      grant_type: "authorization_code",
      code: "4/0code",
      code_verifier: "v".repeat(43),
      redirect_uri: REDIRECT,
      client_id: CLIENT_ID,
      client_secret: GOOGLE.clientSecret,
    });
    expect(reply).toEqual({
      ok: true,
      accessToken: "ya29.access",
      refreshToken: "1//0grefresh",
      scopes: ["openid", "https://www.googleapis.com/auth/userinfo.email"],
      idToken: "a.b.c",
    });
  });

  test("gives Google's error and its description exactly", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: "invalid_grant", error_description: "Bad Request" }, 400));

    expect(await exchangeCode({ google: GOOGLE, code: "x", verifier: "v", redirectUri: REDIRECT }, fetchFn)).toEqual({
      ok: false,
      status: 400,
      error: "invalid_grant",
      description: "Bad Request",
    });
  });

  test("says so when the reply isn't Google's JSON, or there's no reply", async () => {
    const html = fakeFetch(() => textResponse("<html>Bad Gateway</html>", 502));
    const down = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });

    expect(await exchangeCode({ google: GOOGLE, code: "x", verifier: "v", redirectUri: REDIRECT }, html)).toMatchObject({
      ok: false,
      status: 502,
      error: "unexpected_response",
    });
    expect(await exchangeCode({ google: GOOGLE, code: "x", verifier: "v", redirectUri: REDIRECT }, down)).toEqual({
      ok: false,
      status: null,
      error: "network_error",
      description: "fetch failed",
    });
  });
});

describe("refreshAccessToken", () => {
  test("trades the refresh token for an access token; Google usually sends no new refresh token", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ access_token: "ya29.fresh", expires_in: 3599, scope: "openid", token_type: "Bearer" }),
    );

    const reply = await refreshAccessToken({ google: GOOGLE, refreshToken: "1//0grefresh" }, fetchFn);

    expect(formOf(fetchFn)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "1//0grefresh",
      client_id: CLIENT_ID,
      client_secret: GOOGLE.clientSecret,
    });
    expect(reply).toEqual({ ok: true, accessToken: "ya29.fresh", refreshToken: null, scopes: ["openid"], idToken: null });
  });

  test("gives Google's refusal exactly: a revoked or blocked connection", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400),
    );

    expect(await refreshAccessToken({ google: GOOGLE, refreshToken: "1//0g" }, fetchFn)).toEqual({
      ok: false,
      status: 400,
      error: "invalid_grant",
      description: "Token has been expired or revoked.",
    });
  });
});

describe("revokeToken", () => {
  test("posts the token to Google's revoke endpoint", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({}));

    expect(await revokeToken("1//0grefresh", fetchFn)).toEqual({ ok: true });
    expect(fetchFn.calls[0]?.url).toBe("https://oauth2.googleapis.com/revoke");
    expect(formOf(fetchFn)).toEqual({ token: "1//0grefresh" });
  });

  test("gives Google's error when it refuses, as for a token already revoked", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: "invalid_token", error_description: "Token expired or revoked" }, 400));

    expect(await revokeToken("1//0g", fetchFn)).toEqual({
      ok: false,
      status: 400,
      error: "invalid_token",
      description: "Token expired or revoked",
    });
  });
});

describe("accountFromIdToken", () => {
  test("reads the account, its email and its Workspace domain", () => {
    expect(accountFromIdToken(idToken(CLAIMS), CLIENT_ID)).toEqual({
      sub: "112233445566778899",
      email: "owner@iith.ac.in",
      hostedDomain: "iith.ac.in",
    });
  });

  test("a personal account has no domain", () => {
    expect(accountFromIdToken(idToken({ ...CLAIMS, email: "someone@gmail.com", hd: undefined }), CLIENT_ID)).toMatchObject({
      hostedDomain: null,
    });
  });

  test.each([
    ["for another client", { ...CLAIMS, aud: "someone-else.apps.googleusercontent.com" }],
    ["from another issuer", { ...CLAIMS, iss: "https://evil.example" }],
    ["with an unverified email", { ...CLAIMS, email_verified: false }],
    ["with no account id", { ...CLAIMS, sub: "" }],
  ])("is nothing %s", (_, claims) => {
    expect(accountFromIdToken(idToken(claims), CLIENT_ID)).toBeNull();
  });

  test("is nothing when it isn't a token", () => {
    expect(accountFromIdToken("nonsense", CLIENT_ID)).toBeNull();
    expect(accountFromIdToken("a.%%%.c", CLIENT_ID)).toBeNull();
  });
});
