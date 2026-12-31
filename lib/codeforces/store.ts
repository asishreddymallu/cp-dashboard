import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import {
  CF_PLATFORM,
  PENDING_VERDICT,
  type ContestRow,
  type ProblemRow,
  type RatingChangeRow,
  type SubmissionRow,
} from "./rows";

/** What a sync run fetches, each on its own schedule (see sync.ts). */
export const SYNC_RESOURCES = ["submissions", "rating", "contests", "problemset"] as const;
export type SyncResource = (typeof SYNC_RESOURCES)[number];

/** Rows per upsert request: the problemset's ~11,600 problems go in 12. */
export const UPSERT_BATCH = 1_000;
/** Rows per read when listing stored keys: Supabase's API returns at most 1,000 a request. */
export const READ_PAGE = 1_000;
/** Keys per delete request, so the filter stays well inside a URL's length. */
const DELETE_BATCH = 200;

/** One cp_sync_state row. Timestamps are ISO strings. */
export interface SyncState {
  resource: SyncResource;
  cursor: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

/** Everything the sync reads from and writes to the database. */
export interface SyncStore {
  /**
   * Takes the sync lease until `until` when it is free or expired at `now`.
   * Returns the Codeforces handle to sync, or null while another run holds it.
   */
  claimLease(now: string, until: string): Promise<string | null>;
  /** Frees the lease, unless another run has taken it over since. */
  releaseLease(until: string): Promise<void>;
  /**
   * Codeforces renamed the account: saves `to` as its handle and adds `from`
   * to previous_handles, so standings read before still find your line.
   * Fails when the stored handle isn't `from` any more.
   */
  renameHandle(from: string, to: string): Promise<void>;
  /** Records who may read the data: RLS checks every read against it. */
  setOwner(userId: string): Promise<void>;
  readSyncStates(): Promise<SyncState[]>;
  saveSyncState(state: SyncState): Promise<void>;
  /** Stamps the account as fully synced at `at`. */
  markSynced(at: string): Promise<void>;
  /** Adds problems or overwrites them: the problemset's data wins. */
  upsertProblems(rows: readonly ProblemRow[]): Promise<void>;
  /** Adds problems that aren't stored yet and leaves stored ones alone. */
  insertMissingProblems(rows: readonly ProblemRow[]): Promise<void>;
  /**
   * Adds submissions or overwrites them, except that one still being judged
   * (TESTING) is only ever added: a stored row may hold the final verdict the
   * workspace's watch saved since this copy was read.
   */
  upsertSubmissions(rows: readonly SubmissionRow[]): Promise<void>;
  upsertRatingChanges(rows: readonly RatingChangeRow[]): Promise<void>;
  upsertContests(rows: readonly ContestRow[]): Promise<void>;
  /**
   * Deletes the stored rating changes whose contest isn't in `contestIds`, the
   * whole history Codeforces sent: one it drops was rolled back. Given none,
   * it deletes nothing, since an empty reply is likelier a glitch.
   */
  deleteRatingChangesExcept(contestIds: readonly string[]): Promise<void>;
  /** Deletes the stored contests Codeforces no longer lists; given none, nothing. */
  deleteContestsExcept(contestIds: readonly string[]): Promise<void>;
}

/** What the workspace's verdict watch reads and writes: the handle, then a judged submission and its problem. */
export interface WatchStore {
  /** The Codeforces handle in cp_accounts, or null when there's no account. */
  readHandle(): Promise<string | null>;
  insertMissingProblems(rows: readonly ProblemRow[]): Promise<void>;
  upsertSubmissions(rows: readonly SubmissionRow[]): Promise<void>;
}

/** A table and how errors name its rows. */
interface StoredTable {
  table: string;
  /** Ends "Supabase couldn't save …". */
  what: string;
}

interface UpsertTarget<T> extends StoredTable {
  onConflict: string;
  key: (row: T) => string | number;
}

const PROBLEMS: UpsertTarget<ProblemRow> = {
  table: "cp_problems",
  onConflict: "platform,problem_id",
  key: (row) => row.problem_id,
  what: "problems",
};
const SUBMISSIONS: UpsertTarget<SubmissionRow> = {
  table: "cp_submissions",
  onConflict: "platform,submission_id",
  key: (row) => row.submission_id,
  what: "submissions",
};
const RATING_CHANGES: UpsertTarget<RatingChangeRow> = {
  table: "cp_rating_changes",
  onConflict: "platform,contest_id",
  key: (row) => row.contest_id,
  what: "rating changes",
};
const CONTESTS: UpsertTarget<ContestRow> = {
  table: "cp_contests",
  onConflict: "platform,contest_id",
  key: (row) => row.contest_id,
  what: "contests",
};

const handleRowsSchema = z.array(z.object({ handle: z.string() }));
const accountRowsSchema = z.array(z.object({ handle: z.string(), previous_handles: z.array(z.string()) }));
const contestIdRowsSchema = z.array(z.object({ contest_id: z.string() }));

const syncStateRowsSchema = z.array(
  z.object({
    resource: z.string(),
    cursor: z.string().nullable(),
    last_run_at: z.string().nullable(),
    last_success_at: z.string().nullable(),
    last_error: z.string().nullable(),
  }),
);

/**
 * The sync's database, and the verdict watch's, through a client made with
 * the secret key (service_role, past RLS).
 */
export function createSupabaseSyncStore(supabase: SupabaseClient): SyncStore & WatchStore {
  async function upsertAll<T extends object>(
    target: UpsertTarget<T>,
    rows: readonly T[],
    ignoreDuplicates = false,
  ): Promise<void> {
    for (const batch of inBatches(lastBy(rows, target.key), UPSERT_BATCH)) {
      const { error, status } = await supabase
        .from(target.table)
        .upsert(batch, { onConflict: target.onConflict, ignoreDuplicates });
      if (error) throw storeError(`save ${target.what}`, error, status);
    }
  }

  async function readHandles(): Promise<string[]> {
    const { data, error, status } = await supabase
      .from("cp_accounts")
      .select("handle")
      .eq("platform", CF_PLATFORM);
    if (error) throw storeError("read the Codeforces account", error, status);
    return parseRows(handleRowsSchema, data, "the account").map((row) => row.handle);
  }

  /** Every contest_id stored in the target's table, a page at a time. */
  async function readContestIds(target: StoredTable): Promise<string[]> {
    let ids: string[] = [];
    for (let from = 0; ; from += READ_PAGE) {
      const { data, error, status } = await supabase
        .from(target.table)
        .select("contest_id")
        .eq("platform", CF_PLATFORM)
        .order("contest_id")
        .range(from, from + READ_PAGE - 1);
      if (error) throw storeError(`read the stored ${target.what}`, error, status);
      const page = parseRows(contestIdRowsSchema, data, `the stored ${target.what}`);
      ids = [...ids, ...page.map((row) => row.contest_id)];
      if (page.length < READ_PAGE) return ids;
    }
  }

  /** Deletes the target's rows whose contest isn't in `keep`; nothing when `keep` is empty. */
  async function deleteContestsMissing(
    target: StoredTable,
    keep: readonly string[],
  ): Promise<void> {
    if (keep.length === 0) return;
    const kept = new Set(keep);
    const gone = (await readContestIds(target)).filter((id) => !kept.has(id));
    for (const batch of inBatches(gone, DELETE_BATCH)) {
      const { error, status } = await supabase
        .from(target.table)
        .delete()
        .eq("platform", CF_PLATFORM)
        .in("contest_id", batch);
      if (error) throw storeError(`delete withdrawn ${target.what}`, error, status);
    }
  }

  return {
    async claimLease(now, until) {
      const { data, error, status } = await supabase
        .from("cp_accounts")
        .update({ sync_lease_until: until })
        .eq("platform", CF_PLATFORM)
        // Quoted: a timestamp's ":" and "." are reserved inside or=(…).
        .or(`sync_lease_until.is.null,sync_lease_until.lt."${now}"`)
        .select("handle");
      if (error) throw storeError("take the sync lease", error, status);
      const [claimed] = parseRows(handleRowsSchema, data, "the account");
      if (claimed) return claimed.handle;

      // Nothing updated: another run holds the lease, or there's no account to sync.
      if ((await readHandles()).length === 0) {
        throw new Error("There's no Codeforces account to sync: cp_accounts has no 'cf' row.");
      }
      return null;
    },

    async releaseLease(until) {
      const { error, status } = await supabase
        .from("cp_accounts")
        .update({ sync_lease_until: null })
        .eq("platform", CF_PLATFORM)
        .eq("sync_lease_until", until);
      if (error) throw storeError("release the sync lease", error, status);
    },

    async renameHandle(from, to) {
      const { data, error, status } = await supabase
        .from("cp_accounts")
        .select("handle, previous_handles")
        .eq("platform", CF_PLATFORM);
      if (error) throw storeError("read the Codeforces account", error, status);
      const [account] = parseRows(accountRowsSchema, data, "the account");
      const changed = new Error("The Codeforces account changed while it was being renamed.");
      if (account?.handle !== from) throw changed;
      const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
      const previous = [...account.previous_handles.filter((one) => !same(one, from) && !same(one, to)), from];
      const update = await supabase
        .from("cp_accounts")
        .update({ handle: to, previous_handles: previous })
        .eq("platform", CF_PLATFORM)
        .eq("handle", from)
        .select("handle");
      if (update.error) throw storeError("save the new Codeforces handle", update.error, update.status);
      if (parseRows(handleRowsSchema, update.data, "the account").length === 0) throw changed;
    },

    async setOwner(userId) {
      const { error, status } = await supabase
        .from("app_owner")
        .upsert({ singleton: true, user_id: userId }, { onConflict: "singleton" });
      if (error) throw storeError("record the owner", error, status);
    },

    async readSyncStates() {
      const { data, error, status } = await supabase
        .from("cp_sync_state")
        .select("resource, cursor, last_run_at, last_success_at, last_error")
        .eq("platform", CF_PLATFORM);
      if (error) throw storeError("read the sync state", error, status);
      return parseRows(syncStateRowsSchema, data, "the sync state").flatMap((row) =>
        isSyncResource(row.resource)
          ? [
              {
                resource: row.resource,
                cursor: row.cursor,
                lastRunAt: row.last_run_at,
                lastSuccessAt: row.last_success_at,
                lastError: row.last_error,
              },
            ]
          : [],
      );
    },

    async saveSyncState(state) {
      const { error, status } = await supabase.from("cp_sync_state").upsert(
        {
          platform: CF_PLATFORM,
          resource: state.resource,
          cursor: state.cursor,
          last_run_at: state.lastRunAt,
          last_success_at: state.lastSuccessAt,
          last_error: state.lastError,
        },
        { onConflict: "platform,resource" },
      );
      if (error) throw storeError(`save the ${state.resource} sync state`, error, status);
    },

    async markSynced(at) {
      const { error, status } = await supabase
        .from("cp_accounts")
        .update({ last_synced_at: at })
        .eq("platform", CF_PLATFORM);
      if (error) throw storeError("record the sync time", error, status);
    },

    async readHandle() {
      const [handle] = await readHandles();
      return handle ?? null;
    },

    upsertProblems: (rows) => upsertAll(PROBLEMS, rows),
    insertMissingProblems: (rows) => upsertAll(PROBLEMS, rows, true),
    async upsertSubmissions(rows) {
      const latest = lastBy(rows, SUBMISSIONS.key);
      await upsertAll(SUBMISSIONS, latest.filter((row) => row.verdict !== PENDING_VERDICT));
      await upsertAll(SUBMISSIONS, latest.filter((row) => row.verdict === PENDING_VERDICT), true);
    },
    upsertRatingChanges: (rows) => upsertAll(RATING_CHANGES, rows),
    upsertContests: (rows) => upsertAll(CONTESTS, rows),
    deleteRatingChangesExcept: (contestIds) => deleteContestsMissing(RATING_CHANGES, contestIds),
    deleteContestsExcept: (contestIds) => deleteContestsMissing(CONTESTS, contestIds),
  };
}

function isSyncResource(value: string): value is SyncResource {
  return (SYNC_RESOURCES as readonly string[]).includes(value);
}

function storeError(action: string, error: { message: string }, status: number): Error {
  return new Error(`Supabase couldn't ${action}: ${supabaseReason(error, status)}`);
}

function parseRows<T>(schema: z.ZodType<T>, data: unknown, what: string): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error(`Supabase returned ${what} in an unexpected shape.`);
  return parsed.data;
}

/**
 * One row per key, in the order the keys first appear, keeping each key's
 * last row: one upsert statement can't change a row twice, and when paging
 * returns a submission twice, the later page read the fresher copy.
 */
function lastBy<T>(rows: readonly T[], key: (row: T) => string | number): T[] {
  return [...new Map(rows.map((row) => [key(row), row] as const)).values()];
}

function inBatches<T>(rows: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );
}
