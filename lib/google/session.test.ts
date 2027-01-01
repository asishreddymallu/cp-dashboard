import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { openSession } from "./session";
import type { Connection, GoogleStore } from "./store";
import { sealToken } from "./token-crypto";

// Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
const GOOGLE = { clientId: CLIENT_ID, clientSecret: "test-client-secret-not-a-real-one", tokenKey: Buffer.alloc(32, 7) };

const connection: Connection = {
  sub: "1",
  email: "owner@iith.ac.in",
  hostedDomain: "iith.ac.in",
  scopes: ["openid"],
  sealedToken: sealToken("1//0gstored", GOOGLE.tokenKey),
  calendarId: null,
  lastTrial: null,
  lastTrialAt: null,
  connectedAt: "2027-01-01T00:00:00Z",
};
const storeWith = (row: Connection | null): GoogleStore => ({
  read: async () => ({ ok: true, value: row }),
  saveGrant: async () => ({ ok: true, value: null }),
  saveTrial: async () => ({ ok: true, value: null }),
  remove: async () => ({ ok: true, value: null }),
});

describe("openSession", () => {
  test("trades the stored token for a fresh access token, and reads the scopes Google lists now", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ access_token: "ya29.f", scope: "openid https://www.googleapis.com/auth/calendar.app.created" }));

    const session = await openSession({ google: GOOGLE, problem: null, store: storeWith(connection), fetchFn });

    expect(session).toMatchObject({ ok: true, scopes: ["openid", "https://www.googleapis.com/auth/calendar.app.created"] });
  });

  test.each([
    ["Google isn't set up", { google: null, problem: "set GOOGLE_TOKEN_KEY", row: connection }, "Google isn't set up here: set GOOGLE_TOKEN_KEY."],
    ["nothing is connected", { google: GOOGLE, problem: null, row: null }, "Connect Google first, on Planner settings."],
  ])("says so when %s", async (_, { google, problem, row }, error) => {
    expect(await openSession({ google, problem, store: storeWith(row), fetchFn: fakeFetch() })).toEqual({ ok: false, error });
  });

  test("gives Google's refusal to refresh, in Kernel's words and Google's code", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400));

    expect(await openSession({ google: GOOGLE, problem: null, store: storeWith(connection), fetchFn })).toEqual({
      ok: false,
      error: "Google no longer accepts the saved connection: connect again. (invalid_grant)",
    });
  });
});
