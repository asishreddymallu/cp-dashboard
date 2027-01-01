import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { GoogleEnv } from "@/lib/env";
import { fetchWithTimeout, parseJson, PROBE_TIMEOUT_MS, type FetchFn } from "@/lib/probe/run";
import { GOOGLE_STEPS, requestScopes, type GoogleStep } from "./steps";

/*
 * Google's OAuth web-server flow for the Planner's Google trial (part 3,
 * phase 0): Kernel is a confidential client (it holds a client secret), and
 * also sends PKCE and a state, kept in a short-lived httpOnly cookie. Login
 * stays GitHub-only: this connects a Google account, it doesn't sign anyone in.
 */

export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const CALLBACK_PATH = "/api/google/callback";

/** The origins whose callbacks are registered in Google Cloud Console; Google allows no wildcards. */
const REGISTERED_ORIGINS: ReadonlySet<string> = new Set([
  "https://kernel-asish.vercel.app",
  "https://cp-dashboard-mu.vercel.app",
  "http://localhost:3000",
]);

/** The cookie that carries a request's state and PKCE verifier to the callback. */
export const PENDING_COOKIE = "kernel_google_oauth";
/** How long a request to Google stays answerable: long enough to read a consent screen. */
export const PENDING_MAX_AGE_MS = 10 * 60_000;
/** A clock a little ahead on the next request doesn't throw a fresh cookie out. */
const CLOCK_SKEW_MS = 60_000;
const RANDOM_BYTES = 32;

/** What went wrong at Google, in its own words where it gave them. */
export interface GoogleFailure {
  ok: false;
  /** The HTTP status, or null when there was no reply. */
  status: number | null;
  /** Google's error code (invalid_grant, admin_policy_enforced, …), or network_error, timeout, unexpected_response. */
  error: string;
  description: string | null;
}

export type TokenReply =
  | { ok: true; accessToken: string; refreshToken: string | null; scopes: string[]; idToken: string | null }
  | GoogleFailure;

/** The callback on this origin, or null when Google Cloud doesn't list it (a preview's address, say). */
export function redirectUriFor(origin: string): string | null {
  return REGISTERED_ORIGINS.has(origin) ? `${origin}${CALLBACK_PATH}` : null;
}

export interface AuthRequest {
  url: string;
  state: string;
  verifier: string;
}

interface AuthRequestInput {
  clientId: string;
  redirectUri: string;
  step: GoogleStep;
  /** The connected account's email, so Google offers the same account. */
  loginHint: string | null;
}

/**
 * Where to send you to ask Google for a step: a code, offline (for a refresh
 * token), always with the consent screen (so Google sends one each time), on
 * top of what was granted before.
 */
export function newAuthRequest({ clientId, redirectUri, step, loginHint }: AuthRequestInput): AuthRequest {
  const state = randomBytes(RANDOM_BYTES).toString("base64url");
  const verifier = randomBytes(RANDOM_BYTES).toString("base64url");
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: requestScopes(step).join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  if (loginHint) params.set("login_hint", loginHint);
  return { url: `${AUTH_URL}?${params.toString()}`, state, verifier };
}

const RANDOM = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const pendingSchema = z.object({
  state: RANDOM,
  verifier: RANDOM,
  step: z.enum(GOOGLE_STEPS),
  startedAt: z.number().int(),
});

/** A request to Google that hasn't come back yet. */
export type Pending = z.infer<typeof pendingSchema>;

export function pendingToCookie(pending: Pending): string {
  return Buffer.from(JSON.stringify(pending)).toString("base64url");
}

/** The pending request in the cookie, or null when there's none, it's garbled, or it's too old to answer. */
export function pendingFromCookie(value: string | undefined, now: number): Pending | null {
  if (!value) return null;
  const parsed = pendingSchema.safeParse(parseJson(Buffer.from(value, "base64url").toString("utf8")));
  if (!parsed.success) return null;
  const age = now - parsed.data.startedAt;
  return age > PENDING_MAX_AGE_MS || age < -CLOCK_SKEW_MS ? null : parsed.data;
}

/** Whether the state Google sent back is the one this browser was given, compared in constant time. */
export function statesMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

interface CodeInput {
  google: GoogleEnv;
  code: string;
  verifier: string;
  redirectUri: string;
}

/** Trades the callback's code for tokens. */
export function exchangeCode({ google, code, verifier, redirectUri }: CodeInput, fetchFn: FetchFn = fetch): Promise<TokenReply> {
  return postForm(
    TOKEN_URL,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: google.clientId,
      client_secret: google.clientSecret,
    },
    fetchFn,
  ).then(readTokenReply);
}

/** Trades the stored refresh token for a fresh access token; the access token is never stored. */
export function refreshAccessToken(
  { google, refreshToken }: { google: GoogleEnv; refreshToken: string },
  fetchFn: FetchFn = fetch,
): Promise<TokenReply> {
  return postForm(
    TOKEN_URL,
    { grant_type: "refresh_token", refresh_token: refreshToken, client_id: google.clientId, client_secret: google.clientSecret },
    fetchFn,
  ).then(readTokenReply);
}

/** Revokes the grant at Google: every scope Kernel was given, for this account. */
export async function revokeToken(token: string, fetchFn: FetchFn = fetch): Promise<{ ok: true } | GoogleFailure> {
  const reply = await postForm(REVOKE_URL, { token }, fetchFn);
  if ("failure" in reply) return reply.failure;
  return reply.status === 200 ? { ok: true } : failureFrom(reply);
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  id_token: z.string().min(1).optional(),
});

const errorSchema = z.object({ error: z.string().min(1), error_description: z.string().optional() });

interface Reply {
  status: number;
  body: unknown;
}

async function postForm(url: string, form: Record<string, string>, fetchFn: FetchFn): Promise<Reply | { failure: GoogleFailure }> {
  try {
    const response = await fetchWithTimeout(fetchFn, url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
    });
    return { status: response.status, body: parseJson(await response.text()) };
  } catch (error: unknown) {
    return { failure: unreachable(error) };
  }
}

function readTokenReply(reply: Reply | { failure: GoogleFailure }): TokenReply {
  if ("failure" in reply) return reply.failure;
  const tokens = tokenSchema.safeParse(reply.body);
  if (reply.status !== 200 || !tokens.success) return failureFrom(reply);
  return {
    ok: true,
    accessToken: tokens.data.access_token,
    refreshToken: tokens.data.refresh_token ?? null,
    scopes: (tokens.data.scope ?? "").split(" ").filter(Boolean),
    idToken: tokens.data.id_token ?? null,
  };
}

/** Google's own error and description when it sent them. */
function failureFrom({ status, body }: Reply): GoogleFailure {
  const error = errorSchema.safeParse(body);
  if (error.success) return { ok: false, status, error: error.data.error, description: error.data.error_description ?? null };
  return { ok: false, status, error: "unexpected_response", description: `HTTP ${status} with a body that isn't Google's JSON.` };
}

/** No reply at all: a timeout, or the network. */
export function unreachable(error: unknown): GoogleFailure {
  const isTimeout = error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError");
  if (isTimeout) return { ok: false, status: null, error: "timeout", description: `No answer from Google within ${PROBE_TIMEOUT_MS / 1000} s.` };
  return { ok: false, status: null, error: "network_error", description: error instanceof Error ? error.message : "Unknown error" };
}

const ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;

const claimsSchema = z.object({
  iss: z.enum(ISSUERS),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  email: z.string().min(3).max(320).includes("@"),
  email_verified: z.literal(true),
  hd: z.string().min(1).max(253).optional(),
});

export interface GoogleAccount {
  sub: string;
  email: string;
  /** The Workspace domain (iith.ac.in), or null for a personal account. */
  hostedDomain: string | null;
}

/**
 * The account an ID token names, or null when it isn't for this client. The
 * token came straight from Google's token endpoint over TLS, in reply to this
 * client's secret, so its signature needn't be checked (OpenID Connect 3.1.3.7);
 * its issuer and audience are.
 */
export function accountFromIdToken(idToken: string, clientId: string): GoogleAccount | null {
  const [, payload, ...rest] = idToken.split(".");
  if (!payload || rest.length !== 1 || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
  const claims = claimsSchema.safeParse(parseJson(Buffer.from(payload, "base64url").toString("utf8")));
  if (!claims.success || claims.data.aud !== clientId) return null;
  return { sub: claims.data.sub, email: claims.data.email, hostedDomain: claims.data.hd ?? null };
}
