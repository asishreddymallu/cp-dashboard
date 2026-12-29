import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubApiError } from "@/lib/github/solutions-repo";
import { MemorySolutionsRepo, MemorySolutionsStore } from "@/test/memory-solutions-store";
import { solutionFile } from "./file";
import {
  CLAIM_MS,
  commitPendingSolutions,
  commitSolution,
  COMMIT_TIME_MS,
  GIVE_UP_AFTER_MS,
  HELD_REASON,
  PUBLIC_REASON,
  saveSolution,
  setupReason,
  SYNC_COMMITS,
  WAITING_REASON,
  type SaveDeps,
} from "./save";

const NOW = Date.parse("2026-12-28T16:00:00.000Z");
const PATH = "codeforces/2227/A.cpp";
const REQUEST = { problemId: "2227A", submissionId: 403938014, language: "cpp", code: "int main() {}\n" };

let store: MemorySolutionsStore;
let repo: MemorySolutionsRepo;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  store = new MemorySolutionsStore(() => NOW);
  repo = new MemorySolutionsRepo();
  store.submissions.set(403938014, accepted());
  store.problems.set("2227A", { name: "Lucky Tickets", rating: 1000, tags: ["greedy"] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function accepted(overrides: Partial<ReturnType<typeof base>> = {}) {
  return { ...base(), ...overrides };
}
function base() {
  return {
    problemId: "2227A",
    verdict: "OK",
    timeMs: 46,
    memoryKb: 3600,
    language: "C++20 (GCC 13-64)",
    submittedAt: "2026-12-28T15:44:00.000Z",
    judgedOnPretests: false,
  };
}

function deps(overrides: Partial<SaveDeps> = {}): SaveDeps {
  return {
    isOwner: async () => true,
    connect: () => ({ store, repo }),
    now: () => NOW,
    ...overrides,
  };
}

const commitDeps = (now = NOW) => ({ store, repo, now: () => now });

describe("saveSolution", () => {
  it("keeps the code and commits it at once", async () => {
    const reply = await saveSolution(REQUEST, deps());

    expect(reply).toEqual({
      ok: true,
      solution: { status: "committed", url: expect.stringMatching(/^https:\/\/github\.com\//), path: PATH },
      clearedFromUpsolve: false,
    });
    expect(repo.writes).toHaveLength(1);
    expect(repo.writes[0]).toMatchObject({
      path: PATH,
      message: "2227A Lucky Tickets (1000): Accepted, submission 403938014",
      replacing: null,
    });
    expect(repo.writes[0]?.text).toContain("// Accepted: https://codeforces.com/contest/2227/submission/403938014\n");
    expect(repo.writes[0]?.text.endsWith("\n\nint main() {}\n")).toBe(true);
    expect(store.row(403938014)).toMatchObject({ status: "committed", githubPath: PATH, lastError: null });
  });

  it("says when the Accepted took the problem off the upsolve queue", async () => {
    store.attempts.set("2227A", [{ verdict: "WRONG_ANSWER", submittedAt: "2026-12-28T15:30:00.000Z" }]);
    const reply = await saveSolution(REQUEST, deps());
    expect(reply).toMatchObject({ ok: true, clearedFromUpsolve: true });
  });

  it("still saves when the upsolve queue can't be read, just without saying it was cleared", async () => {
    store.attempts.set("2227A", [{ verdict: "WRONG_ANSWER", submittedAt: "2026-12-28T15:30:00.000Z" }]);
    store.failing.add("readAttempts");

    const reply = await saveSolution(REQUEST, deps());

    expect(reply).toMatchObject({ ok: true, solution: { status: "committed" }, clearedFromUpsolve: false });
  });

  it("overwrites the file when the problem is solved again, naming the blob it replaces", async () => {
    await saveSolution(REQUEST, deps());
    const firstBlob = repo.files.get(PATH)?.sha;
    store.submissions.set(403938099, accepted({ submittedAt: "2026-12-28T15:59:00.000Z" }));

    const reply = await saveSolution({ ...REQUEST, submissionId: 403938099, code: "// faster\n" }, deps());

    expect(reply).toMatchObject({ ok: true, solution: { status: "committed", path: PATH } });
    expect(repo.writes.map((write) => write.replacing)).toEqual([null, firstBlob]);
    expect(repo.files.get(PATH)?.text).toContain("// faster");
  });

  it("answers with the saved commit when asked twice, never committing twice", async () => {
    const first = await saveSolution(REQUEST, deps());
    const second = await saveSolution(REQUEST, deps());

    expect(second).toEqual(first);
    expect(repo.writes).toHaveLength(1);
  });

  it("refuses everyone but the owner, before reading anything", async () => {
    const connect = vi.fn(() => ({ store, repo }));
    const reply = await saveSolution(REQUEST, deps({ isOwner: async () => false, connect }));
    expect(reply).toEqual({ ok: false, error: expect.stringMatching(/signed out/), retryable: false });
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ["no problem id", { ...REQUEST, problemId: "x" }],
    ["a made-up language", { ...REQUEST, language: "rust" }],
    ["blank code", { ...REQUEST, code: "  \n" }],
    ["code over 64 KB", { ...REQUEST, code: "x".repeat(65_537) }],
    ["no submission id", { ...REQUEST, submissionId: 0 }],
  ])("refuses a request with %s", async (_, input) => {
    expect(await saveSolution(input, deps())).toEqual({
      ok: false,
      error: "That isn't a solution the dashboard can save.",
      retryable: false,
    });
  });

  it("says it isn't set up without the secret key", async () => {
    expect(await saveSolution(REQUEST, deps({ connect: null }))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/SUPABASE_SECRET_KEY/),
    });
  });

  it("keeps the code before the verdict reaches the database, and commits it once the sync brings it", async () => {
    store.submissions.clear();

    const reply = await saveSolution(REQUEST, deps());

    expect(reply).toEqual({
      ok: true,
      solution: { status: "pending", reason: WAITING_REASON, wait: "verdict" },
      clearedFromUpsolve: false,
    });
    expect(store.row(403938014)).toMatchObject({ status: "pending", code: REQUEST.code, lastError: WAITING_REASON });

    // The sync saves the Accepted, then commits what waits for it.
    store.submissions.set(403938014, accepted());
    await commitPendingSolutions({ ...commitDeps(NOW + 60_000), deadline: NOW + 120_000 });
    expect(store.row(403938014)?.status).toBe("committed");
  });

  it("keeps the code of a submission still being judged", async () => {
    store.submissions.set(403938014, accepted({ verdict: "TESTING" }));
    expect(await saveSolution(REQUEST, deps())).toMatchObject({
      ok: true,
      solution: { status: "pending", wait: "verdict" },
    });
    expect(repo.writes).toHaveLength(0);
  });

  it.each([
    ["another problem's", accepted({ problemId: "2227B" }), /is to 2227B, not 2227A/],
    ["a rejected", accepted({ verdict: "WRONG_ANSWER" }), /isn't an Accepted: Codeforces judged it WRONG_ANSWER/],
    ["another language's", accepted({ language: "PyPy 3-64" }), /judged it as PyPy 3-64, but the workspace sent C\+\+20/],
  ])("refuses to keep code for %s submission", async (_, submission, reason) => {
    store.submissions.set(403938014, submission);
    expect(await saveSolution(REQUEST, deps())).toEqual({ ok: false, error: expect.stringMatching(reason), retryable: false });
    expect(store.rows.size).toBe(0);
  });

  it("says why when Supabase fails, and lets the page try again", async () => {
    store.failing.add("addPending");
    expect(await saveSolution(REQUEST, deps())).toEqual({
      ok: false,
      error: "Supabase couldn't addPending: connection reset",
      retryable: true,
    });
  });
});

describe("commitSolution", () => {
  beforeEach(async () => {
    await store.addPending({ submissionId: 403938014, problemId: "2227A", language: "cpp", code: "int main() {}\n" });
  });

  it("keeps a solution pending while the repo isn't set up, saying what's wrong", async () => {
    const problem = "GITHUB_SOLUTIONS_REPO isn't owner/name";
    const state = await commitSolution(403938014, { store, repo: null, setupProblem: problem, now: () => NOW });
    expect(state).toEqual({ status: "pending", reason: setupReason(problem), wait: "retry" });
    expect(store.row(403938014)).toMatchObject({ status: "pending", claimedUntil: null, lastError: setupReason(problem) });
  });

  it("never commits to a public repo", async () => {
    repo.private = false;
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toEqual({ status: "pending", reason: PUBLIC_REASON, wait: "retry" });
    expect(repo.writes).toHaveLength(0);
  });

  it("holds an Accepted on pretests until the system tests", async () => {
    store.submissions.set(403938014, accepted({ judgedOnPretests: true }));
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toEqual({ status: "pending", reason: HELD_REASON, wait: "tests" });
    expect(repo.writes).toHaveLength(0);
  });

  it("skips a solution the full tests failed", async () => {
    store.submissions.set(403938014, accepted({ verdict: "WRONG_ANSWER" }));
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toEqual({ status: "skipped", reason: expect.stringMatching(/isn't an Accepted: Codeforces judged it WRONG_ANSWER/) });
    expect(store.row(403938014)?.status).toBe("skipped");
  });

  it("gives up on a submission Codeforces hasn't judged in a day", async () => {
    store.submissions.clear();
    expect(await commitSolution(403938014, commitDeps(NOW + GIVE_UP_AFTER_MS - 1))).toMatchObject({ wait: "verdict" });
    expect(await commitSolution(403938014, commitDeps(NOW + GIVE_UP_AFTER_MS + 1))).toEqual({
      status: "skipped",
      reason: "Codeforces hasn't judged submission 403938014 in a day, so it isn't saved.",
    });
  });

  it("never overwrites a later Accepted with an older one", async () => {
    const later = solutionFile({
      ...accepted(),
      name: "Lucky Tickets",
      rating: 1000,
      tags: [],
      submissionId: 403999999,
      codeforcesLanguage: "C++20 (GCC 13-64)",
      language: "cpp",
      code: "// later\n",
    });
    await repo.writeFile(PATH, later, "later", null);

    const state = await commitSolution(403938014, commitDeps());

    expect(state).toEqual({ status: "skipped", reason: `A later Accepted is already saved at ${PATH}.` });
    expect(repo.files.get(PATH)?.text).toBe(later);
  });

  it("records a commit whose record was lost instead of committing again", async () => {
    const first = await commitSolution(403938014, commitDeps());
    // The commit went through, but its record didn't: the row is pending again.
    store.rows.set(403938014, { ...store.row(403938014)!, status: "pending", githubPath: null, commitUrl: null });

    const again = await commitSolution(403938014, commitDeps(NOW + CLAIM_MS + 1));

    expect(again).toEqual(first);
    expect(repo.writes).toHaveLength(1);
  });

  it("records the commit that names the submission, not whichever came last", async () => {
    const first = await commitSolution(403938014, commitDeps());
    store.rows.set(403938014, { ...store.row(403938014)!, status: "pending", githubPath: null, commitUrl: null });
    // Right after this commit reads the file, the page commits a newer Accepted to it.
    const read = repo.readFile.bind(repo);
    repo.readFile = async (path) => {
      const file = await read(path);
      const newer = repo.files.get(path);
      await repo.writeFile(path, "// newer\n", "2227A Lucky Tickets (1000): Accepted, submission 403938099", newer?.sha ?? null);
      return file;
    };

    expect(await commitSolution(403938014, commitDeps(NOW + CLAIM_MS + 1))).toEqual(first);
  });

  it("answers busy while another claim holds it, and the page asks again", async () => {
    await store.claim(403938014, new Date(NOW).toISOString(), new Date(NOW + CLAIM_MS).toISOString());
    const state = await commitSolution(403938014, commitDeps(NOW + 1_000));
    expect(state).toEqual({ status: "pending", reason: expect.stringMatching(/another tab or the sync/), wait: "busy" });
    expect(repo.writes).toHaveLength(0);
  });

  it("keeps it pending with GitHub's reason when the commit fails, counting the try", async () => {
    repo.failNext = new GitHubApiError("GitHub refused GITHUB_SOLUTIONS_TOKEN (HTTP 401): it may have expired", false);
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toEqual({ status: "pending", reason: expect.stringMatching(/HTTP 401/), wait: "retry" });
    expect(store.row(403938014)).toMatchObject({ status: "pending", claimedUntil: null, attempts: 1 });
  });

  it("counts every wait as a try", async () => {
    store.submissions.set(403938014, accepted({ judgedOnPretests: true }));
    await commitSolution(403938014, commitDeps());
    await commitSolution(403938014, commitDeps(NOW + 1));
    expect(store.row(403938014)?.attempts).toBe(2);
  });

  it("reports a lease it couldn't take", async () => {
    store.failing.add("claim");
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toEqual({ status: "pending", reason: "Supabase couldn't claim: connection reset", wait: "retry" });
  });

  it("still answers when giving the lease back fails", async () => {
    repo.failNext = new Error("socket hang up");
    store.failing.add("release");
    const state = await commitSolution(403938014, commitDeps());
    expect(state).toMatchObject({ status: "pending", reason: "socket hang up" });
  });

  it("names the problem by its id when the problemset hasn't got it yet", async () => {
    store.problems.clear();
    await commitSolution(403938014, commitDeps());
    expect(repo.writes[0]?.message).toBe("2227A 2227A: Accepted, submission 403938014");
    expect(repo.writes[0]?.text).toContain("// Unrated · no tags");
  });
});

describe("commitPendingSolutions", () => {
  async function pending(id: number, submission = accepted()) {
    store.submissions.set(id, submission);
    await store.addPending({ submissionId: id, problemId: "2227A", language: "cpp", code: `// ${id}\n` });
  }

  it("commits a few pending solutions a run, the oldest first", async () => {
    for (const id of [1, 2, 3, 4]) await pending(id);
    const committed = await commitPendingSolutions({ ...commitDeps(), deadline: NOW + 60_000 });

    expect(committed).toBe(SYNC_COMMITS);
    expect(repo.writes.map((write) => write.text.match(/\/\/ (\d)\n$/)?.[1])).toEqual(["1", "2", "3"]);
    expect(store.row(4)?.status).toBe("pending");
  });

  it("doesn't let solutions waiting for the system tests crowd out the rest", async () => {
    for (const id of [1, 2, 3]) await pending(id, accepted({ judgedOnPretests: true }));
    await pending(4);

    await commitPendingSolutions({ ...commitDeps(), deadline: NOW + 60_000 });
    expect(store.row(4)?.status).toBe("pending");
    // The held three were tried once each; the next run takes the one not tried yet.
    await commitPendingSolutions({ ...commitDeps(NOW + 600_000), deadline: NOW + 660_000 });
    expect(store.row(4)?.status).toBe("committed");
  });

  it("starts no commit without time left for one", async () => {
    await pending(1);
    const committed = await commitPendingSolutions({ ...commitDeps(), deadline: NOW + COMMIT_TIME_MS - 1 });
    expect(committed).toBe(0);
    expect(repo.writes).toHaveLength(0);
  });

  it("logs a failed listing and carries on", async () => {
    store.failing.add("listPending");
    expect(await commitPendingSolutions({ ...commitDeps(), deadline: NOW + 60_000 })).toBe(0);
  });
});
