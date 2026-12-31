import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabaseContestStore } from "./store";

const ROW = {
  problem_id: "2301A",
  verdict: "WRONG_ANSWER",
  judged_on_pretests: true,
  passed_test_count: 0,
  submitted_at: "2026-12-29T14:48:20+00:00",
};

describe("readPreviousHandles", () => {
  it("reads what your Codeforces account was called before, or nothing without an account", async () => {
    const renamed = supabaseWith(on("GET", "cp_accounts", () => jsonResponse([{ previous_handles: ["Asish_Uchiha"] }])));
    const none = supabaseWith(on("GET", "cp_accounts", () => jsonResponse([])));

    await expect(createSupabaseContestStore(renamed.supabase).readPreviousHandles()).resolves.toEqual(["Asish_Uchiha"]);
    expect([sent(renamed.fake, 0).params.get("select"), sent(renamed.fake, 0).params.get("platform")]).toEqual(["previous_handles", "eq.cf"]);
    await expect(createSupabaseContestStore(none.supabase).readPreviousHandles()).resolves.toEqual([]);
  });
});

describe("listFinishedRounds", () => {
  const STARTED = "2026-12-29T14:35:00+00:00";
  const ENDED = "2026-12-29T17:35:00+00:00";

  it("lists your finished rounds that ended after the cutoff, each with how its standings were last read", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_my_contests", () =>
        jsonResponse([
          { contest_id: "2301", start_at: STARTED, end_at: ENDED },
          { contest_id: "2306", start_at: "2027-01-05T14:35:00+00:00", end_at: "2027-01-05T17:35:00+00:00" },
        ]),
      ),
      on("GET", "cp_contest_standings", () =>
        jsonResponse([{ contest_id: "2301", phase: "FINISHED", fetched_at: "2026-12-29T18:58:17.934+00:00" }]),
      ),
    );

    const found = await createSupabaseContestStore(supabase).listFinishedRounds("2026-12-26T00:00:00.000Z");

    expect(found).toEqual([
      {
        contestId: "2301",
        startAt: Date.parse(STARTED),
        endAt: Date.parse(ENDED),
        table: { phase: "FINISHED", fetchedAt: "2026-12-29T18:58:17.934+00:00" },
      },
      {
        contestId: "2306",
        startAt: Date.parse("2027-01-05T14:35:00+00:00"),
        endAt: Date.parse("2027-01-05T17:35:00+00:00"),
        table: null,
      },
    ]);
    const rounds = sent(fake, 0).params;
    expect([rounds.get("phase"), rounds.get("end_at")]).toEqual(["eq.FINISHED", "gt.2026-12-26T00:00:00.000Z"]);
    expect(sent(fake, 1).params.get("contest_id")).toBe("in.(2301,2306)");
  });

  it("asks nothing more when you have no such round", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_my_contests", () => jsonResponse([])));

    await expect(createSupabaseContestStore(supabase).listFinishedRounds("2026-12-26T00:00:00.000Z")).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});

describe("readSubmissions", () => {
  it("reads your contestant submissions to the round, with how many tests each passed", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_submissions", () => jsonResponse([ROW])));

    const found = await createSupabaseContestStore(supabase).readSubmissions("2301");

    expect(found).toEqual([
      {
        problemId: "2301A",
        verdict: "WRONG_ANSWER",
        judgedOnPretests: true,
        passedTestCount: 0,
        submittedAt: "2026-12-29T14:48:20+00:00",
      },
    ]);
    const { params } = sent(fake, 0);
    expect(params.get("select")).toContain("passed_test_count");
    expect([params.get("contest_id"), params.get("in_contest")]).toEqual(["eq.2301", "eq.true"]);
  });

  it("keeps an unknown test count unknown, so such a run is counted as wrong, not excused", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_submissions", () => jsonResponse([{ ...ROW, passed_test_count: null }])));

    const [found] = await createSupabaseContestStore(supabase).readSubmissions("2301");

    expect(found?.passedTestCount).toBeNull();
  });
});
