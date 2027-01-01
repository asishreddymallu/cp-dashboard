import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Planner part 3, round 1: the Classroom import's and the calendar sync's
 * bookkeeping. Imported tasks are ordinary pl_tasks; these tables are the
 * server's only, as pl_google_connection is: no signed-in role reads them,
 * the owner included.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const DS = "11111111-1111-4111-8111-111111111111";
const TASK = "22222222-2222-4222-8222-222222222222";
const SYNC_URL = "https://example.test/api/sync/google";
const SECRET = "a-test-secret-that-is-long-enough-0123456789";
const TABLES = ["pl_classroom_courses", "pl_classroom_work", "pl_calendar_events"] as const;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.pl_courses (id, code, name, short_name, colour) values ('${DS}', 'CS2233', 'Data Structures', 'DS', 'blue');
    insert into public.pl_tasks (id, course_id, kind, title, due_at, source)
    values ('${TASK}', '${DS}', 'assignment', 'Assignment 3', '2027-01-08T18:29:00Z', 'classroom');
    insert into public.pl_classroom_courses (classroom_id, name, section, created_in_classroom, course_id)
    values ('c1', 'CS2233: Data Structures', 'Jan 2027', '2026-12-28T05:00:00Z', '${DS}');
    insert into public.pl_classroom_work (coursework_id, classroom_id, task_id, title, due_at, due_all_day)
    values ('w1', 'c1', '${TASK}', 'Assignment 3', '2027-01-08T18:29:00Z', false);
    insert into public.pl_calendar_events (task_id, event_id, start_at, end_at, task_synced_at, event_updated_at)
    values ('${TASK}', 'evt1', '2027-01-08T18:14:00Z', '2027-01-08T18:29:00Z', now(), now());
  `);
}, 30_000);

/** Runs `work` as the server's secret key, then undoes it. */
function asServer<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "service_role", null, async (tx) => {
    const result = await work(tx);
    await tx.rollback();
    return result;
  });
}

/** The error's message when the server can't run `sql`, or null. */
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

describe("who reads the sync's bookkeeping", () => {
  it.each(TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(TABLES.flatMap((table) => [[table, "not the owner", STRANGER], [table, "the owner", OWNER]] as const))(
    "signed in as %s: %s is refused too",
    async (table, _, user) => {
      await expect(countAs(db, "authenticated", user, table)).rejects.toThrow(/permission denied/);
    },
  );

  it.each(TABLES)("the secret key (service_role) reads %s", async (table) => {
    const count = await asServer(async (tx) => (await tx.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]?.n);
    expect(count).toBe(1);
  });

  it("has row-level security on every table, with no policies", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any($1) order by 1
    `, [[...TABLES]]);
    expect(rows).toEqual([...TABLES].sort().map((relname) => ({ relname, rls: true, policies: 0 })));
  });
});

describe("what the tables accept", () => {
  it("pl_tasks takes 'classroom' as a task's source", async () => {
    expect(await refusal(`update public.pl_tasks set source = 'classroom'`)).toBeNull();
    expect(await refusal(`update public.pl_tasks set source = 'gmail'`)).toMatch(/pl_tasks_source_check/);
  });

  it("a Classroom course is decided auto, include or skip", async () => {
    expect(await refusal(`update public.pl_classroom_courses set decision = 'skip'`)).toBeNull();
    expect(await refusal(`update public.pl_classroom_courses set decision = 'maybe'`)).toMatch(/pl_classroom_courses_decision_check/);
  });

  it("remembers each coursework id once, and each task once", async () => {
    expect(await refusal(`insert into public.pl_classroom_work (coursework_id, classroom_id, title, due_at, due_all_day) values ('w1', 'c1', 'Again', now(), false)`)).toMatch(/pl_classroom_work_pkey/);
    expect(await refusal(`insert into public.pl_classroom_work (coursework_id, classroom_id, task_id, title, due_at, due_all_day) values ('w2', 'c1', '${TASK}', 'Other', now(), false)`)).toMatch(/pl_classroom_work_task_id_key/);
  });

  it("remembers when the import made a task, after the task is deleted for good", async () => {
    const kept = await asServer(async (tx) => {
      await tx.exec(`
        update public.pl_classroom_work set task_created_at = '2027-01-05T04:30:00Z' where coursework_id = 'w1';
        delete from public.pl_calendar_events;
        delete from public.pl_tasks where id = '${TASK}';
      `);
      return (await tx.query<{ task_id: string | null; made: string | null }>(
        "select task_id, task_created_at::text as made from public.pl_classroom_work where coursework_id = 'w1'",
      )).rows[0];
    });
    expect(kept).toEqual({ task_id: null, made: "2027-01-05 04:30:00+00" });
  });

  it("keeps coursework waiting for a course: no task yet", async () => {
    expect(await refusal(`insert into public.pl_classroom_work (coursework_id, classroom_id, title, due_at, due_all_day) values ('w3', 'c1', 'Lab 1', now(), true)`)).toBeNull();
  });

  it("an event is timed (start and end) or all-day (a day), never both or neither", async () => {
    expect(await refusal(`update public.pl_calendar_events set start_at = null, end_at = null, all_day = '2027-01-08'`)).toBeNull();
    expect(await refusal(`update public.pl_calendar_events set all_day = '2027-01-08'`)).toMatch(/pl_calendar_events_time_check/);
    expect(await refusal(`update public.pl_calendar_events set start_at = null, end_at = null`)).toMatch(/pl_calendar_events_time_check/);
    expect(await refusal(`update public.pl_calendar_events set end_at = start_at - interval '1 minute'`)).toMatch(/pl_calendar_events_time_check/);
  });

  it("maps one event to one task", async () => {
    expect(await refusal(`insert into public.pl_calendar_events (task_id, event_id, all_day, task_synced_at, event_updated_at) select id, 'evt1', '2027-01-09', now(), now() from public.pl_courses limit 0`)).toBeNull();
    const other = "33333333-3333-4333-8333-333333333333";
    expect(await refusal(`
      insert into public.pl_tasks (id, kind, title) values ('${other}', 'task', 'Read');
      insert into public.pl_calendar_events (task_id, event_id, all_day, task_synced_at, event_updated_at) values ('${other}', 'evt1', '2027-01-09', now(), now());
    `)).toMatch(/pl_calendar_events_event_id_key/);
  });

  it("the connection keeps the calendar's sync token, the lease and the last runs", async () => {
    expect(await refusal(`
      insert into public.pl_google_connection (google_sub, email, refresh_token) values ('1', 'owner@iith.ac.in', 'v1.a.b.c');
      update public.pl_google_connection set calendar_sync_token = 'tok', sync_lease_until = now(),
        last_import_at = now(), last_import = '{}', last_sync_at = now(), last_sync = '{}';
    `)).toBeNull();
  });
});

/** Calls the cron job's function with the given Vault secrets, then undoes everything. */
function invokeWithSecrets(secrets: Record<string, string>) {
  return db.transaction(async (tx: Transaction) => {
    for (const [name, value] of Object.entries(secrets)) {
      await tx.query("insert into vault.decrypted_secrets (name, decrypted_secret) values ($1, $2)", [name, value]);
    }
    const call = await tx.query<{ id: number | null }>("select private.invoke_google_sync() as id");
    const requests = await tx.query<{ url: string; headers: Record<string, string>; body: unknown; timeout_milliseconds: number }>(
      "select url, headers, body, timeout_milliseconds from net.requests",
    );
    await tx.rollback();
    return { id: call.rows[0]?.id ?? null, requests: requests.rows };
  });
}

describe("the Google sync schedule", () => {
  it("runs private.invoke_google_sync() every 10 minutes, 5 minutes after the Codeforces sync", async () => {
    const { rows } = await db.query<{ schedule: string; command: string }>(
      "select schedule, command from cron.job where jobname = 'google-sync'",
    );
    expect(rows).toEqual([{ schedule: "5-59/10 * * * *", command: "select private.invoke_google_sync()" }]);
  });

  it("sends nothing until the route's address and the cron secret are in Vault", async () => {
    expect(await invokeWithSecrets({})).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ google_sync_url: SYNC_URL })).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ cf_sync_secret: SECRET })).toEqual({ id: null, requests: [] });
  });

  it("POSTs to the route with the cron secret as bearer, waiting longer than the route's 60 s", async () => {
    const { id, requests } = await invokeWithSecrets({ google_sync_url: SYNC_URL, cf_sync_secret: SECRET });

    expect(id).not.toBeNull();
    expect(requests).toEqual([
      {
        url: SYNC_URL,
        headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
        body: {},
        timeout_milliseconds: 70_000,
      },
    ]);
  });

  it.each(["anon", "authenticated", "service_role"] as const)("can't be called by %s", async (role) => {
    const { rows } = await db.query<{ allowed: boolean }>(
      "select has_function_privilege($1, 'private.invoke_google_sync()', 'execute') as allowed",
      [role],
    );
    expect(rows[0]?.allowed).toBe(false);
  });
});
