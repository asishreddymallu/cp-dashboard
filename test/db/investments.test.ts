import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Money, round 2: Investments. NSE's symbol lists, trades, splits and bonus
 * issues, dividends, and the prices the scheduled run keeps (daily closes,
 * the latest quote, the market days it looked for, and its own state).
 * Access is every module's: signed out nothing, the owner reads, and only
 * the server's secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const INVESTING = "11111111-1111-4111-8111-111111111111";
const REPAID = "22222222-2222-4222-8222-222222222222";
const BOUGHT = "33333333-3333-4333-8333-333333333333";
const SOLD = "44444444-4444-4444-8444-444444444444";
const SPLIT = "55555555-5555-4555-8555-555555555555";
const DIVIDEND = "66666666-6666-4666-8666-666666666666";
const UNUSED = "77777777-7777-4777-8777-777777777777";
const SYNC_URL = "https://example.test/api/sync/prices";
const SECRET = "a-test-secret-that-is-long-enough-0123456789";

/** Each table, its rows in the test, and a column to try updating. */
const TABLES = [
  ["mn_symbols", 3, "refreshed_at"],
  ["mn_trades", 2, "updated_at"],
  ["mn_corporate_actions", 1, "updated_at"],
  ["mn_dividends", 1, "updated_at"],
  ["mn_closes", 2, "fetched_at"],
  ["mn_quotes", 1, "fetched_at"],
  ["mn_market_days", 2, "fetched_at"],
  ["mn_price_state", 1, "last_run_at"],
] as const;

let db: PGlite;
/** Each table's rows once the migrations ran, before the test's own rows. */
let rowsAtStart: Record<string, number>;

beforeAll(async () => {
  db = await createTestDatabase();
  rowsAtStart = await countAll();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.mn_family_loan (id, day, kind, amount_paise, purpose, note) values
      ('${INVESTING}', '2027-01-02', 'borrowed', 2000000, 'investing', 'NIFTYBEES'),
      ('${REPAID}', '2027-01-20', 'repaid', 500000, null, null);
    insert into public.mn_symbols (symbol, isin, name, kind, series) values
      ('RELIANCE', 'INE002A01018', 'Reliance Industries Limited', 'equity', 'EQ'),
      ('M&M', 'INE101A01026', 'Mahindra & Mahindra Limited', 'equity', 'EQ'),
      ('NIFTYBEES', 'INF204KB14I2', 'Nippon India ETF Nifty 50 BeES', 'etf', null);
    -- 10 NIFTYBEES at ₹289.26 with the loan's money, 4 sold later; a 1 → 5 split of RELIANCE.
    insert into public.mn_trades (id, day, symbol, side, quantity, price_paise, charges_paise, note, loan_id) values
      ('${BOUGHT}', '2027-01-04', 'NIFTYBEES', 'buy', 10, 28926, 1593, null, '${INVESTING}'),
      ('${SOLD}', '2027-01-15', 'NIFTYBEES', 'sell', 4, 29500, 1200, 'booked some', null);
    insert into public.mn_corporate_actions (id, symbol, day, kind, per_held, new_shares) values
      ('${SPLIT}', 'RELIANCE', '2027-03-01', 'split', 1, 5);
    insert into public.mn_dividends (id, symbol, day, amount_paise) values
      ('${DIVIDEND}', 'NIFTYBEES', '2027-02-10', 1200);
    insert into public.mn_closes (symbol, day, close_paise, source) values
      ('NIFTYBEES', '2027-01-04', 28926, 'nse'), ('NIFTYBEES', '2027-01-05', 29010, 'yahoo');
    insert into public.mn_quotes (symbol, price_paise, prev_close_paise, market_at, source) values
      ('NIFTYBEES', 29100, 29010, '2027-01-06T05:30:00Z', 'yahoo');
    insert into public.mn_market_days (day, open) values ('2027-01-04', true), ('2027-01-26', false);
  `);
}, 30_000);

async function countAll(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [table] of TABLES) {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
    counts[table] = rows[0]?.n ?? -1;
  }
  return counts;
}

/** Runs `work` as the server's secret key, then undoes it, so each test starts clean. */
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

const symbol = (values: string) => `insert into public.mn_symbols (symbol, isin, name, kind, series) values ${values}`;
const trade = (values: string) =>
  `insert into public.mn_trades (id, day, symbol, side, quantity, price_paise, charges_paise, note, loan_id) values ${values}`;
const action = (values: string) =>
  `insert into public.mn_corporate_actions (id, symbol, day, kind, per_held, new_shares) values ${values}`;
const dividend = (values: string) => `insert into public.mn_dividends (id, symbol, day, amount_paise, note) values ${values}`;
const close = (values: string) => `insert into public.mn_closes (symbol, day, close_paise, source) values ${values}`;
const quote = (values: string) =>
  `insert into public.mn_quotes (symbol, price_paise, prev_close_paise, market_at, source) values ${values}`;

describe("who reads and writes the investment tables", () => {
  it.each(TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(TABLES)("signed in, not the owner: %s shows no rows", async (table) => {
    expect(await countAs(db, "authenticated", STRANGER, table)).toBe(0);
  });

  it.each(TABLES)("signed in as the owner: %s shows its %i rows", async (table, rows) => {
    expect(await countAs(db, "authenticated", OWNER, table)).toBe(rows);
  });

  it.each(TABLES)("the owner can't insert, update or delete %s", async (table, _, column) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set ${column} = now()`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the secret key (service_role) write all eight", async () => {
    const counts = await asServer(async (tx) => {
      await tx.exec(`
        ${symbol("('TCS', 'INE467B01029', 'Tata Consultancy Services Limited', 'equity', 'EQ')")};
        ${trade("(gen_random_uuid(), '2027-01-05', 'TCS', 'buy', 2, 250600, 0, null, null)")};
        ${action("(gen_random_uuid(), 'TCS', '2027-04-01', 'bonus', 1, 1)")};
        ${dividend("(gen_random_uuid(), 'TCS', '2027-04-10', 5000, 'final dividend')")};
        ${close("('TCS', '2027-01-05', 250600, 'nse')")};
        ${quote("('TCS', 251000, 250600, now(), 'yahoo')")};
        insert into public.mn_market_days (day, open) values ('2027-01-05', true);
        update public.mn_price_state set last_run_at = now(), last_run = '{}', last_ok_at = now(), symbols_at = now();
      `);
      const { rows } = await tx.query<Record<string, number>>(`
        select ${TABLES.map(([table]) => `(select count(*)::int from public.${table}) as ${table}`).join(", ")}
      `);
      return rows[0];
    });
    expect(counts).toEqual({
      mn_symbols: 4,
      mn_trades: 3,
      mn_corporate_actions: 2,
      mn_dividends: 2,
      mn_closes: 3,
      mn_quotes: 2,
      mn_market_days: 3,
      mn_price_state: 1,
    });
  });

  it("has row-level security on the eight tables, each with the owner's read policy", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(
      `
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname = any($1)
      order by c.relname
    `,
      [TABLES.map(([table]) => table)],
    );
    expect(rows).toEqual(
      TABLES.map(([table]) => table)
        .toSorted()
        .map((relname) => ({ relname, rls: true, policies: 1 })),
    );
  });
});

describe("the investment tables to start with", () => {
  it("are empty but for the price run's one bookkeeping row", () => {
    expect(rowsAtStart).toEqual(
      Object.fromEntries(TABLES.map(([table]) => [table, table === "mn_price_state" ? 1 : 0])),
    );
  });
});

describe("what the symbol list accepts", () => {
  it("takes NSE's symbols as they are: digits first, & and hyphens, and an ETF with no series", async () => {
    const sql = symbol(`
      ('20MICRONS', 'INE144J01027', '20 Microns Limited', 'equity', 'EQ'),
      ('BAJAJ-AUTO', 'INE917I01010', 'Bajaj Auto Limited', 'equity', 'EQ'),
      ('GOLDBEES', 'INF204KB17I5', 'Nippon India ETF Gold BeES', 'etf', null)
    `);
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["the same symbol twice", symbol("('RELIANCE', null, 'Reliance again', 'equity', 'EQ')"), /mn_symbols_pkey/],
    ["a lower-case symbol", symbol("('reliance', null, 'Reliance', 'equity', 'EQ')"), /mn_symbols_symbol_check/],
    ["a symbol with a space", symbol("('TATA STEEL', null, 'Tata Steel', 'equity', 'EQ')"), /mn_symbols_symbol_check/],
    ["a symbol over 20 characters", symbol(`('${"A".repeat(21)}', null, 'Long', 'equity', 'EQ')`), /mn_symbols_symbol_check/],
    ["an ISIN that isn't 12 characters of the right shape", symbol("('ITC', 'INE154A0102', 'ITC Limited', 'equity', 'EQ')"), /mn_symbols_isin_check/],
    ["a kind that isn't a stock or an ETF", symbol("('ITC', null, 'ITC Limited', 'bond', 'EQ')"), /mn_symbols_kind_check/],
    ["an empty name", symbol("('ITC', null, '', 'equity', 'EQ')"), /mn_symbols_name_check/],
    ["a series over 4 characters", symbol("('ITC', null, 'ITC Limited', 'equity', 'EQUITY')"), /mn_symbols_series_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete a symbol with trades, and carries its trades, closes and quote to a new name", async () => {
    expect(await refusal("delete from public.mn_symbols where symbol = 'NIFTYBEES'")).toMatch(/mn_trades_symbol_fkey/);
    const moved = await asServer(async (tx) => {
      await tx.exec("update public.mn_symbols set symbol = 'NIFTY50BEES' where symbol = 'NIFTYBEES'");
      const { rows } = await tx.query<Record<string, number>>(`
        select (select count(*)::int from public.mn_trades where symbol = 'NIFTY50BEES') as trades,
               (select count(*)::int from public.mn_closes where symbol = 'NIFTY50BEES') as closes,
               (select count(*)::int from public.mn_quotes where symbol = 'NIFTY50BEES') as quotes,
               (select count(*)::int from public.mn_dividends where symbol = 'NIFTY50BEES') as dividends
      `);
      return rows[0];
    });
    expect(moved).toEqual({ trades: 2, closes: 2, quotes: 1, dividends: 1 });
  });
});

describe("what trades accept", () => {
  it("takes one share at one paise, and 1 crore shares at ₹10 lakh with ₹1 lakh of charges", async () => {
    const sql = trade(`
      (gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 1, 0, null, null),
      (gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 10000000, 100000000, 10000000, null, null)
    `);
    expect(await refusal(sql)).toBeNull();
  });

  it("leaves the charges at ₹0 when none are given", async () => {
    const charges = await asServer(async (tx) => {
      await tx.exec(`insert into public.mn_trades (id, day, symbol, side, quantity, price_paise) values ('${UNUSED}', '2027-01-05', 'RELIANCE', 'buy', 1, 123070)`);
      const { rows } = await tx.query<{ charges_paise: number }>(`select charges_paise from public.mn_trades where id = '${UNUSED}'`);
      return rows[0]?.charges_paise;
    });
    expect(Number(charges)).toBe(0);
  });

  it.each([
    ["the same id twice (a retried Log)", trade(`('${BOUGHT}', '2027-01-04', 'NIFTYBEES', 'buy', 10, 28926, 0, null, null)`), /mn_trades_pkey/],
    ["a symbol that isn't in the list", trade("(gen_random_uuid(), '2027-01-05', 'NOTREAL', 'buy', 1, 100, 0, null, null)"), /mn_trades_symbol_fkey/],
    ["a side that isn't buy or sell", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'short', 1, 100, 0, null, null)"), /mn_trades_side_check/],
    ["no shares", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 0, 100, 0, null, null)"), /mn_trades_quantity_check/],
    ["over 1 crore shares", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 10000001, 100, 0, null, null)"), /mn_trades_quantity_check/],
    ["a price of ₹0", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 0, 0, null, null)"), /mn_trades_price_paise_check/],
    ["a price over ₹10 lakh a share", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 100000001, 0, null, null)"), /mn_trades_price_paise_check/],
    ["negative charges", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 100, -1, null, null)"), /mn_trades_charges_paise_check/],
    ["charges over ₹1 lakh", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 100, 10000001, null, null)"), /mn_trades_charges_paise_check/],
    ["an empty note", trade("(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 100, 0, '', null)"), /mn_trades_note_check/],
    ["a sell funded by the loan", trade(`(gen_random_uuid(), '2027-01-05', 'NIFTYBEES', 'sell', 1, 100, 0, null, '${INVESTING}')`), /mn_trades_loan_on_buys/],
    ["a loan that isn't there", trade(`(gen_random_uuid(), '2027-01-05', 'RELIANCE', 'buy', 1, 100, 0, null, '${UNUSED}')`), /mn_trades_loan_id_fkey/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete a borrowing a buy was funded by, and deletes one no buy names", async () => {
    expect(await refusal(`delete from public.mn_family_loan where id = '${INVESTING}'`)).toMatch(/mn_trades_loan_id_fkey/);
    expect(await refusal(`delete from public.mn_family_loan where id = '${REPAID}'`)).toBeNull();
  });
});

describe("what splits, bonus issues and dividends accept", () => {
  it("takes a consolidation (10 → 1), a 1-for-1 bonus, and a second dividend the same day", async () => {
    const sql = `
      ${action("(gen_random_uuid(), 'M&M', '2027-05-01', 'split', 10, 1)")};
      ${action("(gen_random_uuid(), 'RELIANCE', '2027-03-01', 'bonus', 1, 1)")};
      ${dividend(`(gen_random_uuid(), 'NIFTYBEES', '2027-02-10', 800, 'special')`)};
    `;
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["a split that changes nothing (1 → 1)", action("(gen_random_uuid(), 'M&M', '2027-05-01', 'split', 1, 1)"), /mn_corporate_actions_split_changes/],
    ["the same split twice", action("(gen_random_uuid(), 'RELIANCE', '2027-03-01', 'split', 1, 2)"), /mn_corporate_actions_once/],
    ["a kind that isn't a split or a bonus", action("(gen_random_uuid(), 'M&M', '2027-05-01', 'merger', 1, 2)"), /mn_corporate_actions_kind_check/],
    ["a ratio of 0", action("(gen_random_uuid(), 'M&M', '2027-05-01', 'bonus', 0, 1)"), /mn_corporate_actions_per_held_check/],
    ["a ratio over 1000", action("(gen_random_uuid(), 'M&M', '2027-05-01', 'bonus', 1, 1001)"), /mn_corporate_actions_new_shares_check/],
    ["a symbol that isn't in the list", action("(gen_random_uuid(), 'NOTREAL', '2027-05-01', 'bonus', 1, 1)"), /mn_corporate_actions_symbol_fkey/],
    ["a dividend of ₹0", dividend("(gen_random_uuid(), 'NIFTYBEES', '2027-02-10', 0, null)"), /mn_dividends_amount_paise_check/],
    ["a dividend over ₹10 lakh", dividend("(gen_random_uuid(), 'NIFTYBEES', '2027-02-10', 100000001, null)"), /mn_dividends_amount_paise_check/],
    ["a dividend with an empty note", dividend("(gen_random_uuid(), 'NIFTYBEES', '2027-02-10', 100, '')"), /mn_dividends_note_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});

describe("what the price tables accept", () => {
  it("takes a Breeze close and quote, for the later optional stage", async () => {
    expect(await refusal(`${close("('RELIANCE', '2027-01-05', 123070, 'breeze')")}; ${quote("('RELIANCE', 123070, null, now(), 'breeze')")}`)).toBeNull();
  });

  it.each([
    ["a second close for the same symbol and day", close("('NIFTYBEES', '2027-01-04', 29000, 'yahoo')"), /mn_closes_pkey/],
    ["a close of ₹0", close("('RELIANCE', '2027-01-05', 0, 'nse')"), /mn_closes_close_paise_check/],
    ["a close from a source Kernel doesn't use", close("('RELIANCE', '2027-01-05', 100, 'google')"), /mn_closes_source_check/],
    ["a close for a symbol that isn't in the list", close("('NOTREAL', '2027-01-05', 100, 'nse')"), /mn_closes_symbol_fkey/],
    ["a second quote for a symbol", quote("('NIFTYBEES', 29200, 29010, now(), 'yahoo')"), /mn_quotes_pkey/],
    ["a quote of ₹0", quote("('RELIANCE', 0, null, now(), 'yahoo')"), /mn_quotes_price_paise_check/],
    ["a quote with no market time", quote("('RELIANCE', 100, null, null, 'yahoo')"), /market_at/],
    ["the same market day twice", "insert into public.mn_market_days (day, open) values ('2027-01-04', false)", /mn_market_days_pkey/],
    ["a second price-state row", "insert into public.mn_price_state (id) values (2)", /mn_price_state_id_check/],
    ["an error over 2000 characters", `update public.mn_price_state set last_error = '${"x".repeat(2001)}'`, /mn_price_state_last_error_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});

/** Calls the cron job's function with the given Vault secrets, then undoes everything. */
function invokeWithSecrets(secrets: Record<string, string>) {
  return db.transaction(async (tx: Transaction) => {
    for (const [name, value] of Object.entries(secrets)) {
      await tx.query("insert into vault.decrypted_secrets (name, decrypted_secret) values ($1, $2)", [name, value]);
    }
    const call = await tx.query<{ id: number | null }>("select private.invoke_price_sync() as id");
    const requests = await tx.query<{ url: string; headers: Record<string, string>; body: unknown; timeout_milliseconds: number }>(
      "select url, headers, body, timeout_milliseconds from net.requests",
    );
    await tx.rollback();
    return { id: call.rows[0]?.id ?? null, requests: requests.rows };
  });
}

describe("the price schedule", () => {
  it("runs private.invoke_price_sync() every 15 minutes from :07, clear of the other syncs", async () => {
    const { rows } = await db.query<{ jobname: string; schedule: string; command: string }>(
      "select jobname, schedule, command from cron.job order by jobname",
    );
    expect(rows.find((job) => job.jobname === "price-sync")).toEqual({
      jobname: "price-sync",
      schedule: "7-59/15 * * * *",
      command: "select private.invoke_price_sync()",
    });
    // :07, :22, :37 and :52 are never a multiple of 5, where the Codeforces
    // (:00, :10, …) and Google (:05, :15, …) syncs run.
    expect([7, 22, 37, 52].some((minute) => minute % 5 === 0)).toBe(false);
  });

  it("sends nothing until the route's address and the cron secret are in Vault", async () => {
    expect(await invokeWithSecrets({})).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ invest_prices_url: SYNC_URL })).toEqual({ id: null, requests: [] });
    expect(await invokeWithSecrets({ cf_sync_secret: SECRET })).toEqual({ id: null, requests: [] });
  });

  it("POSTs to the route with the cron secret as bearer, waiting longer than the route's 60 s", async () => {
    const { id, requests } = await invokeWithSecrets({ invest_prices_url: SYNC_URL, cf_sync_secret: SECRET });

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
      "select has_function_privilege($1, 'private.invoke_price_sync()', 'execute') as allowed",
      [role],
    );
    expect(rows[0]?.allowed).toBe(false);
  });
});
