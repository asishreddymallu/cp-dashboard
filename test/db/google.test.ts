import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Planner part 3, phase 0: pl_google_connection, the one Google account
 * Kernel is connected to. It holds the encrypted refresh token, so nobody
 * signed in reads it, not even the owner: only the server's secret key
 * (service_role) does, and the page asks the server.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
/** A token as lib/google/token-crypto.ts seals it: version, IV, tag, ciphertext. */
const SEALED = "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB.CCCCCCCC";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.pl_google_connection (google_sub, email, hosted_domain, scopes, refresh_token)
    values ('1234567890', 'owner@iith.ac.in', 'iith.ac.in', '{openid,email}', '${SEALED}');
  `);
}, 30_000);

/** Runs `work` as the server's secret key, then undoes it, so each test starts clean. */
function asServer<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "service_role", null, async (tx) => {
    const result = await work(tx);
    await tx.rollback();
    return result;
  });
}

/** Whether the server can run `sql`: the error's message when the database refuses it. */
function refusal(sql: string): Promise<string | null> {
  return asServer(async (tx) => {
    try {
      await tx.exec(sql);
      return null;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
  });
}

const connection = (columns: string, values: string) =>
  `insert into public.pl_google_connection (${columns}) values (${values})`;

describe("who reads and writes pl_google_connection", () => {
  it("signed out (anon) is refused", async () => {
    await expect(countAs(db, "anon", null, "pl_google_connection")).rejects.toThrow(/permission denied/);
  });

  it.each([
    ["not the owner", STRANGER],
    ["the owner", OWNER],
  ])("signed in as %s is refused too: the page asks the server", async (_, user) => {
    await expect(countAs(db, "authenticated", user, "pl_google_connection")).rejects.toThrow(/permission denied/);
  });

  it("the owner can't insert, update or delete it", async () => {
    for (const statement of [
      `insert into public.pl_google_connection default values`,
      `update public.pl_google_connection set updated_at = now()`,
      `delete from public.pl_google_connection`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lets the secret key (service_role) read and write it", async () => {
    const saved = await asServer(async (tx) => {
      await tx.exec(`
        update public.pl_google_connection
        set scopes = '{openid,email,https://www.googleapis.com/auth/calendar.app.created}',
            kernel_calendar_id = 'abc@group.calendar.google.com',
            last_trial = '{"checks": []}', last_trial_at = now();
      `);
      const { rows } = await tx.query<{ email: string; scopes: string[] }>(
        "select email, scopes from public.pl_google_connection",
      );
      return rows;
    });
    expect(saved).toEqual([
      { email: "owner@iith.ac.in", scopes: ["openid", "email", "https://www.googleapis.com/auth/calendar.app.created"] },
    ]);
  });

  it("has row-level security on, with no policies, so only service_role (which bypasses it) gets in", async () => {
    const { rows } = await db.query<{ rls: boolean; policies: number }>(`
      select c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'pl_google_connection'
    `);
    expect(rows).toEqual([{ rls: true, policies: 0 }]);
  });
});

describe("what pl_google_connection accepts", () => {
  it("holds one connection: a second row is refused", async () => {
    const columns = "google_sub, email, refresh_token";
    expect(await refusal(connection(columns, `'999', 'other@gmail.com', '${SEALED}'`))).toMatch(
      /pl_google_connection_pkey/,
    );
    expect(await refusal(connection(`id, ${columns}`, `2, '999', 'other@gmail.com', '${SEALED}'`))).toMatch(
      /pl_google_connection_id_check/,
    );
  });

  it("refuses a refresh token that isn't sealed", async () => {
    expect(
      await refusal(`update public.pl_google_connection set refresh_token = '1//0gExampleRefreshToken-abc'`),
    ).toMatch(/pl_google_connection_refresh_token_check/);
  });

  it("refuses an empty account id or an email without an @", async () => {
    expect(await refusal(`update public.pl_google_connection set google_sub = ''`)).toMatch(
      /pl_google_connection_google_sub_check/,
    );
    expect(await refusal(`update public.pl_google_connection set email = 'owner'`)).toMatch(
      /pl_google_connection_email_check/,
    );
  });

  it("keeps a trial's results and its time together", async () => {
    expect(await refusal(`update public.pl_google_connection set last_trial = '{}'`)).toMatch(
      /pl_google_connection_trial_complete/,
    );
  });
});
