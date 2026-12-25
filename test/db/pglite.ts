import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../supabase/migrations");

export type ApiRole = "anon" | "authenticated" | "service_role";

/**
 * Just enough of Supabase for the migrations to run in PGlite:
 * - its API roles, and the grants it gives them on every new public table
 *   (so a missing REVOKE in a migration shows up as a failing test);
 * - auth.uid(), written the way Supabase writes it;
 * - stand-ins for pg_cron, pg_net and Vault, which PGlite doesn't have. They
 *   only record what the migrations ask of them.
 */
const SUPABASE_STANDINS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $fn$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    )::uuid
  $fn$;

  create schema extensions;

  create schema cron;
  create table cron.job (
    jobid bigint generated always as identity primary key,
    jobname text unique not null,
    schedule text not null,
    command text not null
  );
  create table cron.job_run_details (end_time timestamptz);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint
  language sql as $fn$
    insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
    on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
    returning jobid
  $fn$;

  create schema net;
  create table net.requests (
    id bigint generated always as identity primary key,
    url text,
    body jsonb,
    headers jsonb,
    timeout_milliseconds integer
  );
  create function net.http_post(
    url text,
    body jsonb default '{}'::jsonb,
    params jsonb default '{}'::jsonb,
    headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds integer default 2000
  ) returns bigint
  language sql as $fn$
    insert into net.requests (url, body, headers, timeout_milliseconds)
    values (url, body, headers, timeout_milliseconds)
    returning id
  $fn$;

  create schema vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
`;

/** pg_cron, pg_net and Vault can't be installed in PGlite; the stand-ins above replace them. */
function withoutUnavailableExtensions(sql: string): string {
  return sql.replace(
    /create extension if not exists (?:pg_cron|pg_net|supabase_vault)\b[^;]*;/gi,
    "/* extension replaced by a test stand-in */",
  );
}

async function migrationFiles(): Promise<string[]> {
  const names = await readdir(MIGRATIONS_DIR);
  return names.filter((name) => name.endsWith(".sql")).sort();
}

/** A fresh in-memory Postgres with every migration in supabase/migrations applied, oldest first. */
export async function createTestDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STANDINS);
  for (const name of await migrationFiles()) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");
    try {
      await db.exec(withoutUnavailableExtensions(sql));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Migration ${name} failed: ${message}`);
    }
  }
  return db;
}

/**
 * Runs `work` in a transaction as one of Supabase's API roles, signed in as
 * `userId` when given (the JWT's `sub` claim), the way PostgREST does.
 */
export function asRole<T>(
  db: PGlite,
  role: ApiRole,
  userId: string | null,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (userId !== null) {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role }),
      ]);
    }
    return work(tx);
  });
}

/** Row count of a table or view as `role`. */
export async function countAs(
  db: PGlite,
  role: ApiRole,
  userId: string | null,
  relation: string,
): Promise<number> {
  const result = await asRole(db, role, userId, (tx) =>
    tx.query<{ n: number }>(`select count(*)::int as n from public.${relation}`),
  );
  return result.rows[0]?.n ?? 0;
}
