import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason, writeFailure } from "@/lib/supabase/reason";

/*
 * pl_google_connection, the one Google account Kernel is connected to
 * (Planner part 3, phase 0). Only the secret key reads or writes it: nobody
 * signed in can, the owner included, so every read goes through the server.
 */

const TABLE = "pl_google_connection";
const ONE_ROW = 1;
const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so Google can't be connected.";
const GONE = "Google isn't connected any more: reload the page.";

export interface Connection {
  sub: string;
  email: string;
  hostedDomain: string | null;
  scopes: string[];
  /** The refresh token, sealed (token-crypto.ts): for the server only, never the page. */
  sealedToken: string;
  calendarId: string | null;
  /** The last trial's results as stored: connection.ts reads them. */
  lastTrial: unknown;
  lastTrialAt: string | null;
  connectedAt: string;
}

/** What a step's grant saves: who, what Google granted, and the sealed refresh token. */
export interface Grant {
  sub: string;
  email: string;
  hostedDomain: string | null;
  scopes: string[];
  sealedToken: string;
}

export interface TrialRecord {
  checks: unknown;
  calendarId: string | null;
  scopes: string[];
}

export type Stored<T> = { ok: true; value: T } | { ok: false; error: string };

export interface GoogleStore {
  read(): Promise<Stored<Connection | null>>;
  saveGrant(grant: Grant, at: Date): Promise<Stored<null>>;
  saveTrial(trial: TrialRecord, at: Date): Promise<Stored<null>>;
  remove(): Promise<Stored<null>>;
}

interface Row {
  google_sub: string;
  email: string;
  hosted_domain: string | null;
  scopes: string[] | null;
  refresh_token: string;
  kernel_calendar_id: string | null;
  last_trial: unknown;
  last_trial_at: string | null;
  connected_at: string;
}

const COLUMNS =
  "google_sub, email, hosted_domain, scopes, refresh_token, kernel_calendar_id, last_trial, last_trial_at, connected_at";

/** The store, on `client` holding the secret key; with none, every call says so. */
export function createSupabaseGoogleStore(client: SupabaseClient | null): GoogleStore {
  const done = (reply: { error: { message?: string } | null; status: number }): Stored<null> => {
    const failure = writeFailure(reply);
    return failure === null ? { ok: true, value: null } : { ok: false, error: failure };
  };

  return {
    async read() {
      if (!client) return { ok: false, error: NO_SECRET_KEY };
      const { data, error, status } = await client.from(TABLE).select(COLUMNS).eq("id", ONE_ROW).maybeSingle<Row>();
      if (error) return { ok: false, error: supabaseReason(error, status) };
      return { ok: true, value: data ? connectionOf(data) : null };
    },

    async saveGrant(grant, at) {
      if (!client) return { ok: false, error: NO_SECRET_KEY };
      const row = {
        id: ONE_ROW,
        google_sub: grant.sub,
        email: grant.email,
        hosted_domain: grant.hostedDomain,
        scopes: grant.scopes,
        refresh_token: grant.sealedToken,
        connected_at: at.toISOString(),
        updated_at: at.toISOString(),
      };
      // On the one row, only these columns change: the Kernel calendar and the last trial stay.
      return done(await client.from(TABLE).upsert(row, { onConflict: "id" }));
    },

    async saveTrial(trial, at) {
      if (!client) return { ok: false, error: NO_SECRET_KEY };
      const reply = await client
        .from(TABLE)
        .update({
          last_trial: { checks: trial.checks },
          last_trial_at: at.toISOString(),
          kernel_calendar_id: trial.calendarId,
          scopes: trial.scopes,
          updated_at: at.toISOString(),
        })
        .eq("id", ONE_ROW)
        .select("id");
      const failed = done(reply);
      if (!failed.ok) return failed;
      return Array.isArray(reply.data) && reply.data.length > 0 ? failed : { ok: false, error: GONE };
    },

    async remove() {
      if (!client) return { ok: false, error: NO_SECRET_KEY };
      return done(await client.from(TABLE).delete().eq("id", ONE_ROW));
    },
  };
}

function connectionOf(row: Row): Connection {
  return {
    sub: row.google_sub,
    email: row.email,
    hostedDomain: row.hosted_domain,
    scopes: row.scopes ?? [],
    sealedToken: row.refresh_token,
    calendarId: row.kernel_calendar_id,
    lastTrial: row.last_trial,
    lastTrialAt: row.last_trial_at,
    connectedAt: row.connected_at,
  };
}
