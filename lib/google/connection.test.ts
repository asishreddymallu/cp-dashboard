import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { disconnect, finishStep, readStatus, runTrial, startStep, type GoogleDeps } from "./connection";
import { pendingFromCookie } from "./oauth";
import { GOOGLE_SCOPES } from "./steps";
import type { Connection, GoogleStore, Grant, TrialRecord } from "./store";
import { openToken, sealToken } from "./token-crypto";

// Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
const GOOGLE = { clientId: CLIENT_ID, clientSecret: "test-client-secret-not-a-real-one", tokenKey: Buffer.alloc(32, 7) };
const ORIGIN = "https://kernel-asish.vercel.app";
const NOW = Date.parse("2027-01-02T10:00:00+05:30");
const EMAIL = "https://www.googleapis.com/auth/userinfo.email";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part({ iss: "https://accounts.google.com", aud: CLIENT_ID, email_verified: true, ...claims })}.sig`;
}
const OWNER_TOKEN = idToken({ sub: "112233", email: "owner@iith.ac.in", hd: "iith.ac.in" });

function connection(fields: Partial<Connection> = {}): Connection {
  return {
    sub: "112233",
    email: "owner@iith.ac.in",
    hostedDomain: "iith.ac.in",
    scopes: ["openid", EMAIL],
    sealedToken: sealToken("1//0gstored", GOOGLE.tokenKey),
    calendarId: null,
    lastTrial: null,
    lastTrialAt: null,
    connectedAt: "2027-01-02T04:00:00.000Z",
    ...fields,
  };
}

/** A store in memory: `row` is what the database would hold. */
function memoryStore(initial: Connection | null = null) {
  const state = { row: initial, trials: [] as TrialRecord[] };
  const store: GoogleStore = {
    read: async () => ({ ok: true, value: state.row }),
    saveGrant: async (grant: Grant, at: Date) => {
      state.row = { ...(state.row ?? connection()), ...grant, connectedAt: at.toISOString() };
      return { ok: true, value: null };
    },
    saveTrial: async (trial: TrialRecord, at: Date) => {
      state.trials.push(trial);
      if (state.row) state.row = { ...state.row, lastTrial: { checks: trial.checks }, lastTrialAt: at.toISOString(), calendarId: trial.calendarId, scopes: trial.scopes };
      return { ok: true, value: null };
    },
    remove: async () => {
      state.row = null;
      return { ok: true, value: null };
    },
  };
  return { store, state };
}

function deps(fields: Partial<GoogleDeps> = {}): GoogleDeps {
  return {
    isOwner: async () => true,
    google: GOOGLE,
    problem: null,
    store: memoryStore().store,
    fetchFn: fakeFetch(),
    now: () => NOW,
    ...fields,
  };
}

/** Starts `step`, then answers as Google would, with `params` on the callback. */
async function roundTrip(step: "connect" | "calendar" | "freebusy" | "classroom", given: GoogleDeps, params: (state: string) => Record<string, string>) {
  const started = await startStep(step, ORIGIN, given);
  if (!started.ok) throw new Error(started.error);
  const state = new URL(started.url).searchParams.get("state") ?? "";
  return finishStep({ origin: ORIGIN, params: new URLSearchParams(params(state)), cookie: started.cookie }, given);
}

describe("startStep", () => {
  test("sends you to Google with a fresh request, kept in a secure cookie, hinting the connected account", async () => {
    const { store } = memoryStore(connection());

    const started = await startStep("calendar", ORIGIN, deps({ store }));

    if (!started.ok) throw new Error(started.error);
    const url = new URL(started.url);
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/google/callback`);
    expect(url.searchParams.get("login_hint")).toBe("owner@iith.ac.in");
    expect(pendingFromCookie(started.cookie, NOW)).toMatchObject({ step: "calendar", state: url.searchParams.get("state") });
    expect(started.secure).toBe(true);
  });

  test("on localhost the cookie isn't marked secure, as it's plain http", async () => {
    const started = await startStep("connect", "http://localhost:3000", deps());

    expect(started).toMatchObject({ ok: true, secure: false });
  });

  test.each([
    ["not the owner", deps({ isOwner: async () => false }), ORIGIN, "Sign in as the owner first."],
    ["without the Google settings", deps({ google: null, problem: "set GOOGLE_CLIENT_ID" }), ORIGIN, "Google isn't set up here: set GOOGLE_CLIENT_ID."],
    [
      "on an address Google doesn't know",
      deps(),
      "https://cp-dashboard-git-google-trial-asish5.vercel.app",
      "Google only answers kernel-asish.vercel.app, cp-dashboard-mu.vercel.app and localhost:3000: open the trial there.",
    ],
    [
      "with no origin",
      deps(),
      null,
      "Google only answers kernel-asish.vercel.app, cp-dashboard-mu.vercel.app and localhost:3000: open the trial there.",
    ],
  ])("refuses %s", async (_, given, origin, error) => {
    expect(await startStep("connect", origin, given)).toEqual({ ok: false, error });
  });
});

describe("finishStep", () => {
  const tokens = (fields: Record<string, unknown> = {}) =>
    jsonResponse({ access_token: "ya29.a", refresh_token: "1//0gnew", scope: `openid ${EMAIL}`, id_token: OWNER_TOKEN, ...fields });

  test("saves the account, what Google granted, and the refresh token sealed", async () => {
    const { store, state } = memoryStore();
    const fetchFn = fakeFetch(() => tokens());

    const finished = await roundTrip("connect", deps({ store, fetchFn }), (s) => ({ state: s, code: "4/0code" }));

    expect(finished).toEqual({ step: "connect", error: null, detail: null });
    expect(state.row).toMatchObject({ sub: "112233", email: "owner@iith.ac.in", hostedDomain: "iith.ac.in", scopes: ["openid", EMAIL] });
    expect(state.row?.sealedToken).not.toContain("1//0gnew");
    expect(openToken(state.row?.sealedToken ?? "", GOOGLE.tokenKey)).toBe("1//0gnew");
  });

  test("a step whose access you unticked is saved, and says so", async () => {
    const fetchFn = fakeFetch(() => tokens());

    expect(await roundTrip("freebusy", deps({ fetchFn }), (s) => ({ state: s, code: "4/0code" }))).toEqual({
      step: "freebusy",
      error: "not_granted",
      detail: null,
    });
  });

  test("Classroom is allowed when Google lists its coursework scope under the older name (the production bug)", async () => {
    const { store, state } = memoryStore(connection());
    const scope = [
      "openid",
      EMAIL,
      GOOGLE_SCOPES.courses,
      "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly",
    ].join(" ");
    const fetchFn = fakeFetch(() => tokens({ scope }));

    expect(await roundTrip("classroom", deps({ store, fetchFn }), (s) => ({ state: s, code: "4/0code" }))).toEqual({
      step: "classroom",
      error: null,
      detail: null,
    });
    expect((await readStatus(deps({ store }))).connection?.allowed.classroom).toBe(true);
    expect(state.row?.scopes).toContain("https://www.googleapis.com/auth/classroom.student-submissions.me.readonly");
  });

  test("passes on Google's own error for the step", async () => {
    expect(await roundTrip("classroom", deps(), (s) => ({ state: s, error: "access_denied" }))).toEqual({
      step: "classroom",
      error: "access_denied",
      detail: null,
    });
  });

  test("gives the token endpoint's refusal exactly", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: "invalid_grant", error_description: "Bad Request" }, 400));

    expect(await roundTrip("connect", deps({ fetchFn }), (s) => ({ state: s, code: "4/0code" }))).toEqual({
      step: "connect",
      error: "invalid_grant",
      detail: "Bad Request",
    });
  });

  test("refuses another Google account than the connected one, and keeps the connection", async () => {
    const { store, state } = memoryStore(connection());
    const fetchFn = fakeFetch(() => tokens({ id_token: idToken({ sub: "999", email: "me@gmail.com" }) }));

    const finished = await roundTrip("calendar", deps({ store, fetchFn }), (s) => ({ state: s, code: "4/0code" }));

    expect(finished).toEqual({ step: "calendar", error: "other_account", detail: "Connected: owner@iith.ac.in. This one: me@gmail.com." });
    expect(state.row?.sub).toBe("112233");
  });

  test("keeps the saved refresh token when Google sends none, and needs one to connect", async () => {
    const kept = memoryStore(connection());
    const fresh = memoryStore();
    const noRefresh = () => fakeFetch(() => tokens({ refresh_token: undefined, scope: `openid ${EMAIL} ${GOOGLE_SCOPES.calendar}` }));

    const again = await roundTrip("calendar", deps({ store: kept.store, fetchFn: noRefresh() }), (s) => ({ state: s, code: "c" }));
    const first = await roundTrip("connect", deps({ store: fresh.store, fetchFn: noRefresh() }), (s) => ({ state: s, code: "c" }));

    expect(again.error).toBeNull();
    expect(openToken(kept.state.row?.sealedToken ?? "", GOOGLE.tokenKey)).toBe("1//0gstored");
    expect(first).toEqual({ step: "connect", error: "no_refresh_token", detail: null });
    expect(fresh.state.row).toBeNull();
  });

  test.each([
    ["no request was made from this browser", undefined, "expired"],
    ["the state differs", "tampered", "state_mismatch"],
  ])("refuses an answer when %s", async (_, cookie, error) => {
    const started = await startStep("connect", ORIGIN, deps());
    if (!started.ok) throw new Error(started.error);
    const params = new URLSearchParams({ state: "x".repeat(43), code: "c" });

    const finished = await finishStep({ origin: ORIGIN, params, cookie: cookie === undefined ? undefined : started.cookie }, deps());

    expect(finished.error).toBe(error);
  });

  test("never passes on an odd error code", async () => {
    expect((await roundTrip("connect", deps(), (s) => ({ state: s, error: "<b>x</b>" }))).error).toBe("unknown_error");
  });
});

describe("runTrial", () => {
  test("refreshes the access token, runs what's allowed, and saves the results", async () => {
    const { store, state } = memoryStore(connection({ scopes: ["openid", EMAIL, GOOGLE_SCOPES.freebusy] }));
    const fetchFn = fakeFetch(
      (url) => (url === TOKEN_URL ? jsonResponse({ access_token: "ya29.f", scope: `openid ${EMAIL} ${GOOGLE_SCOPES.freebusy}` }) : undefined),
      (url) => (url.endsWith("/freeBusy") ? jsonResponse({ calendars: { primary: { busy: [] } } }) : undefined),
    );

    expect(await runTrial(deps({ store, fetchFn }))).toEqual({ ok: true });
    expect(state.trials[0]?.scopes).toEqual(["openid", EMAIL, GOOGLE_SCOPES.freebusy]);
    expect((state.trials[0]?.checks as { status: string }[]).map((check) => check.status)).toEqual(["not_allowed", "works", "not_allowed"]);
  });

  test("saves Google's refusal to refresh as every allowed check's answer", async () => {
    const { store, state } = memoryStore(connection({ scopes: [GOOGLE_SCOPES.calendar] }));
    const fetchFn = fakeFetch(() => jsonResponse({ error: "admin_policy_enforced", error_description: "Blocked" }, 400));

    expect(await runTrial(deps({ store, fetchFn }))).toEqual({ ok: true });
    expect((state.trials[0]?.checks as { status: string }[])[0]?.status).toBe("blocked");
  });

  test.each([
    ["nothing is connected", memoryStore().store, "Connect Google first."],
    [
      "the saved token was sealed with another key",
      memoryStore(connection({ sealedToken: sealToken("1//0g", Buffer.alloc(32, 9)) })).store,
      "Kernel can't open the saved connection (was GOOGLE_TOKEN_KEY changed?): disconnect, then connect again.",
    ],
  ])("says so when %s", async (_, store, error) => {
    expect(await runTrial(deps({ store }))).toEqual({ ok: false, error });
  });
});

describe("disconnect", () => {
  test("revokes the grant at Google, then deletes the connection", async () => {
    const { store, state } = memoryStore(connection());
    const fetchFn = fakeFetch((url) => (url === REVOKE_URL ? jsonResponse({}) : undefined));

    expect(await disconnect(deps({ store, fetchFn }))).toEqual({ ok: true, note: null });
    expect(new URLSearchParams(String(fetchFn.calls[0]?.init?.body)).get("token")).toBe("1//0gstored");
    expect(state.row).toBeNull();
  });

  test("a token Google says is already revoked needs nothing more", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: "invalid_token" }, 400));

    expect(await disconnect(deps({ store: memoryStore(connection()).store, fetchFn }))).toEqual({ ok: true, note: null });
  });

  test("deletes it anyway when Google doesn't confirm, and says where to remove Kernel by hand", async () => {
    const { store, state } = memoryStore(connection());
    const fetchFn = fakeFetch(() => jsonResponse({ error: "server_error" }, 500));

    expect(await disconnect(deps({ store, fetchFn }))).toEqual({
      ok: true,
      note: "Google didn't confirm the revoke (server_error): remove Kernel at myaccount.google.com/connections.",
    });
    expect(state.row).toBeNull();
  });

  test("with nothing connected, there's nothing to do", async () => {
    expect(await disconnect(deps())).toEqual({ ok: true, note: null });
  });

  test("without the Google settings (a preview, which shares the production database), leaves the connection alone", async () => {
    const { store, state } = memoryStore(connection());
    const fetchFn = fakeFetch();

    expect(await disconnect(deps({ store, fetchFn, google: null, problem: "Google is off on previews: they share the production database" }))).toEqual({
      ok: false,
      error:
        "Google isn't set up here: Google is off on previews: they share the production database. To cut Kernel off now, remove it at myaccount.google.com/connections.",
    });
    expect(state.row).not.toBeNull();
    expect(fetchFn.calls).toHaveLength(0);
  });
});

describe("readStatus", () => {
  test("gives the page the account, the steps allowed and the last trial, never the token", async () => {
    const checks = [{ check: "calendar", status: "works", summary: "Made it.", google: null, details: [] }];
    const { store } = memoryStore(
      connection({ scopes: ["openid", EMAIL, GOOGLE_SCOPES.calendar], lastTrial: { checks }, lastTrialAt: "2027-01-02T05:00:00.000Z" }),
    );

    const status = await readStatus(deps({ store }));

    expect(status).toEqual({
      problem: null,
      error: null,
      connection: {
        email: "owner@iith.ac.in",
        hostedDomain: "iith.ac.in",
        connectedAt: "2027-01-02T04:00:00.000Z",
        allowed: { connect: true, calendar: true, freebusy: false, classroom: false },
        lastTrialAt: "2027-01-02T05:00:00.000Z",
        checks,
      },
    });
    expect(JSON.stringify(status)).not.toContain("v1.");
  });

  test("says what's missing from the settings, and that a stored trial it can't read is no trial", async () => {
    const { store } = memoryStore(connection({ lastTrial: { checks: "garbage" }, lastTrialAt: "2027-01-02T05:00:00.000Z" }));

    const status = await readStatus(deps({ store, google: null, problem: "set GOOGLE_TOKEN_KEY" }));

    expect(status.problem).toBe("set GOOGLE_TOKEN_KEY");
    expect(status.connection?.checks).toBeNull();
  });

  test("shows nothing to someone who isn't the owner", async () => {
    expect(await readStatus(deps({ isOwner: async () => false, store: memoryStore(connection()).store }))).toEqual({
      problem: null,
      error: "Sign in as the owner first.",
      connection: null,
    });
  });
});
