import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, createTestDatabase } from "./pglite";

const SYNC_URL = "https://example.test/api/sync/codeforces";
const SECRET = "a-test-secret-that-is-long-enough-0123456789";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
}, 30_000);

interface Job {
  schedule: string;
  command: string;
}

async function job(name: string): Promise<Job | undefined> {
  const { rows } = await db.query<Job>("select schedule, command from cron.job where jobname = $1", [
    name,
  ]);
  return rows[0];
}

/** Calls the cron job's function with the given Vault secrets, then undoes everything. */
function invokeWithSecrets(secrets: Record<string, string>) {
  return db.transaction(async (tx: Transaction) => {
    for (const [name, value] of Object.entries(secrets)) {
      await tx.query("insert into vault.decrypted_secrets (name, decrypted_secret) values ($1, $2)", [
        name,
        value,
      ]);
    }
    const call = await tx.query<{ id: number | null }>(
      "select private.invoke_codeforces_sync() as id",
    );
    const requests = await tx.query<{
      url: string;
      headers: Record<string, string>;
      body: unknown;
      timeout_milliseconds: number;
    }>("select url, headers, body, timeout_milliseconds from net.requests");
    await tx.rollback();
    return { id: call.rows[0]?.id ?? null, requests: requests.rows };
  });
}

describe("the Codeforces sync schedule", () => {
  it("runs private.invoke_codeforces_sync() every 10 minutes", async () => {
    expect(await job("codeforces-sync")).toEqual({
      schedule: "*/10 * * * *",
      command: "select private.invoke_codeforces_sync()",
    });
  });

  it("clears cron run history older than 7 days once a day", async () => {
    const cleanup = await job("cron-history-cleanup");
    expect(cleanup?.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(cleanup?.command).toBe(
      "delete from cron.job_run_details where end_time < now() - interval '7 days'",
    );
  });

  it("sends nothing until both Vault secrets exist", async () => {
    expect(await invokeWithSecrets({})).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ cf_sync_url: SYNC_URL })).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ cf_sync_secret: SECRET })).toEqual({ id: null, requests: [] });
  });

  it("POSTs to the route with the bearer secret, waiting longer than the route's 60 s limit", async () => {
    const { id, requests } = await invokeWithSecrets({
      cf_sync_url: SYNC_URL,
      cf_sync_secret: SECRET,
    });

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
    // The grant itself: a call would fail on schema access alone, with or
    // without the REVOKE, so only this catches a lost REVOKE.
    const { rows } = await db.query<{ allowed: boolean }>(
      "select has_function_privilege($1, 'private.invoke_codeforces_sync()', 'execute') as allowed",
      [role],
    );
    expect(rows[0]?.allowed).toBe(false);
    await expect(
      asRole(db, role, null, (tx) => tx.query("select private.invoke_codeforces_sync()")),
    ).rejects.toThrow(/permission denied/);
  });
});
