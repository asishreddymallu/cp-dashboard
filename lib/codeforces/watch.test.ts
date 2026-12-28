import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { fakeFetch, jsonResponse, type FakeFetch } from "@/test/fake-fetch";
import userStatus from "@/test/fixtures/codeforces/user.status.json";
import { memorySyncStore, type MemorySyncStore } from "@/test/memory-sync-store";
import { createCodeforcesClient, type CfSubmission } from "./api";
import { checkSubmission, PRESS_ALLOWANCE_S, WATCH_PAGE_SIZE, type WatchDeps } from "./watch";

const history: CfSubmission[] = userStatus.result;
/** The newest recorded submission: 2305C, Accepted days before these checks. */
const NEWEST = history[0]!;
const PROBLEM = "2305C";
/** When each check reaches the server. */
const NOW = Date.parse("2026-12-28T10:00:00.000Z");
/** The press of Submit, in epoch seconds, when a check says it was just now. */
const PRESS = NOW / 1000;
/** Where matching starts for a press just now. */
const SINCE = PRESS - PRESS_ALLOWANCE_S;

const FIRST = { problemId: PROBLEM, since: null, elapsedMs: 0 };
const NEXT = { problemId: PROBLEM, since: SINCE, elapsedMs: 60_000 };

/** A submission to 2305C made `n` seconds after the press (before it when negative), newer than the recording. */
function at(n: number, overrides: Partial<CfSubmission> = {}): CfSubmission {
  return { ...NEWEST, id: NEWEST.id + 100 + n, creationTimeSeconds: PRESS + n, ...overrides };
}

/** Codeforces answering user.status with `submissions`, newest first, or with `reply`. */
function statusApi(submissions: CfSubmission[] | (() => Response)): FakeFetch {
  return fakeFetch((url) => {
    if (typeof submissions === "function") return submissions();
    const count = Number(new URL(url).searchParams.get("count") ?? submissions.length);
    return jsonResponse({ status: "OK", result: submissions.slice(0, count) });
  });
}

function deps(api: FakeFetch, store: MemorySyncStore = memorySyncStore(), overrides: Partial<WatchDeps> = {}) {
  const watchDeps: WatchDeps = {
    isOwner: async () => true,
    connect: () => ({ store, client: createCodeforcesClient({ fetch: api, now: () => NOW, sleep: async () => {} }) }),
    now: () => NOW,
    ...overrides,
  };
  return watchDeps;
}

let errors: MockInstance<typeof console.error>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errors.mockRestore();
});

describe("where matching starts", () => {
  test("is the press, a few seconds early, by this server's clock", async () => {
    const api = statusApi(history);

    expect(await checkSubmission(FIRST, deps(api))).toEqual({
      ok: true,
      handle: "Asish_Uchiha",
      since: SINCE,
      submission: null,
      saved: false,
    });
    const url = new URL(api.calls[0]!.url);
    expect(url.pathname).toBe("/api/user.status");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      handle: "Asish_Uchiha",
      from: "1",
      count: String(WATCH_PAGE_SIZE),
    });
  });

  test("counts back the time the browser says has passed since the press", async () => {
    const reply = await checkSubmission({ ...FIRST, elapsedMs: 7_000 }, deps(statusApi(history)));

    expect(reply).toMatchObject({ ok: true, since: PRESS - 7 - PRESS_ALLOWANCE_S });
  });

  test("stays where the page says once a check has fixed it", async () => {
    expect(await checkSubmission({ ...NEXT, since: 123 }, deps(statusApi(history)))).toMatchObject({ since: 123 });
  });
});

describe("finding your submission", () => {
  test("finds one made after the press even when the first check comes late", async () => {
    const store = memorySyncStore();
    // The press was 7.5 s ago; the submission came 5.5 s after it, before this first check.
    const quick = at(-2, { verdict: "OK" });

    const reply = await checkSubmission({ ...FIRST, elapsedMs: 7_500 }, deps(statusApi([quick, ...history]), store));

    expect(reply).toMatchObject({ submission: { id: quick.id, verdict: "OK" }, saved: true });
  });

  test("doesn't take an earlier attempt at the problem for the new one", async () => {
    const earlier = at(-20, { verdict: "WRONG_ANSWER", passedTestCount: 2 });

    expect(await checkSubmission(NEXT, deps(statusApi([earlier, ...history])))).toMatchObject({ submission: null });
  });

  test("doesn't let an empty first reply make older submissions count", async () => {
    const first = await checkSubmission(FIRST, deps(statusApi([])));
    const next = await checkSubmission({ ...NEXT, since: first.since }, deps(statusApi(history)));

    expect(first).toMatchObject({ ok: true, since: SINCE, submission: null });
    expect(next).toMatchObject({ ok: true, submission: null });
  });

  test("ignores submissions to other problems", async () => {
    const elsewhere = at(1, { problem: { ...NEWEST.problem, index: "D" } });

    expect(await checkSubmission(NEXT, deps(statusApi([elsewhere, ...history])))).toMatchObject({ submission: null });
  });

  test("follows it through the queue and its tests, saving nothing yet", async () => {
    const store = memorySyncStore();

    const queued = await checkSubmission(
      NEXT,
      deps(statusApi([at(1, { verdict: undefined, passedTestCount: 0 }), ...history]), store),
    );
    const testing = await checkSubmission(
      NEXT,
      deps(statusApi([at(1, { verdict: "TESTING", passedTestCount: 3 }), ...history]), store),
    );

    expect(queued).toMatchObject({ submission: { verdict: null, passedTestCount: 0 }, saved: false });
    expect(testing).toMatchObject({ submission: { verdict: "TESTING", passedTestCount: 3 }, saved: false });
    expect(store.calls).not.toContain("upsertSubmissions");
  });

  test("saves a final verdict as the sync would, so an Accepted counts as solved at once", async () => {
    const store = memorySyncStore();
    const accepted = at(1, { verdict: "OK", timeConsumedMillis: 46, memoryConsumedBytes: 3_317_760, testset: "TESTS" });

    const reply = await checkSubmission(NEXT, deps(statusApi([accepted, ...history]), store));

    expect(reply).toEqual({
      ok: true,
      handle: "Asish_Uchiha",
      since: SINCE,
      submission: {
        id: accepted.id,
        verdict: "OK",
        passedTestCount: accepted.passedTestCount,
        timeMs: 46,
        memoryKb: 3240,
        url: `https://codeforces.com/contest/2305/submission/${accepted.id}`,
        pretests: false,
      },
      saved: true,
    });
    // Its problem first, for the foreign key: the problem may not be synced yet.
    expect(store.calls).toEqual(["readHandle", "insertMissingProblems", "upsertSubmissions"]);
    expect(store.problems.has(PROBLEM)).toBe(true);
    expect(store.submissions.get(accepted.id)).toMatchObject({ problem_id: PROBLEM, verdict: "OK", time_ms: 46 });
  });

  test("saves a wrong answer with the test it failed on", async () => {
    const store = memorySyncStore();
    const wrong = at(1, { verdict: "WRONG_ANSWER", passedTestCount: 2 });

    const reply = await checkSubmission(NEXT, deps(statusApi([wrong, ...history]), store));

    expect(reply).toMatchObject({ submission: { verdict: "WRONG_ANSWER", passedTestCount: 2 }, saved: true });
    expect(store.submissions.get(wrong.id)).toMatchObject({ verdict: "WRONG_ANSWER", passed_test_count: 2 });
  });

  test("says when a live round's verdict is on pretests only", async () => {
    const pretests = at(1, { verdict: "OK", testset: "PRETESTS" });

    expect(await checkSubmission(NEXT, deps(statusApi([pretests, ...history])))).toMatchObject({
      submission: { verdict: "OK", pretests: true },
    });
  });

  test("reports the newest submission, and still saves an earlier one that finished", async () => {
    const store = memorySyncStore();
    const first = at(1, { verdict: "WRONG_ANSWER", passedTestCount: 2 });
    const second = at(2, { verdict: "TESTING", passedTestCount: 1 });

    const reply = await checkSubmission(NEXT, deps(statusApi([second, first, ...history]), store));

    expect(reply).toMatchObject({ submission: { id: second.id, verdict: "TESTING" }, saved: false });
    expect(store.submissions.get(first.id)?.verdict).toBe("WRONG_ANSWER");
    expect(store.submissions.has(second.id)).toBe(false);
  });

  test("still reports a final verdict it couldn't save, and logs why", async () => {
    const store = memorySyncStore();
    store.failing.add("upsertSubmissions");

    const reply = await checkSubmission(NEXT, deps(statusApi([at(1, { verdict: "OK" }), ...history]), store));

    expect(reply).toMatchObject({ ok: true, submission: { verdict: "OK" }, saved: false });
    expect(errors).toHaveBeenCalledWith("[watch] couldn't save the verdict:", "upsertSubmissions failed");
  });
});

describe("refusals and failures", () => {
  test("turn away anyone but the owner", async () => {
    const reply = await checkSubmission(FIRST, deps(statusApi(history), undefined, { isOwner: async () => false }));

    expect(reply).toEqual({
      ok: false,
      error: "You're signed out. Sign in again to watch for the verdict.",
      retryable: false,
      since: null,
    });
  });

  test("turn away a request the watch can't take", async () => {
    const requests: unknown[] = [
      null,
      { ...FIRST, problemId: "2305" },
      { ...FIRST, elapsedMs: -1 },
      { problemId: PROBLEM, since: null },
      { ...FIRST, since: -1 },
    ];
    for (const request of requests) {
      expect(await checkSubmission(request, deps(statusApi(history)))).toEqual({
        ok: false,
        error: "That isn't a watch request the dashboard can take.",
        retryable: false,
        since: null,
      });
    }
  });

  test("say when the server can't save verdicts", async () => {
    const reply = await checkSubmission(FIRST, deps(statusApi(history), undefined, { connect: null }));

    expect(reply).toEqual({
      ok: false,
      error: "Watching for verdicts isn't set up: the server has no SUPABASE_SECRET_KEY.",
      retryable: false,
      since: null,
    });
  });

  test("say when there's no Codeforces account to watch, with where matching starts", async () => {
    expect(await checkSubmission(FIRST, deps(statusApi(history), memorySyncStore(null)))).toEqual({
      ok: false,
      error: "There's no Codeforces account to watch: cp_accounts has no 'cf' row.",
      retryable: false,
      since: SINCE,
    });
  });

  test("ask again later when the account can't be read", async () => {
    const store = memorySyncStore();
    store.failing.add("readHandle");

    expect(await checkSubmission(NEXT, deps(statusApi(history), store))).toEqual({
      ok: false,
      error: "readHandle failed",
      retryable: true,
      since: SINCE,
    });
  });

  test("pass on Codeforces' failures, saying whether a later check may work", async () => {
    const busy = statusApi(() => jsonResponse({ status: "FAILED", comment: "Call limit exceeded" }, 503));
    const gone = statusApi(() =>
      jsonResponse({ status: "FAILED", comment: "handle: User with handle Asish_Uchiha not found" }, 400),
    );

    expect(await checkSubmission(FIRST, deps(busy))).toEqual({
      ok: false,
      error: "Codeforces user.status: Call limit exceeded (after 3 attempts)",
      retryable: true,
      since: SINCE,
    });
    expect(await checkSubmission(NEXT, deps(gone))).toEqual({
      ok: false,
      error: "Codeforces user.status: handle: User with handle Asish_Uchiha not found",
      retryable: false,
      since: SINCE,
    });
    expect(errors).toHaveBeenCalledWith("[watch] Codeforces didn't answer:", expect.stringContaining("Call limit"));
  });
});
