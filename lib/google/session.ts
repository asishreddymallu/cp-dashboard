import "server-only";
import type { GoogleEnv } from "@/lib/env";
import type { FetchFn } from "@/lib/probe/run";
import { googleApi, type Api } from "./api";
import { sortTokenFailure } from "./errors";
import { refreshAccessToken } from "./oauth";
import type { Connection, GoogleStore } from "./store";
import { openToken } from "./token-crypto";

/*
 * A run's way into Google (Planner part 3, round 1): the stored connection,
 * its token opened and traded for a fresh access token, never stored. The
 * caller checks who asked: the owner, or the schedule's bearer secret.
 */

export type Session = { ok: true; api: Api; scopes: string[]; connection: Connection } | { ok: false; error: string };

interface SessionDeps {
  google: GoogleEnv | null;
  problem: string | null;
  store: GoogleStore;
  fetchFn: FetchFn;
}

export async function openSession({ google, problem, store, fetchFn }: SessionDeps): Promise<Session> {
  if (!google) return { ok: false, error: `Google isn't set up here: ${problem ?? "check the Google settings"}.` };
  const read = await store.read();
  if (!read.ok) return { ok: false, error: read.error };
  const connection = read.value;
  if (!connection) return { ok: false, error: "Connect Google first, on Planner settings." };
  const refreshToken = openToken(connection.sealedToken, google.tokenKey);
  if (refreshToken === null) {
    return { ok: false, error: "Kernel can't open the saved connection (was GOOGLE_TOKEN_KEY changed?): disconnect, then connect again." };
  }
  const fresh = await refreshAccessToken({ google, refreshToken }, fetchFn);
  if (!fresh.ok) return { ok: false, error: `${sortTokenFailure(fresh).summary} (${fresh.error})` };
  return {
    ok: true,
    api: googleApi(fresh.accessToken, fetchFn),
    // A refresh lists every scope still granted: an admin may have taken some away since.
    scopes: fresh.scopes.length > 0 ? fresh.scopes : connection.scopes,
    connection,
  };
}
