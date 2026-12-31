import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { fakeFetch, jsonResponse, type FakeFetch } from "@/test/fake-fetch";
import contestList from "@/test/fixtures/codeforces/contest.list.json";
import problemsetProblems from "@/test/fixtures/codeforces/problemset.problems.json";
import userRating from "@/test/fixtures/codeforces/user.rating.json";
import userStatus from "@/test/fixtures/codeforces/user.status.json";
import { memorySyncStore, type MemorySyncStore } from "@/test/memory-sync-store";
import { createCodeforcesClient, type CfSubmission } from "./api";
import { toProblemRow } from "./rows";
import type { SyncResource, SyncState } from "./store";
import { LEASE_MS, MAX_SUBMISSION_PAGES, runCodeforcesSync, SUBMISSIONS_PAGE_SIZE } from "./sync";

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const START = Date.parse("2026-12-25T10:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const iso = (ms: number) => new Date(ms).toISOString();

const history: CfSubmission[] = userStatus.result;
/** The newest recorded submission: 2305C, accepted in a live Div. 3 round. */
const NEWEST = history[0]!;

type Method = "user.status" | "user.rating" | "user.info" | "contest.list" | "problemset.problems";

const ok = (result: unknown) => jsonResponse({ status: "OK", result });
const notFound = (comment: string) => jsonResponse({ status: "FAILED", comment }, 400);

interface ApiOptions {
  /** The account's submissions, newest first; the recording by default. */
  submissions?: CfSubmission[];
  /** Replies that replace the recording for one method. */
  replies?: Partial<Record<Method, () => Response>>;
  /** Runs on every call, before the reply. */
  onCall?: () => void;
  /** The account was renamed: Codeforces no longer knows `from`, and user.info answers `to` for it. */
  rename?: { from: string; to: string };
}

/** Codeforces' API answering from the recorded fixtures. */
function codeforcesApi({ submissions = history, replies = {}, onCall, rename }: ApiOptions = {}): FakeFetch {
  return fakeFetch((url) => {
    onCall?.();
    const { pathname, searchParams } = new URL(url);
    const method = pathname.replace("/api/", "") as Method;
    const replace = replies[method];
    if (replace) return replace();
    const handle = searchParams.get("handle");
    // Codeforces' own wording, which differs between the two methods.
    if (rename && handle === rename.from && method === "user.status") return notFound(`handle: User with handle ${handle} not found`);
    if (rename && handle === rename.from && method === "user.rating") return notFound(`handle: User ${handle} not found`);
    switch (method) {
      case "user.status": {
        const from = Number(searchParams.get("from") ?? "1");
        const count = Number(searchParams.get("count") ?? String(submissions.length));
        return ok(submissions.slice(from - 1, from - 1 + count));
      }
      case "user.rating":
        return ok(userRating.result);
      case "user.info": {
        const asked = (searchParams.get("handles") ?? "").split(";");
        return ok(asked.map((one) => ({ handle: rename && one === rename.from ? rename.to : one, rating: 1470 })));
      }
      case "contest.list":
        return ok(contestList.result);
      case "problemset.problems":
        return ok(problemsetProblems.result);
    }
  });
}

function methodsCalled(api: FakeFetch): string[] {
  return api.calls.map((call) => new URL(call.url).pathname.replace("/api/", ""));
}

function statusPages(api: FakeFetch): Array<string | null> {
  return api.calls
    .map((call) => new URL(call.url))
    .filter((url) => url.pathname === "/api/user.status")
    .map((url) => url.searchParams.get("from"));
}

/** A clock that moves only when the client sleeps or a test advances it. */
function fakeClock(start = START) {
  let time = start;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

type FakeClock = ReturnType<typeof fakeClock>;

/**
 * Replies that take `ms` on the fake clock, unless the call's time limit (the
 * AbortSignal.timeout the client set for it) runs out first: then the call
 * times out at its limit, as it would for real.
 */
function slowReplies(clock: FakeClock, ms: number) {
  const timeouts = vi.spyOn(AbortSignal, "timeout");
  return {
    /** Each call's time limit, in order. */
    limits: () => timeouts.mock.calls.map(([limit]) => limit),
    onCall: () => {
      const limit = timeouts.mock.calls.at(-1)?.[0] ?? Number.POSITIVE_INFINITY;
      clock.advance(Math.min(ms, limit));
      if (ms > limit) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    },
  };
}

function run(store: MemorySyncStore, api: FakeFetch, clock = fakeClock()) {
  return runCodeforcesSync({
    store,
    ownerUserId: OWNER,
    now: clock.now,
    makeClient: (deadline) =>
      createCodeforcesClient({ fetch: api, now: clock.now, sleep: clock.sleep, deadline }),
  });
}

function state(resource: SyncResource, lastSuccessAt: number, extra: Partial<SyncState> = {}): SyncState {
  return {
    resource,
    cursor: null,
    lastRunAt: iso(lastSuccessAt),
    lastSuccessAt: iso(lastSuccessAt),
    lastError: null,
    ...extra,
  };
}

/** A store whose last full sync was a minute ago: only submissions and rating are due. */
function syncedStore(submissionsCursor: string): MemorySyncStore {
  const store = memorySyncStore();
  const aMinuteAgo = START - MINUTE;
  store.states.set("submissions", state("submissions", aMinuteAgo, { cursor: submissionsCursor }));
  store.states.set("rating", state("rating", aMinuteAgo));
  store.states.set("contests", state("contests", aMinuteAgo));
  store.states.set("problemset", state("problemset", aMinuteAgo));
  return store;
}

/** `count` submissions with ids counting down from `newest`. */
function syntheticHistory(newest: number, count: number): CfSubmission[] {
  return Array.from({ length: count }, (_, index) => ({ ...NEWEST, id: newest - index }));
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  // consoleError, and any AbortSignal.timeout spy from slowReplies.
  vi.restoreAllMocks();
});

describe("a first run", () => {
  it("backfills every resource and records how far submissions got", async () => {
    const store = memorySyncStore();
    const api = codeforcesApi();

    const result = await run(store, api);

    expect(result).toEqual({
      status: "done",
      ok: true,
      resources: [
        { resource: "submissions", status: "synced", rows: 40 },
        { resource: "rating", status: "synced", rows: 29 },
        { resource: "contests", status: "synced", rows: 25 },
        { resource: "problemset", status: "synced", rows: 147 },
      ],
    });
    expect(store.submissions.size).toBe(40);
    expect(store.ratingChanges.size).toBe(29);
    expect(store.contests.size).toBe(25);
    expect(store.problems.size).toBe(147);
    expect(store.states.get("submissions")).toEqual({
      resource: "submissions",
      cursor: "403486266",
      lastRunAt: iso(START),
      lastSuccessAt: iso(START),
      lastError: null,
    });
  });

  it("fetches the whole submission history in one call, then the rest in order", async () => {
    const api = codeforcesApi();

    await run(memorySyncStore(), api);

    expect(methodsCalled(api)).toEqual(["user.status", "user.rating", "contest.list", "problemset.problems"]);
    const status = new URL(api.calls[0]!.url).searchParams;
    expect(status.get("handle")).toBe("Asish_Uchiha");
    expect(status.has("from")).toBe(false);
  });

  it("records the owner, stamps the sync time and gives the lease back", async () => {
    const store = memorySyncStore();

    await run(store, codeforcesApi());

    expect(store.ownerUserId).toBe(OWNER);
    expect(store.lastSyncedAt).toBe(iso(START));
    expect(store.leaseUntil).toBeNull();
  });

  it("stores each submission's problem first, then lets the problemset fill in its stats", async () => {
    const store = memorySyncStore();

    await run(store, codeforcesApi());

    expect(store.calls.indexOf("insertMissingProblems")).toBeLessThan(store.calls.indexOf("upsertSubmissions"));
    expect(store.problems.get("2305C")?.solved_count).toBe(8979);
  });
});

describe("submissions", () => {
  it("pages back only as far as the stored cursor", async () => {
    // 250 submissions since the cursor at 1000: three pages of 100 reach it.
    const store = syncedStore("1000");
    const api = codeforcesApi({ submissions: syntheticHistory(1250, 350) });

    const result = await run(store, api);

    expect(statusPages(api)).toEqual(["1", "101", "201"]);
    const status = new URL(api.calls[0]!.url).searchParams;
    expect(status.get("count")).toBe(String(SUBMISSIONS_PAGE_SIZE));
    expect(store.submissions.size).toBe(300);
    expect(store.states.get("submissions")?.cursor).toBe("1250");
    expect(result).toMatchObject({
      resources: expect.arrayContaining([{ resource: "submissions", status: "synced", rows: 300 }]),
    });
  });

  it("stops after one short page", async () => {
    const store = syncedStore("403486266");
    const api = codeforcesApi();

    await run(store, api);

    expect(statusPages(api)).toEqual(["1"]);
    expect(store.states.get("submissions")?.cursor).toBe("403486266");
  });

  it("falls back to one full fetch when too far behind to page", async () => {
    const pages = MAX_SUBMISSION_PAGES * SUBMISSIONS_PAGE_SIZE;
    const store = syncedStore("1000");
    const api = codeforcesApi({ submissions: syntheticHistory(1000 + pages + 200, pages + 300) });

    await run(store, api);

    expect(statusPages(api)).toEqual(["1", "101", "201", "301", "401", null]);
    expect(store.submissions.size).toBe(pages + 300);
    expect(store.states.get("submissions")?.cursor).toBe(String(1000 + pages + 200));
  });

  it("treats a cursor that isn't a submission id as no cursor", async () => {
    const store = syncedStore("not a number");
    const api = codeforcesApi();

    await run(store, api);

    expect(statusPages(api)).toEqual([null]);
    expect(store.states.get("submissions")?.cursor).toBe("403486266");
  });

  it("keeps the cursor when the account has no submissions yet", async () => {
    const store = memorySyncStore();

    await run(store, codeforcesApi({ submissions: [] }));

    expect(store.states.get("submissions")).toMatchObject({ cursor: null, lastError: null });
  });

  it("updates a verdict that was still being judged", async () => {
    const store = memorySyncStore();
    const clock = fakeClock();
    await run(store, codeforcesApi({ submissions: [{ ...NEWEST, verdict: undefined }, ...history.slice(1)] }), clock);
    expect(store.submissions.get(NEWEST.id)?.verdict).toBe("TESTING");

    clock.advance(10 * MINUTE);
    await run(store, codeforcesApi(), clock);

    expect(store.submissions.get(NEWEST.id)?.verdict).toBe("OK");
  });

  it("keeps a verdict the workspace saved when it reads the submission still being judged", async () => {
    const store = memorySyncStore();
    const clock = fakeClock();
    await run(store, codeforcesApi(), clock);

    // This run read the submission before Codeforces finished, after the watch saved the verdict.
    clock.advance(10 * MINUTE);
    await run(store, codeforcesApi({ submissions: [{ ...NEWEST, verdict: undefined }, ...history.slice(1)] }), clock);

    expect(store.submissions.get(NEWEST.id)?.verdict).toBe("OK");
  });

  it("adds a gym problem from its submission and leaves stored problems alone", async () => {
    const store = syncedStore("403486266");
    const stored = toProblemRow(NEWEST.problem, 8979);
    store.problems.set(stored.problem_id, stored);
    const gym: CfSubmission = {
      ...NEWEST,
      id: 403486300,
      contestId: 100001,
      problem: { contestId: 100001, index: "A", name: "Gym warm-up", tags: [] },
    };

    await run(store, codeforcesApi({ submissions: [gym, ...history] }));

    expect(store.problems.get("100001A")?.url).toBe("https://codeforces.com/gym/100001/problem/A");
    expect(store.problems.get("2305C")?.solved_count).toBe(8979);
    expect(store.submissions.get(403486300)?.problem_id).toBe("100001A");
  });
});

describe("the schedule", () => {
  it("refreshes submissions and the rating every run", async () => {
    const api = codeforcesApi();

    const result = await run(syncedStore("403486266"), api);

    expect(methodsCalled(api)).toEqual(["user.status", "user.rating"]);
    expect(result).toMatchObject({
      ok: true,
      resources: [
        { resource: "submissions", status: "synced" },
        { resource: "rating", status: "synced" },
        { resource: "contests", status: "skipped" },
        { resource: "problemset", status: "skipped" },
      ],
    });
  });

  it("refreshes contests hourly, two minutes early so a 10-minute tick doesn't miss the hour", async () => {
    const due = syncedStore("403486266");
    due.states.set("contests", state("contests", START - 58 * MINUTE));
    const notDue = syncedStore("403486266");
    notDue.states.set("contests", state("contests", START - 58 * MINUTE + 1000));
    const dueApi = codeforcesApi();
    const notDueApi = codeforcesApi();

    await run(due, dueApi);
    await run(notDue, notDueApi);

    expect(methodsCalled(dueApi)).toContain("contest.list");
    expect(methodsCalled(notDueApi)).not.toContain("contest.list");
  });

  it("refreshes the problemset daily, with the same slack", async () => {
    const due = syncedStore("403486266");
    due.states.set("problemset", state("problemset", START - 24 * HOUR + 2 * MINUTE));
    const notDue = syncedStore("403486266");
    notDue.states.set("problemset", state("problemset", START - 24 * HOUR + 3 * MINUTE));
    const dueApi = codeforcesApi();
    const notDueApi = codeforcesApi();

    await run(due, dueApi);
    await run(notDue, notDueApi);

    expect(methodsCalled(dueApi)).toContain("problemset.problems");
    expect(methodsCalled(notDueApi)).not.toContain("problemset.problems");
  });

  it("retries a resource whose last run failed, however recent", async () => {
    const store = syncedStore("403486266");
    store.states.set(
      "contests",
      state("contests", START - 2 * HOUR, { lastRunAt: iso(START - 10 * MINUTE), lastError: "x" }),
    );
    const api = codeforcesApi();

    await run(store, api);

    expect(methodsCalled(api)).toContain("contest.list");
  });

  it("treats an unreadable last success as never", async () => {
    const store = syncedStore("403486266");
    store.states.set("problemset", { ...state("problemset", START), lastSuccessAt: "yesterday-ish" });
    const api = codeforcesApi();

    await run(store, api);

    expect(methodsCalled(api)).toContain("problemset.problems");
  });
});

describe("failures", () => {
  const BAD_REQUEST = () => jsonResponse({ status: "FAILED", comment: "gym: Field should contain boolean value" }, 400);

  it("records one resource's failure, keeps its last success, and syncs the rest", async () => {
    const store = memorySyncStore();
    store.states.set("contests", state("contests", START - 2 * HOUR));

    const result = await run(store, codeforcesApi({ replies: { "contest.list": BAD_REQUEST } }));

    const error = "Codeforces contest.list: gym: Field should contain boolean value";
    expect(result).toEqual({
      status: "done",
      ok: false,
      resources: [
        { resource: "submissions", status: "synced", rows: 40 },
        { resource: "rating", status: "synced", rows: 29 },
        { resource: "contests", status: "failed", error },
        { resource: "problemset", status: "synced", rows: 147 },
      ],
    });
    expect(store.states.get("contests")).toEqual({
      resource: "contests",
      cursor: null,
      lastRunAt: iso(START),
      lastSuccessAt: iso(START - 2 * HOUR),
      lastError: error,
    });
    expect(consoleError).toHaveBeenCalledWith("[sync] Codeforces contests failed:", error);
  });

  it("doesn't stamp the sync time while anything failed", async () => {
    const store = memorySyncStore();

    await run(store, codeforcesApi({ replies: { "contest.list": BAD_REQUEST } }));

    expect(store.lastSyncedAt).toBeNull();
    expect(store.calls).not.toContain("markSynced");
  });

  it("clears the error once the resource succeeds again", async () => {
    const store = syncedStore("403486266");
    store.states.set("contests", state("contests", START - 2 * HOUR, { lastError: "Codeforces contest.list: down" }));

    await run(store, codeforcesApi());

    expect(store.states.get("contests")).toMatchObject({ lastSuccessAt: iso(START), lastError: null });
  });

  it("keeps the submissions cursor when fetching them fails", async () => {
    const store = syncedStore("1000");

    const result = await run(store, codeforcesApi({ replies: { "user.status": BAD_REQUEST } }));

    expect(store.states.get("submissions")).toMatchObject({ cursor: "1000", lastError: expect.stringMatching(/^Codeforces user\.status: /) });
    expect(result).toMatchObject({ ok: false });
  });

  it("reports a database failure the same way", async () => {
    const store = memorySyncStore();
    store.failing.add("upsertRatingChanges");

    const result = await run(store, codeforcesApi());

    expect(result).toMatchObject({
      ok: false,
      resources: [
        { resource: "submissions", status: "synced" },
        { resource: "rating", status: "failed", error: "upsertRatingChanges failed" },
        { resource: "contests", status: "synced" },
        { resource: "problemset", status: "synced" },
      ],
    });
  });

  it("stops calling Codeforces when the run's time is up, and says so", async () => {
    // Every reply takes 14.9 s, inside each call's 15 s limit, so the third
    // ends 44.7 s in: too late to start another within the 45 s budget.
    const clock = fakeClock();
    const replies = slowReplies(clock, 14_900);
    const api = codeforcesApi({ onCall: replies.onCall });

    const result = await run(memorySyncStore(), api, clock);

    expect(methodsCalled(api)).toEqual(["user.status", "user.rating", "contest.list"]);
    expect(replies.limits()).toEqual([15_000, 15_000, 15_000]);
    expect(result).toMatchObject({
      ok: false,
      resources: [
        { status: "synced" },
        { status: "synced" },
        { status: "synced" },
        {
          resource: "problemset",
          status: "failed",
          error: "Codeforces problemset.problems: out of time for this run",
        },
      ],
    });
  });

  it("gives a call only the time left in the run's budget", async () => {
    // 12 s replies: the problemset starts 36 s in, with 9 of the 45 s left.
    const clock = fakeClock();
    const replies = slowReplies(clock, 12_000);

    const result = await run(memorySyncStore(), codeforcesApi({ onCall: replies.onCall }), clock);

    expect(replies.limits()).toEqual([15_000, 15_000, 15_000, 9_000]);
    expect(result).toMatchObject({
      resources: [
        { status: "synced" },
        { status: "synced" },
        { status: "synced" },
        {
          resource: "problemset",
          status: "failed",
          error: "Codeforces problemset.problems: no reply within 9 s",
        },
      ],
    });
  });

  it("gives up, and still gives the lease back, when the sync state can't be saved", async () => {
    const store = memorySyncStore();
    store.failing.add("saveSyncState");

    await expect(run(store, codeforcesApi())).rejects.toThrow("saveSyncState failed");
    expect(store.leaseUntil).toBeNull();
  });
});

describe("what Codeforces no longer lists", () => {
  it("drops a rating change whose contest was rolled back", async () => {
    const store = syncedStore("403486266");
    store.ratingChanges.set("999999", {
      platform: "cf",
      contest_id: "999999",
      contest_name: "A rolled-back round",
      rank: 1,
      old_rating: 1493,
      new_rating: 1600,
      rated_at: iso(START - HOUR),
    });

    await run(store, codeforcesApi());

    expect(store.ratingChanges.has("999999")).toBe(false);
    expect(store.ratingChanges.size).toBe(userRating.result.length);
  });

  it("drops a contest that Codeforces took off its list", async () => {
    const store = memorySyncStore();
    store.contests.set("999999", {
      platform: "cf",
      contest_id: "999999",
      name: "A cancelled round",
      phase: "BEFORE",
      start_at: iso(START + HOUR),
      duration_s: 7_200,
      kind: "CF",
    });

    await run(store, codeforcesApi());

    expect(store.contests.has("999999")).toBe(false);
    expect(store.contests.size).toBe(contestList.result.length);
  });
});

describe("the lease", () => {
  it("is given back when the claim went through but its reply was lost", async () => {
    const store = memorySyncStore();
    const claim = store.claimLease;
    store.claimLease = async (now, until) => {
      await claim(now, until);
      throw new Error("Supabase couldn't take the sync lease: TypeError: fetch failed");
    };

    await expect(run(store, codeforcesApi())).rejects.toThrow("TypeError: fetch failed");
    expect(store.leaseUntil).toBeNull();
    expect(store.calls).toEqual(["claimLease", "releaseLease"]);
  });

  it("takes the lease for 90 seconds from the start of the run", async () => {
    const store = memorySyncStore();
    const claim = vi.spyOn(store, "claimLease");

    await run(store, codeforcesApi());

    expect(claim).toHaveBeenCalledWith(iso(START), iso(START + LEASE_MS));
  });

  it("does nothing while another run holds it", async () => {
    const store = memorySyncStore();
    store.leaseUntil = iso(START + 30_000);
    const api = codeforcesApi();

    await expect(run(store, api)).resolves.toEqual({ status: "busy" });

    expect(api.calls).toHaveLength(0);
    expect(store.calls).toEqual(["claimLease"]);
    expect(store.leaseUntil).toBe(iso(START + 30_000));
  });

  it("takes over a lease that ran out", async () => {
    const store = memorySyncStore();
    store.leaseUntil = iso(START - 1000);

    await expect(run(store, codeforcesApi())).resolves.toMatchObject({ status: "done", ok: true });
    expect(store.leaseUntil).toBeNull();
  });

  it("is given back when the run throws", async () => {
    const store = memorySyncStore();
    store.failing.add("readSyncStates");

    await expect(run(store, codeforcesApi())).rejects.toThrow("readSyncStates failed");
    expect(store.leaseUntil).toBeNull();
  });

  it("logs, and lets the run finish, when it can't be given back", async () => {
    const store = memorySyncStore();
    store.failing.add("releaseLease");

    await expect(run(store, codeforcesApi())).resolves.toMatchObject({ ok: true });
    expect(consoleError).toHaveBeenCalledWith(
      "[sync] couldn't release the Codeforces sync lease:",
      "releaseLease failed",
    );
  });

  it("can't be taken without a Codeforces account", async () => {
    await expect(run(memorySyncStore(null), codeforcesApi())).rejects.toThrow(
      "There's no Codeforces account to sync.",
    );
  });
});

describe("a renamed account", () => {
  const RENAME = { from: "Asish_Uchiha", to: "MalluAsishReddy" };

  it("follows the rename: asks user.info, saves the new handle with the old one kept, and syncs with it", async () => {
    const store = memorySyncStore("Asish_Uchiha");
    const api = codeforcesApi({ rename: RENAME });

    const result = await run(store, api);

    expect(result).toMatchObject({ status: "done", ok: true });
    expect(result.status === "done" && result.resources.slice(0, 2)).toEqual([
      { resource: "submissions", status: "synced", rows: 40 },
      { resource: "rating", status: "synced", rows: 29 },
    ]);
    expect(store.handle).toBe("MalluAsishReddy");
    expect(store.previousHandles).toEqual(["Asish_Uchiha"]);
    // One user.info, and the rating read with the new handle straight away.
    expect(methodsCalled(api).filter((method) => method === "user.info")).toHaveLength(1);
    const ratingHandles = api.calls
      .map((call) => new URL(call.url))
      .filter((url) => url.pathname === "/api/user.rating")
      .map((url) => url.searchParams.get("handle"));
    expect(ratingHandles).toEqual(["MalluAsishReddy"]);
  });

  it("keeps the failure when user.info gives back the same handle", async () => {
    const store = memorySyncStore("Asish_Uchiha");
    // Not a rename: Codeforces doesn't know the handle at all, and user.info echoes it.
    const api = codeforcesApi({ rename: { from: "Asish_Uchiha", to: "Asish_Uchiha" } });

    const result = await run(store, api);

    expect(result.status === "done" && result.resources[0]).toEqual({
      resource: "submissions",
      status: "failed",
      error: "Codeforces user.status: handle: User with handle Asish_Uchiha not found",
    });
    expect(store.handle).toBe("Asish_Uchiha");
    expect(store.previousHandles).toEqual([]);
  });

  it("keeps the first failure, and logs, when user.info fails too", async () => {
    const store = memorySyncStore("Asish_Uchiha");
    const api = codeforcesApi({ rename: RENAME, replies: { "user.info": () => notFound("handles: User with handle Asish_Uchiha not found") } });

    const result = await run(store, api);

    expect(result.status === "done" && result.resources[0]).toMatchObject({
      status: "failed",
      error: "Codeforces user.status: handle: User with handle Asish_Uchiha not found",
    });
    expect(store.handle).toBe("Asish_Uchiha");
    expect(consoleError).toHaveBeenCalledWith(
      "[sync] couldn't check whether Codeforces renamed Asish_Uchiha:",
      expect.stringContaining("user.info"),
    );
  });

  it("asks user.info only when Codeforces says the handle isn't found", async () => {
    const store = memorySyncStore("Asish_Uchiha");
    const api = codeforcesApi({
      replies: { "user.rating": () => jsonResponse({ status: "FAILED", comment: "contestId: Contest with id 1 has not started" }, 400) },
    });

    await run(store, api);

    expect(methodsCalled(api)).not.toContain("user.info");
    expect(store.handle).toBe("Asish_Uchiha");
  });
});
