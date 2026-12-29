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
