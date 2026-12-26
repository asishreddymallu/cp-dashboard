import type { ContestRow, ProblemRow, RatingChangeRow, SubmissionRow } from "@/lib/codeforces/rows";
import type { SyncResource, SyncState, SyncStore } from "@/lib/codeforces/store";

type Method = keyof SyncStore;

/** An in-memory SyncStore for the sync's tests: its fields are the database. */
export interface MemorySyncStore extends SyncStore {
  /** The cp_accounts handle; null when the account row is missing. */
  handle: string | null;
  leaseUntil: string | null;
  lastSyncedAt: string | null;
  ownerUserId: string | null;
  readonly problems: Map<string, ProblemRow>;
  readonly submissions: Map<number, SubmissionRow>;
  readonly ratingChanges: Map<string, RatingChangeRow>;
  readonly contests: Map<string, ContestRow>;
  readonly states: Map<SyncResource, SyncState>;
  /** Methods that throw "<method> failed" while listed. */
  readonly failing: Set<Method>;
  /** Every method called, in order. */
  readonly calls: Method[];
}

export function memorySyncStore(handle: string | null = "Asish_Uchiha"): MemorySyncStore {
  const store: MemorySyncStore = {
    handle,
    leaseUntil: null,
    lastSyncedAt: null,
    ownerUserId: null,
    problems: new Map(),
    submissions: new Map(),
    ratingChanges: new Map(),
    contests: new Map(),
    states: new Map(),
    failing: new Set(),
    calls: [],

    async claimLease(now, until) {
      enter("claimLease");
      if (store.handle === null) throw new Error("There's no Codeforces account to sync.");
      if (store.leaseUntil !== null && Date.parse(store.leaseUntil) >= Date.parse(now)) return null;
      store.leaseUntil = until;
      return store.handle;
    },
    async releaseLease(until) {
      enter("releaseLease");
      if (store.leaseUntil === until) store.leaseUntil = null;
    },
    async setOwner(userId) {
      enter("setOwner");
      store.ownerUserId = userId;
    },
    async readSyncStates() {
      enter("readSyncStates");
      return [...store.states.values()];
    },
    async saveSyncState(state) {
      enter("saveSyncState");
      store.states.set(state.resource, state);
    },
    async markSynced(at) {
      enter("markSynced");
      store.lastSyncedAt = at;
    },
    async upsertProblems(rows) {
      enter("upsertProblems");
      for (const row of rows) store.problems.set(row.problem_id, row);
    },
    async insertMissingProblems(rows) {
      enter("insertMissingProblems");
      for (const row of rows) {
        if (!store.problems.has(row.problem_id)) store.problems.set(row.problem_id, row);
      }
    },
    async upsertSubmissions(rows) {
      enter("upsertSubmissions");
      // The foreign key to cp_problems, as Postgres would enforce it.
      const orphan = rows.find((row) => !store.problems.has(row.problem_id));
      if (orphan) throw new Error(`submission ${orphan.submission_id} has no problem ${orphan.problem_id}`);
      for (const row of rows) store.submissions.set(row.submission_id, row);
    },
    async upsertRatingChanges(rows) {
      enter("upsertRatingChanges");
      for (const row of rows) store.ratingChanges.set(row.contest_id, row);
    },
    async upsertContests(rows) {
      enter("upsertContests");
      for (const row of rows) store.contests.set(row.contest_id, row);
    },
    async deleteRatingChangesExcept(contestIds) {
      enter("deleteRatingChangesExcept");
      deleteMissing(store.ratingChanges, contestIds);
    },
    async deleteContestsExcept(contestIds) {
      enter("deleteContestsExcept");
      deleteMissing(store.contests, contestIds);
    },
  };

  /** As the Supabase store does: keys not in `keep` go, and an empty `keep` deletes nothing. */
  function deleteMissing(rows: Map<string, unknown>, keep: readonly string[]): void {
    if (keep.length === 0) return;
    const kept = new Set(keep);
    for (const id of [...rows.keys()]) {
      if (!kept.has(id)) rows.delete(id);
    }
  }

  function enter(method: Method): void {
    store.calls.push(method);
    if (store.failing.has(method)) throw new Error(`${method} failed`);
  }

  return store;
}
