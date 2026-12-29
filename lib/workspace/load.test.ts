import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse, type FakeFetch } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith, type SentRequest } from "@/test/supabase-fake";
import { loadRecentDrafts, loadWorkspace } from "./load";

const PROBLEM = {
  problem_id: "1985F",
  name: "Final Boss",
  rating: 1500,
  tags: ["binary search"],
  url: "https://codeforces.com/contest/1985/problem/F",
};
const STATEMENT = {
  title: "F. Final Boss",
  time_limit_ms: 2000,
  memory_limit_mb: 256,
  sections: [
    { kind: "legend", html: "<p>$$$h$$$ health.</p>" },
    { kind: "input", title: "Input", html: "<p>One line.</p>" },
  ],
  samples: [{ input: "1\n", output: "3\n" }],
  source_url: "https://codeforces.com/contest/1985/problem/F",
};
const DRAFT = { language: "cpp", code: "int main() {}", updated_at: "2026-12-28T05:00:00+00:00" };
const TEMPLATE = { language: "cpp", code: "#include <bits/stdc++.h>" };
const SUBMISSION = {
  submission_id: 7,
  verdict: "WRONG_ANSWER",
  language: "C++20 (GCC 13-64)",
  submitted_at: "2026-12-27T10:00:00+00:00",
  time_ms: 46,
  memory_kb: 1024,
  passed_test_count: 2,
};

type Replies = Partial<Record<string, () => Response>>;

const SOLUTION = {
  submission_id: 8,
  status: "committed",
  commit_url: "https://github.com/someone/cp-solutions/commit/0123456789abcdef0123456789abcdef01234567",
};

/** A client whose seven workspace reads answer with the rows above, unless `replies` says otherwise. */
function workspaceClient(replies: Replies = {}) {
  const answer = (table: string, rows: unknown[]) => on("GET", table, replies[table] ?? (() => jsonResponse(rows)));
  return supabaseWith(
    answer("cp_problems", [PROBLEM]),
    answer("cp_statements", [STATEMENT]),
    answer("cp_drafts", [DRAFT]),
    answer("cp_templates", [TEMPLATE]),
    answer("cp_submissions", [SUBMISSION]),
    answer("cp_solutions", []),
    answer("cp_upsolve_queue", [{ problem_id: "1985F" }]),
  );
}

/** The request the client sent to `table`. */
function sentTo(fake: FakeFetch, table: string): SentRequest {
  return sent(fake, fake.calls.findIndex((call) => new URL(call.url).pathname === `/rest/v1/${table}`));
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("loadWorkspace", () => {
  test("gathers the problem, its statement, your drafts and templates, and your submissions", async () => {
    const { supabase } = workspaceClient();

    await expect(loadWorkspace(supabase, "1985F")).resolves.toEqual({
      ok: true,
      data: {
        problem: { problemId: "1985F", name: "Final Boss", rating: 1500, tags: ["binary search"], url: PROBLEM.url },
        statement: {
          title: "F. Final Boss",
          timeLimitMs: 2000,
          memoryLimitMb: 256,
          sections: STATEMENT.sections,
          samples: STATEMENT.samples,
          sourceUrl: STATEMENT.source_url,
        },
        drafts: { cpp: { code: "int main() {}", updatedAt: DRAFT.updated_at } },
        templates: { cpp: "#include <bits/stdc++.h>" },
        submissions: [
          {
            id: 7,
            verdict: "WRONG_ANSWER",
            language: "C++20 (GCC 13-64)",
            submittedAt: SUBMISSION.submitted_at,
            timeMs: 46,
            memoryKb: 1024,
            passedTestCount: 2,
            solution: null,
          },
        ],
        inUpsolveQueue: true,
      },
    });
  });

  test("marks each Accepted saved to GitHub with its commit, or still waiting", async () => {
    const accepted = { ...SUBMISSION, submission_id: 8, verdict: "OK" };
    const { supabase, fake } = workspaceClient({
      cp_submissions: () => jsonResponse([accepted, { ...accepted, submission_id: 9 }, { ...accepted, submission_id: 10 }]),
      cp_solutions: () =>
        jsonResponse([SOLUTION, { submission_id: 9, status: "pending", commit_url: null }]),
      cp_upsolve_queue: () => jsonResponse([]),
    });

    const load = await loadWorkspace(supabase, "1985F");

    expect(load.ok && load.data.submissions.map((submission) => submission.solution)).toEqual([
      { status: "committed", url: SOLUTION.commit_url },
      { status: "pending", url: null },
      null,
    ]);
    expect(load.ok && load.data.inUpsolveQueue).toBe(false);
    for (const table of ["cp_solutions", "cp_upsolve_queue"]) {
      const { params } = sentTo(fake, table);
      expect([params.get("platform"), params.get("problem_id")]).toEqual(["eq.cf", "eq.1985F"]);
    }
  });

  test("reads only this problem's rows, and its newest submissions first", async () => {
    const { supabase, fake } = workspaceClient();

    await loadWorkspace(supabase, "1985F");

    for (const table of ["cp_problems", "cp_statements", "cp_drafts", "cp_submissions"]) {
      const { params } = sentTo(fake, table);
      expect([params.get("platform"), params.get("problem_id")]).toEqual(["eq.cf", "eq.1985F"]);
    }
    const submissions = sentTo(fake, "cp_submissions").params;
    expect([submissions.get("order"), submissions.get("limit")]).toEqual(["submitted_at.desc", "50"]);
  });

  test("opens without the extras when the saved solutions or the upsolve queue can't be read", async () => {
    const { supabase } = workspaceClient({
      cp_solutions: refused("relation \"public.cp_solutions\" does not exist", 404, "42P01"),
      cp_upsolve_queue: refused("relation \"public.cp_upsolve_queue\" does not exist", 404, "42P01"),
    });

    const load = await loadWorkspace(supabase, "1985F");

    expect(load).toMatchObject({ ok: true, data: { problem: { problemId: "1985F" }, inUpsolveQueue: false } });
    expect(load.ok && load.data.submissions.map((submission) => submission.solution)).toEqual([null]);
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  test("works before the problem is synced or its statement captured", async () => {
    const { supabase } = workspaceClient({
      cp_problems: () => jsonResponse([]),
      cp_statements: () => jsonResponse([]),
      cp_drafts: () => jsonResponse([]),
      cp_submissions: () => jsonResponse([]),
    });

    await expect(loadWorkspace(supabase, "2400Z")).resolves.toMatchObject({
      ok: true,
      data: { problem: null, statement: null, drafts: {}, submissions: [] },
    });
  });

  test("leaves out drafts and templates in languages the editor doesn't have", async () => {
    const { supabase } = workspaceClient({
      cp_drafts: () => jsonResponse([DRAFT, { ...DRAFT, language: "java" }]),
      cp_templates: () => jsonResponse([{ language: "java", code: "class Main {}" }]),
    });

    await expect(loadWorkspace(supabase, "1985F")).resolves.toMatchObject({
      ok: true,
      data: { drafts: { cpp: { code: DRAFT.code, updatedAt: DRAFT.updated_at } }, templates: {} },
    });
  });

  test("says which read failed, and logs it", async () => {
    const { supabase } = workspaceClient({ cp_drafts: refused("permission denied for table cp_drafts") });

    await expect(loadWorkspace(supabase, "1985F")).resolves.toEqual({
      ok: false,
      error: "Couldn't read your drafts: permission denied for table cp_drafts",
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[workspace] reading your drafts failed:",
      "permission denied for table cp_drafts",
    );
  });

  test("says when a read comes back in a shape it can't use", async () => {
    const { supabase } = workspaceClient({
      cp_statements: () => jsonResponse([{ ...STATEMENT, sections: "<p>not a list</p>" }]),
    });

    await expect(loadWorkspace(supabase, "1985F")).resolves.toEqual({
      ok: false,
      error: "Couldn't read its statement: Supabase returned it in an unexpected shape.",
    });
  });
});

describe("loadRecentDrafts", () => {
  const draftRow = (problemId: string, language: string, updatedAt: string) => ({
    problem_id: problemId,
    language,
    updated_at: updatedAt,
  });

  test("lists each problem's newest draft with the problem's name, newest first", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_drafts", () =>
        jsonResponse([
          draftRow("1985F", "cpp", "2026-12-28T05:00:00+00:00"),
          draftRow("2400Z", "python", "2026-12-27T05:00:00+00:00"),
          draftRow("1985F", "python", "2026-12-26T05:00:00+00:00"),
        ]),
      ),
      on("GET", "cp_problems", () => jsonResponse([{ problem_id: "1985F", name: "Final Boss", rating: 1500 }])),
    );

    await expect(loadRecentDrafts(supabase)).resolves.toEqual({
      ok: true,
      data: [
        { problemId: "1985F", language: "cpp", updatedAt: "2026-12-28T05:00:00+00:00", name: "Final Boss", rating: 1500 },
        { problemId: "2400Z", language: "python", updatedAt: "2026-12-27T05:00:00+00:00", name: null, rating: null },
      ],
    });
  });

  test("reads the newest drafts, then the names of only their problems", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_drafts", () =>
        jsonResponse([draftRow("1985F", "cpp", "2026-12-28T05:00:00+00:00"), draftRow("4A", "java", "2026-12-27T05:00:00+00:00")]),
      ),
      on("GET", "cp_problems", () => jsonResponse([])),
    );

    await loadRecentDrafts(supabase, 5);

    const drafts = sentTo(fake, "cp_drafts").params;
    expect([drafts.get("platform"), drafts.get("order"), drafts.get("limit")]).toEqual(["eq.cf", "updated_at.desc", "5"]);
    expect(sentTo(fake, "cp_problems").params.get("problem_id")).toBe("in.(1985F)");
  });

  test("lists nothing, without a second read, before the first draft", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_drafts", () => jsonResponse([])));

    await expect(loadRecentDrafts(supabase)).resolves.toEqual({ ok: true, data: [] });
    expect(fake.calls).toHaveLength(1);
  });

  test("says when the drafts can't be read", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_drafts", refused("permission denied for table cp_drafts")));

    await expect(loadRecentDrafts(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read your drafts: permission denied for table cp_drafts",
    });
  });

  test("says when the drafts' problems can't be read", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_drafts", () => jsonResponse([draftRow("1985F", "cpp", "2026-12-28T05:00:00+00:00")])),
      on("GET", "cp_problems", () => jsonResponse({ unexpected: true })),
    );

    await expect(loadRecentDrafts(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the drafts' problems: Supabase returned it in an unexpected shape.",
    });
  });
});
