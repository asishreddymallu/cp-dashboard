import { describe, expect, test } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, noContent, on, refused, sent, supabaseWith, type Route } from "@/test/supabase-fake";
import { createSupabaseSolutionsStore } from "./store";

const NOW = "2026-12-28T16:00:00.000Z";
const UNTIL = "2026-12-28T16:01:00.000Z";
const SHA = "0123456789abcdef0123456789abcdef01234567";

const ROW = {
  submission_id: 403938014,
  problem_id: "2227A",
  language: "cpp",
  code: "int main() {}",
  status: "pending",
  github_path: null,
  commit_url: null,
  last_error: null,
  attempts: 0,
  created_at: "2026-12-28T15:59:00+00:00",
};

function storeWith(...routes: Route[]) {
  const { supabase, fake } = supabaseWith(...routes);
  return { store: createSupabaseSolutionsStore(supabase), fake };
}

describe("reads", () => {
  test("reads a submission as saving needs it", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_submissions", () =>
        jsonResponse([
          {
            problem_id: "2227A",
            verdict: "OK",
            time_ms: 46,
            memory_kb: 3600,
            language: "C++20 (GCC 13-64)",
            submitted_at: "2026-12-28T15:44:00+00:00",
            judged_on_pretests: false,
          },
        ]),
      ),
    );

    await expect(store.readSubmission(403938014)).resolves.toEqual({
      problemId: "2227A",
      verdict: "OK",
      timeMs: 46,
      memoryKb: 3600,
      language: "C++20 (GCC 13-64)",
      submittedAt: "2026-12-28T15:44:00+00:00",
      judgedOnPretests: false,
    });
    expect(sent(fake, 0).params.get("platform")).toBe("eq.cf");
    expect(sent(fake, 0).params.get("submission_id")).toBe("eq.403938014");
  });

  test("answers null for what isn't there", async () => {
    const { store } = storeWith(
      on("GET", "cp_submissions", () => jsonResponse([])),
      on("GET", "cp_problems", () => jsonResponse([])),
      on("GET", "cp_upsolve_dismissals", () => jsonResponse([])),
      on("GET", "cp_solutions", () => jsonResponse([])),
    );
    await expect(store.readSubmission(1)).resolves.toBeNull();
    await expect(store.readProblem("2227A")).resolves.toBeNull();
    await expect(store.readDismissal("2227A")).resolves.toBeNull();
    await expect(store.readSolution(1)).resolves.toBeNull();
  });

  test("reads a problem's attempts newest first", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_submissions", () =>
        jsonResponse([{ verdict: "WRONG_ANSWER", submitted_at: NOW, in_contest: false, contest_id: "2227" }]),
      ),
    );
    await expect(store.readAttempts("2227A")).resolves.toEqual([
      { verdict: "WRONG_ANSWER", submittedAt: NOW, held: false },
    ]);
    expect(sent(fake, 0).params.get("order")).toBe("submitted_at.desc");
    expect(sent(fake, 0).params.get("problem_id")).toBe("eq.2227A");
    // No round to ask about: one request.
    expect(fake.calls).toHaveLength(1);
  });

  test("holds attempts made in a round that hasn't finished, as the queue does", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_submissions", () =>
        jsonResponse([
          { verdict: "WRONG_ANSWER", submitted_at: NOW, in_contest: true, contest_id: "2306" },
          { verdict: "WRONG_ANSWER", submitted_at: NOW, in_contest: true, contest_id: "2227" },
          { verdict: "WRONG_ANSWER", submitted_at: NOW, in_contest: true, contest_id: "9999" },
          { verdict: "WRONG_ANSWER", submitted_at: NOW, in_contest: false, contest_id: "2306" },
        ]),
      ),
      on("GET", "cp_contests", () =>
        jsonResponse([
          { contest_id: "2306", phase: "SYSTEM_TEST" },
          { contest_id: "2227", phase: "FINISHED" },
        ]),
      ),
    );
    const attempts = await store.readAttempts("2306A");

    expect(attempts.map((attempt) => attempt.held)).toEqual([true, false, false, false]);
    expect(sent(fake, 1).params.get("contest_id")).toBe("in.(2306,2227,9999)");
  });

  test("reads the problem and its dismissal", async () => {
    const { store } = storeWith(
      on("GET", "cp_problems", () => jsonResponse([{ name: "Lucky Tickets", rating: null, tags: ["greedy"] }])),
      on("GET", "cp_upsolve_dismissals", () => jsonResponse([{ dismissed_at: NOW }])),
    );
    await expect(store.readProblem("2227A")).resolves.toEqual({ name: "Lucky Tickets", rating: null, tags: ["greedy"] });
    await expect(store.readDismissal("2227A")).resolves.toBe(NOW);
  });

  test("says what it was reading when Supabase refuses", async () => {
    const { store } = storeWith(on("GET", "cp_submissions", refused("permission denied for table cp_submissions")));
    await expect(store.readSubmission(1)).rejects.toThrow(
      "Supabase couldn't read the submission: permission denied for table cp_submissions",
    );
  });

  test("rejects a row in an unexpected shape", async () => {
    const { store } = storeWith(on("GET", "cp_solutions", () => jsonResponse([{ ...ROW, language: "rust" }])));
    await expect(store.readSolution(1)).rejects.toThrow("Supabase returned the solution in an unexpected shape.");
  });
});

describe("writes", () => {
  test("keeps a pending solution, leaving one already kept alone", async () => {
    const { store, fake } = storeWith(on("POST", "cp_solutions", created));
    await store.addPending({ submissionId: 403938014, problemId: "2227A", language: "cpp", code: "x" });

    const request = sent(fake, 0);
    expect(request.params.get("on_conflict")).toBe("platform,submission_id");
    expect(request.prefer).toContain("resolution=ignore-duplicates");
    expect(request.body).toEqual({
      platform: "cf",
      submission_id: 403938014,
      problem_id: "2227A",
      language: "cpp",
      code: "x",
    });
  });

  test("claims a pending row whose lease is free or over, and returns it", async () => {
    const { store, fake } = storeWith(on("PATCH", "cp_solutions", () => jsonResponse([ROW])));

    await expect(store.claim(403938014, NOW, UNTIL)).resolves.toMatchObject({
      submissionId: 403938014,
      attempts: 0,
      createdAt: "2026-12-28T15:59:00+00:00",
    });

    const request = sent(fake, 0);
    expect(request.params.get("status")).toBe("eq.pending");
    expect(request.params.get("or")).toBe(`(claimed_until.is.null,claimed_until.lt."${NOW}")`);
    expect(request.body).toEqual({ claimed_until: UNTIL });
  });

  test("answers null when the claim takes nothing", async () => {
    const { store } = storeWith(on("PATCH", "cp_solutions", () => jsonResponse([])));
    await expect(store.claim(1, NOW, UNTIL)).resolves.toBeNull();
  });

  test("records a commit and frees the lease", async () => {
    const { store, fake } = storeWith(on("PATCH", "cp_solutions", noContent));
    await store.markCommitted(403938014, {
      path: "codeforces/2227/A.cpp",
      sha: SHA,
      url: `https://github.com/o/r/commit/${SHA}`,
      at: NOW,
    });
    expect(sent(fake, 0).params.get("submission_id")).toBe("eq.403938014");
    expect(sent(fake, 0).body).toEqual({
      status: "committed",
      github_path: "codeforces/2227/A.cpp",
      commit_sha: SHA,
      commit_url: `https://github.com/o/r/commit/${SHA}`,
      committed_at: NOW,
      claimed_until: null,
      last_error: null,
    });
  });

  test("gives a row back with its reason, or skips it", async () => {
    const { store, fake } = storeWith(on("PATCH", "cp_solutions", noContent));
    await store.release(1, "GitHub failed (HTTP 502)", 2);
    await store.markSkipped(1, "A later Accepted is already saved.");
    expect(sent(fake, 0).body).toEqual({ claimed_until: null, last_error: "GitHub failed (HTTP 502)", attempts: 2 });
    expect(sent(fake, 1).body).toEqual({
      status: "skipped",
      claimed_until: null,
      last_error: "A later Accepted is already saved.",
    });
  });

  test("lists pending solutions, the least-tried first, then the oldest", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_solutions", () => jsonResponse([{ submission_id: 1 }, { submission_id: 2 }])),
    );
    await expect(store.listPending(3)).resolves.toEqual([1, 2]);
    expect(sent(fake, 0).params.get("status")).toBe("eq.pending");
    expect(sent(fake, 0).params.get("order")).toBe("attempts.asc,created_at.asc");
    expect(sent(fake, 0).params.get("limit")).toBe("3");
  });

  test("says what it was doing when a write is refused", async () => {
    const { store } = storeWith(
      on("POST", "cp_solutions", refused("new row violates check constraint")),
      on("PATCH", "cp_solutions", refused("permission denied")),
    );
    await expect(store.addPending({ submissionId: 1, problemId: "1A", language: "cpp", code: "x" })).rejects.toThrow(
      "Supabase couldn't keep the solution: new row violates check constraint",
    );
    await expect(store.markSkipped(1, "x")).rejects.toThrow("Supabase couldn't record the skip: permission denied");
  });
});
