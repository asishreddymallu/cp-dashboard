import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubApiError } from "@/lib/github/solutions-repo";
import { MemorySolutionsRepo, MemorySolutionsStore } from "@/test/memory-solutions-store";
import { solutionFile } from "./file";
import {
  CLAIM_MS,
  commitPendingSolutions,
  commitSolution,
  COMMIT_TIME_MS,
  HELD_REASON,
  saveSolution,
  SETUP_REASON,
  SYNC_COMMITS,
  type SaveDeps,
} from "./save";

const NOW = Date.parse("2026-12-28T16:00:00.000Z");
const PATH = "codeforces/2227/A.cpp";
const REQUEST = { problemId: "2227A", submissionId: 403938014, language: "cpp", code: "int main() {}\n" };

let store: MemorySolutionsStore;
let repo: MemorySolutionsRepo;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  store = new MemorySolutionsStore();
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

  it("asks again later when the Accepted isn't saved yet", async () => {
    store.submissions.clear();
    expect(await saveSolution(REQUEST, deps())).toMatchObject({ ok: false, retryable: true });
    expect(store.rows.size).toBe(0);
  });

  it.each([
    ["another problem's", accepted({ problemId: "2227B" }), /isn't to 2227A/],
    ["a rejected", accepted({ verdict: "WRONG_ANSWER" }), /isn't an Accepted/],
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

  it("keeps a solution pending while the repo isn't set up", async () => {
    const state = await commitSolution(403938014, { store, repo: null, now: () => NOW });
    expect(state).toEqual({ status: "pending", reason: SETUP_REASON, held: false });
    expect(store.row(403938014)).toMatchObject({ status: "pending", claimedUntil: null, lastError: SETUP_REASON });
  });

  it("holds an Accepted on pretests until the system tests", async () => {
    store.submissions.set(403938014, accepted({ judgedOnPretests: true }));
    const state = await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(state).toEqual({ status: "pending", reason: HELD_REASON, held: true });
    expect(repo.writes).toHaveLength(0);
  });

  it("skips a solution the full tests failed", async () => {
    store.submissions.set(403938014, accepted({ verdict: "WRONG_ANSWER" }));
    const state = await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(state).toEqual({ status: "skipped", reason: expect.stringMatching(/full tests failed it \(WRONG_ANSWER\)/) });
    expect(store.row(403938014)?.status).toBe("skipped");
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

    const state = await commitSolution(403938014, { store, repo, now: () => NOW });

    expect(state).toEqual({ status: "skipped", reason: `A later Accepted is already saved at ${PATH}.` });
    expect(repo.files.get(PATH)?.text).toBe(later);
  });

  it("records a commit whose record was lost instead of committing again", async () => {
    const first = await commitSolution(403938014, { store, repo, now: () => NOW });
    // The commit went through, but its record didn't: the row is pending again.
    store.rows.set(403938014, { ...store.row(403938014)!, status: "pending", githubPath: null, commitUrl: null });

    const again = await commitSolution(403938014, { store, repo, now: () => NOW + CLAIM_MS + 1 });

    expect(again).toEqual(first);
    expect(repo.writes).toHaveLength(1);
  });

  it("leaves a solution alone while another claim holds it", async () => {
    await store.claim(403938014, new Date(NOW).toISOString(), new Date(NOW + CLAIM_MS).toISOString());
    const state = await commitSolution(403938014, { store, repo, now: () => NOW + 1_000 });
    expect(state).toEqual({ status: "pending", reason: expect.stringMatching(/another tab or the sync/), held: false });
    expect(repo.writes).toHaveLength(0);
  });

  it("keeps it pending with GitHub's reason when the commit fails, counting the try", async () => {
    repo.failNext = new GitHubApiError("GitHub refused GITHUB_SOLUTIONS_TOKEN (HTTP 401): it may have expired", false);
    const state = await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(state).toEqual({ status: "pending", reason: expect.stringMatching(/HTTP 401/), held: false });
    expect(store.row(403938014)).toMatchObject({ status: "pending", claimedUntil: null, attempts: 1 });
  });

  it("reports a lease it couldn't take", async () => {
    store.failing.add("claim");
    const state = await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(state).toEqual({ status: "pending", reason: "Supabase couldn't claim: connection reset", held: false });
  });

  it("still answers when giving the lease back fails", async () => {
    repo.failNext = new Error("socket hang up");
    store.failing.add("release");
    const state = await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(state).toMatchObject({ status: "pending", reason: "socket hang up" });
  });

  it("names the problem by its id when the problemset hasn't got it yet", async () => {
    store.problems.clear();
    await commitSolution(403938014, { store, repo, now: () => NOW });
    expect(repo.writes[0]?.message).toBe("2227A 2227A: Accepted, submission 403938014");
    expect(repo.writes[0]?.text).toContain("// Unrated · no tags");
  });
});

describe("commitPendingSolutions", () => {
  async function pending(id: number) {
    store.submissions.set(id, accepted());
    await store.addPending({ submissionId: id, problemId: "2227A", language: "cpp", code: `// ${id}\n` });
  }

  it("commits the oldest few pending solutions in order", async () => {
    for (const id of [1, 2, 3, 4]) await pending(id);
    const committed = await commitPendingSolutions({ store, repo, now: () => NOW, deadline: NOW + 60_000 });

    expect(committed).toBe(SYNC_COMMITS);
    expect(repo.writes.map((write) => write.text.match(/\/\/ (\d)\n$/)?.[1])).toEqual(["1", "2", "3"]);
    expect(store.row(4)?.status).toBe("pending");
  });

  it("starts no commit without time left for one", async () => {
    await pending(1);
    const committed = await commitPendingSolutions({ store, repo, now: () => NOW, deadline: NOW + COMMIT_TIME_MS - 1 });
    expect(committed).toBe(0);
    expect(repo.writes).toHaveLength(0);
  });

  it("logs a failed listing and carries on", async () => {
    store.failing.add("listPending");
    expect(await commitPendingSolutions({ store, repo, now: () => NOW, deadline: NOW + 60_000 })).toBe(0);
  });
});
