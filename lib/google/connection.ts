import "server-only";
import { z } from "zod";
import type { GoogleEnv } from "@/lib/env";
import type { FetchFn } from "@/lib/probe/run";
import { safeCode } from "./notice";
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
  type GoogleAccount,
} from "./oauth";
import { GOOGLE_STEPS, stepGranted, type GoogleStep } from "./steps";
import type { GoogleStore } from "./store";
import { openToken, sealToken } from "./token-crypto";
import { failedTrial, runTrialChecks, TRIAL_CHECKS, type CheckResult } from "./trial";

/*
 * The Google trial's flows (Planner part 3, phase 0): ask Google for a step,
 * take its answer at the callback, run the trial, and disconnect. Each checks
 * the owner first; the token never leaves the server. The server actions and
 * the callback route only add cookies, headers and redirects.
 */

export interface GoogleDeps {
  isOwner: () => Promise<boolean>;
  /** The OAuth client and token key, or null when they aren't set (always on previews). */
  google: GoogleEnv | null;
  /** Why `google` is null, by variable name. */
  problem: string | null;
  store: GoogleStore;
  fetchFn: FetchFn;
  now: () => number;
}

export const NOT_OWNER = "Sign in as the owner first.";
const UNREGISTERED =
  "Google only answers kernel-asish.vercel.app, cp-dashboard-mu.vercel.app and localhost:3000: open the trial there.";
const MANUAL_REMOVAL = "remove Kernel at myaccount.google.com/connections.";

function notSetUp(problem: string | null): string {
  return `Google isn't set up here: ${problem ?? "check the Google settings"}.`;
}

export type Started = { ok: true; url: string; cookie: string; secure: boolean } | { ok: false; error: string };

/** Asks Google for `step`: where to send you, and the cookie that lets the callback check the answer. */
export async function startStep(step: GoogleStep, origin: string | null, deps: GoogleDeps): Promise<Started> {
  if (!(await deps.isOwner())) return { ok: false, error: NOT_OWNER };
  if (!deps.google) return { ok: false, error: notSetUp(deps.problem) };
  const redirectUri = origin === null ? null : redirectUriFor(origin);
  if (origin === null || redirectUri === null) return { ok: false, error: UNREGISTERED };

  const existing = await deps.store.read();
  const loginHint = existing.ok ? (existing.value?.email ?? null) : null;
  const request = newAuthRequest({ clientId: deps.google.clientId, redirectUri, step, loginHint });
  const cookie = pendingToCookie({ state: request.state, verifier: request.verifier, step, startedAt: deps.now() });
  return { ok: true, url: request.url, cookie, secure: origin.startsWith("https://") };
}

export interface CallbackInput {
  origin: string;
  /** The callback's query: code and state, or Google's error. */
  params: URLSearchParams;
  /** The pending request's cookie. */
  cookie: string | undefined;
}

/** How a step went, for the settings page (notice.ts). */
export interface Finished {
  step: GoogleStep | null;
  error: string | null;
  detail: string | null;
}

/** Takes Google's answer: checks it's the one asked for, trades the code, and saves the grant. */
export async function finishStep({ origin, params, cookie }: CallbackInput, deps: GoogleDeps): Promise<Finished> {
  if (!(await deps.isOwner())) return { step: null, error: "not_owner", detail: null };
  const pending = pendingFromCookie(cookie, deps.now());
  if (!pending) return { step: null, error: "expired", detail: null };
  const fail = (error: string, detail: string | null = null): Finished => ({ step: pending.step, error, detail });

  if (!statesMatch(pending.state, params.get("state") ?? "")) return fail("state_mismatch");
  const googleError = params.get("error");
  if (googleError !== null) return fail(safeCode(googleError));
  const code = params.get("code");
  if (!code) return fail("no_code");
  const redirectUri = redirectUriFor(origin);
  if (!redirectUri) return fail("not_registered");
  if (!deps.google) return fail("not_set_up", deps.problem);

  const reply = await exchangeCode({ google: deps.google, code, verifier: pending.verifier, redirectUri }, deps.fetchFn);
  if (!reply.ok) return fail(reply.error, reply.description);
  const account = reply.idToken ? accountFromIdToken(reply.idToken, deps.google.clientId) : null;
  if (!account) return fail("no_account");
  return saveGrant(pending.step, account, { scopes: reply.scopes, refreshToken: reply.refreshToken }, deps.google, deps);
}

async function saveGrant(
  step: GoogleStep,
  account: GoogleAccount,
  granted: { scopes: string[]; refreshToken: string | null },
  google: GoogleEnv,
  deps: GoogleDeps,
): Promise<Finished> {
  const fail = (error: string, detail: string | null = null): Finished => ({ step, error, detail });
  const existing = await deps.store.read();
  if (!existing.ok) return fail("save_failed", existing.error);
  const current = existing.value;
  if (current && current.sub !== account.sub) {
    return fail("other_account", `Connected: ${current.email}. This one: ${account.email}.`);
  }
  // prompt=consent makes Google send a refresh token each time; if it ever doesn't, the saved one still works.
  const sealedToken = granted.refreshToken ? sealToken(granted.refreshToken, google.tokenKey) : (current?.sealedToken ?? null);
  if (sealedToken === null) return fail("no_refresh_token");

  const saved = await deps.store.saveGrant(
    { sub: account.sub, email: account.email, hostedDomain: account.hostedDomain, scopes: granted.scopes, sealedToken },
    new Date(deps.now()),
  );
  if (!saved.ok) return fail("save_failed", saved.error);
  return stepGranted(step, granted.scopes) ? { step, error: null, detail: null } : fail("not_granted");
}

/** Runs the trial with a fresh access token, and saves its results for the page. */
export async function runTrial(deps: GoogleDeps): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await deps.isOwner())) return { ok: false, error: NOT_OWNER };
  if (!deps.google) return { ok: false, error: notSetUp(deps.problem) };
  const read = await deps.store.read();
  if (!read.ok) return { ok: false, error: read.error };
  const connection = read.value;
  if (!connection) return { ok: false, error: "Connect Google first." };
  const refreshToken = openToken(connection.sealedToken, deps.google.tokenKey);
  if (refreshToken === null) {
    return { ok: false, error: "Kernel can't open the saved connection (was GOOGLE_TOKEN_KEY changed?): disconnect, then connect again." };
  }

  const now = deps.now();
  const fresh = await refreshAccessToken({ google: deps.google, refreshToken }, deps.fetchFn);
  // A refresh lists every scope still granted: an admin may have taken some away since.
  const scopes = fresh.ok && fresh.scopes.length > 0 ? fresh.scopes : connection.scopes;
  const outcome = fresh.ok
    ? await runTrialChecks({ accessToken: fresh.accessToken, granted: scopes, calendarId: connection.calendarId, now }, deps.fetchFn)
    : failedTrial(fresh, connection.scopes, connection.calendarId);

  const saved = await deps.store.saveTrial({ checks: outcome.checks, calendarId: outcome.calendarId, scopes }, new Date(now));
  return saved.ok ? { ok: true } : { ok: false, error: `The trial ran, but Kernel couldn't save its results: ${saved.error}` };
}

/**
 * Revokes Kernel's access at Google, then deletes the connection, even when
 * Google doesn't confirm: then `note` says where to remove Kernel by hand.
 */
export async function disconnect(deps: GoogleDeps): Promise<{ ok: true; note: string | null } | { ok: false; error: string }> {
  if (!(await deps.isOwner())) return { ok: false, error: NOT_OWNER };
  // Off where Google isn't set up: a preview shares the production database, and
  // would delete production's connection without revoking it.
  if (!deps.google) {
    return { ok: false, error: `${notSetUp(deps.problem)} To cut Kernel off now, remove it at myaccount.google.com/connections.` };
  }
  const read = await deps.store.read();
  if (!read.ok) return { ok: false, error: read.error };
  if (!read.value) return { ok: true, note: null };

  const token = openToken(read.value.sealedToken, deps.google.tokenKey);
  let note: string | null = null;
  if (token === null) {
    note = `Kernel couldn't revoke its access at Google, so ${MANUAL_REMOVAL}`;
  } else {
    const revoked = await revokeToken(token, deps.fetchFn);
    // invalid_token: Google has already revoked it.
    if (!revoked.ok && revoked.error !== "invalid_token") note = `Google didn't confirm the revoke (${revoked.error}): ${MANUAL_REMOVAL}`;
  }

  const removed = await deps.store.remove();
  return removed.ok ? { ok: true, note } : { ok: false, error: removed.error };
}

const checkSchema = z.object({
  check: z.enum(TRIAL_CHECKS),
  status: z.enum(["works", "blocked", "error", "not_allowed"]),
  summary: z.string(),
  google: z
    .object({ httpStatus: z.number().nullable(), status: z.string().nullable(), reason: z.string().nullable(), message: z.string() })
    .nullable(),
  details: z.array(z.string()),
});
const lastTrialSchema = z.object({ checks: z.array(checkSchema) });

export interface GoogleStatus {
  /** What's wrong with the Google settings, by name; null when they're usable. */
  problem: string | null;
  error: string | null;
  connection: {
    email: string;
    hostedDomain: string | null;
    connectedAt: string;
    allowed: Record<GoogleStep, boolean>;
    lastTrialAt: string | null;
    /** The last trial's results; null when there's none, or it can't be read. */
    checks: CheckResult[] | null;
  } | null;
}

/** What the settings page shows: never the token. */
export async function readStatus(deps: GoogleDeps): Promise<GoogleStatus> {
  if (!(await deps.isOwner())) return { problem: null, error: NOT_OWNER, connection: null };
  const problem = deps.google ? null : deps.problem;
  const read = await deps.store.read();
  if (!read.ok) return { problem, error: read.error, connection: null };
  const connection = read.value;
  if (!connection) return { problem, error: null, connection: null };

  const trial = lastTrialSchema.safeParse(connection.lastTrial);
  return {
    problem,
    error: null,
    connection: {
      email: connection.email,
      hostedDomain: connection.hostedDomain,
      connectedAt: connection.connectedAt,
      allowed: Object.fromEntries(GOOGLE_STEPS.map((step) => [step, stepGranted(step, connection.scopes)])) as Record<GoogleStep, boolean>,
      lastTrialAt: connection.lastTrialAt,
      checks: trial.success ? trial.data.checks : null,
    },
  };
}
