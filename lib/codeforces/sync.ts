import { CodeforcesApiError, type CfSubmission, type CodeforcesClient } from "./api";
import { problemsOf, toContestRow, toProblemsetRows, toRatingChangeRow, toSubmissionRow } from "./rows";
import type { SyncResource, SyncState, SyncStore } from "./store";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Outlives the route's 60 s limit, so a killed run's lease frees itself 30 s later. */
export const LEASE_MS = 90_000;
/**
 * Codeforces calls must end by then. That leaves 15 s of the route's 60 s for
 * the writes after the last call (up to 12 problemset batches) and, for Sync
 * now, the page's refresh.
 */
export const RUN_BUDGET_MS = 45_000;
export const SUBMISSIONS_PAGE_SIZE = 100;
/** Further behind than this many pages, one full fetch is quicker than paging back. */
export const MAX_SUBMISSION_PAGES = 5;

/**
 * The cron job runs every 10 minutes, so "hourly" means 58 minutes: a run a
 * few seconds short of the hour would otherwise wait for the next tick.
 */
const SCHEDULE_SLACK_MS = 2 * MINUTE_MS;

/** How long after its last success each resource is due again; 0 is every run. */
export const REFRESH_AFTER_MS: Readonly<Record<SyncResource, number>> = {
  submissions: 0,
  rating: 0,
  contests: HOUR_MS - SCHEDULE_SLACK_MS,
  problemset: 24 * HOUR_MS - SCHEDULE_SLACK_MS,
};

/** The resources read by your handle: a "not found" from them may be a rename. */
const BY_HANDLE: ReadonlySet<SyncResource> = new Set(["submissions", "rating"]);
/**
 * Codeforces' answer for a handle it doesn't know, in user.status's wording
 * ("User with handle X not found") and user.rating's ("User X not found").
 */
const UNKNOWN_HANDLE = /\bhandle: User (?:with handle )?\S+ not found\b/;

/** Submissions first, since the Today page runs on them; the big problemset last. */
export const SYNC_ORDER: readonly SyncResource[] = ["submissions", "rating", "contests", "problemset"];

export type ResourceOutcome =
  | { resource: SyncResource; status: "synced"; rows: number }
  /** Not due yet. */
  | { resource: SyncResource; status: "skipped" }
  | { resource: SyncResource; status: "failed"; error: string };

export type SyncResult =
  | { status: "busy" }
  | { status: "done"; ok: boolean; resources: ResourceOutcome[] };

export interface SyncOptions {
  store: SyncStore;
  /** A client whose Codeforces calls all end by `deadline` (epoch ms). */
  makeClient: (deadline: number) => CodeforcesClient;
  /** Recorded in app_owner, the one user RLS lets read the data. */
  ownerUserId: string;
  now?: () => number;
}

interface RunContext {
  store: SyncStore;
  client: CodeforcesClient;
  handle: string;
  /** Every timestamp a run writes is its start, so the schedule lines up with the cron ticks. */
  startedAt: number;
}

interface StepResult {
  rows: number;
  cursor: string | null;
}

type Step = (context: RunContext, previous: SyncState | undefined) => Promise<StepResult>;

const STEPS: Readonly<Record<SyncResource, Step>> = {
  async submissions({ client, store, handle }, previous) {
    const cursor = parseCursor(previous?.cursor);
    const submissions = await fetchSubmissionsSince(client, handle, cursor);
    // Every submission's problem must exist before the submission (a foreign key).
    await store.insertMissingProblems(problemsOf(submissions));
    await store.upsertSubmissions(submissions.map(toSubmissionRow));
    const newest = submissions.reduce((max, submission) => Math.max(max, submission.id), cursor ?? 0);
    return { rows: submissions.length, cursor: newest > 0 ? String(newest) : null };
  },
  async rating({ client, store, handle }) {
    const rows = (await client.userRating(handle)).map(toRatingChangeRow);
    await store.upsertRatingChanges(rows);
    // The reply is the whole history, so a contest it leaves out was rolled back.
    await store.deleteRatingChangesExcept(rows.map((row) => row.contest_id));
    return { rows: rows.length, cursor: null };
  },
  async contests({ client, store }) {
    const rows = (await client.contestList()).map(toContestRow);
    await store.upsertContests(rows);
    // The reply lists every contest, so one it leaves out is gone from Codeforces.
    await store.deleteContestsExcept(rows.map((row) => row.contest_id));
    return { rows: rows.length, cursor: null };
  },
  async problemset({ client, store }) {
    const problems = toProblemsetRows(await client.problemset());
    await store.upsertProblems(problems);
    return { rows: problems.length, cursor: null };
  },
};

/**
 * One Codeforces sync: takes the lease, refreshes each resource that is due,
 * and records per resource how it went. A failed resource doesn't stop the
 * others; it keeps its last success and cursor so the next run retries it.
 */
export async function runCodeforcesSync(options: SyncOptions): Promise<SyncResult> {
  const { store, makeClient, ownerUserId, now = Date.now } = options;
  const startedAt = now();
  const leaseUntil = iso(startedAt + LEASE_MS);
  let handle: string | null;
  try {
    handle = await store.claimLease(iso(startedAt), leaseUntil);
  } catch (error: unknown) {
    // The claim may have gone through before its reply was lost: give back
    // any lease it took, or it would block every run until it expires.
    await releaseQuietly(store, leaseUntil);
    throw error;
  }
  if (handle === null) return { status: "busy" };

  try {
    await store.setOwner(ownerUserId);
    const states = new Map((await store.readSyncStates()).map((state) => [state.resource, state]));
    let context: RunContext = { store, client: makeClient(startedAt + RUN_BUDGET_MS), handle, startedAt };

    let resources: ResourceOutcome[] = [];
    for (const resource of SYNC_ORDER) {
      const { outcome, handle: current } = await syncResource(resource, states.get(resource), context);
      // After a rename, the rest of the run uses the new handle.
      context = { ...context, handle: current };
      resources = [...resources, outcome];
    }
    const ok = resources.every((outcome) => outcome.status !== "failed");
    if (ok) await store.markSynced(iso(startedAt));
    return { status: "done", ok, resources };
  } finally {
    await releaseQuietly(store, leaseUntil);
  }
}

/** Gives back this run's lease, if it still holds one; a failure only gets logged. */
async function releaseQuietly(store: SyncStore, leaseUntil: string): Promise<void> {
  await store.releaseLease(leaseUntil).catch((error: unknown) => {
    // Harmless: the lease runs out on its own after LEASE_MS.
    console.error("[sync] couldn't release the Codeforces sync lease:", describeFailure(error));
  });
}

/** A resource's outcome, and the handle the run goes on with: a new one when this resource found a rename. */
interface ResourceRun {
  outcome: ResourceOutcome;
  handle: string;
}

async function syncResource(
  resource: SyncResource,
  previous: SyncState | undefined,
  context: RunContext,
): Promise<ResourceRun> {
  if (!isDue(resource, previous, context.startedAt)) return { outcome: { resource, status: "skipped" }, handle: context.handle };

  const ranAt = iso(context.startedAt);
  let handle = context.handle;
  try {
    const { rows, cursor } = await runStep(resource, previous, context, (renamed) => {
      handle = renamed;
    });
    await context.store.saveSyncState({ resource, cursor, lastRunAt: ranAt, lastSuccessAt: ranAt, lastError: null });
    return { outcome: { resource, status: "synced", rows }, handle };
  } catch (error: unknown) {
    const message = describeFailure(error);
    console.error(`[sync] Codeforces ${resource} failed:`, message);
    await context.store.saveSyncState({
      resource,
      cursor: previous?.cursor ?? null,
      lastRunAt: ranAt,
      lastSuccessAt: previous?.lastSuccessAt ?? null,
      lastError: message,
    });
    return { outcome: { resource, status: "failed", error: message }, handle };
  }
}

/**
 * One resource's step. When Codeforces says it doesn't know your handle, the
 * account may have been renamed: user.info still answers for the old handle,
 * with the new one. Then the new handle is saved (the old one kept) and the
 * step runs once more with it; otherwise the first failure stands.
 */
async function runStep(
  resource: SyncResource,
  previous: SyncState | undefined,
  context: RunContext,
  onRename: (handle: string) => void,
): Promise<StepResult> {
  try {
    return await STEPS[resource](context, previous);
  } catch (error: unknown) {
    if (!BY_HANDLE.has(resource) || !(error instanceof CodeforcesApiError) || !UNKNOWN_HANDLE.test(error.message)) throw error;
    const renamed = await followRename(context);
    if (renamed === null) throw error;
    onRename(renamed);
    return STEPS[resource]({ ...context, handle: renamed }, previous);
  }
}

/** The account's new handle when Codeforces renamed it, saved; null when it wasn't renamed or that can't be told. */
async function followRename({ client, store, handle }: RunContext): Promise<string | null> {
  try {
    const [user] = await client.userInfo([handle]);
    if (user === undefined || user.handle.toLowerCase() === handle.toLowerCase()) return null;
    await store.renameHandle(handle, user.handle);
    console.info(`[sync] Codeforces renamed ${handle} to ${user.handle}: saved, and the old handle kept.`);
    return user.handle;
  } catch (error: unknown) {
    console.error(`[sync] couldn't check whether Codeforces renamed ${handle}:`, describeFailure(error));
    return null;
  }
}

function isDue(resource: SyncResource, previous: SyncState | undefined, at: number): boolean {
  const refreshAfter = REFRESH_AFTER_MS[resource];
  if (refreshAfter === 0 || !previous?.lastSuccessAt) return true;
  const lastSuccess = Date.parse(previous.lastSuccessAt);
  return Number.isNaN(lastSuccess) || at - lastSuccess >= refreshAfter;
}

/**
 * The submissions since `cursor`, newest first, plus the rest of the pages
 * they arrive in: always the newest 100 at least, so a verdict that was still
 * being judged last run gets its final value. No cursor fetches everything.
 */
async function fetchSubmissionsSince(
  client: CodeforcesClient,
  handle: string,
  cursor: number | null,
): Promise<CfSubmission[]> {
  if (cursor === null) return client.userStatus(handle);

  let fetched: CfSubmission[] = [];
  for (let page = 0; page < MAX_SUBMISSION_PAGES; page += 1) {
    const batch = await client.userStatus(handle, {
      from: page * SUBMISSIONS_PAGE_SIZE + 1,
      count: SUBMISSIONS_PAGE_SIZE,
    });
    fetched = [...fetched, ...batch];
    const oldest = batch.at(-1);
    if (oldest === undefined || batch.length < SUBMISSIONS_PAGE_SIZE || oldest.id <= cursor) return fetched;
  }
  return client.userStatus(handle);
}

/** The highest submission id stored, or null to fetch everything. */
function parseCursor(cursor: string | null | undefined): number | null {
  if (!cursor || !/^\d+$/.test(cursor)) return null;
  return Number(cursor);
}

function describeFailure(error: unknown): string {
  if (error instanceof CodeforcesApiError) return `Codeforces ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}
