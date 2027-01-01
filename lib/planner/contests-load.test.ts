import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadPlannerContests } from "./contests-load";

const NOW = Date.parse("2027-01-06T12:00:00+05:30");

const contestRow = (fields: Record<string, unknown>) => ({
  contest_id: "2091",
  name: "Codeforces Round 1001 (Div. 2)",
  start_at: "2027-01-09T14:35:00+00:00",
  duration_s: 7200,
  registered: null,
  ...fields,
});
const TYPES = [
  { round_type: "div1", included: false },
  { round_type: "div2", included: true },
  { round_type: "other", included: true },
];

const routes = (contests: unknown[], plans: unknown[] = [], types: unknown[] = TYPES) => [
  on("GET", "cp_contests", () => jsonResponse(contests)),
  on("GET", "pl_contest_plans", () => jsonResponse(plans)),
  on("GET", "pl_contest_types", () => jsonResponse(types)),
];

describe("loadPlannerContests", () => {
  it("reads Codeforces rounds from two days back, your word on each, and the type switches", async () => {
    const { supabase, fake } = supabaseWith(
      ...routes(
        [
          contestRow({ contest_id: "2090", name: "Codeforces Round 1001 (Div. 1)", registered: true }),
          contestRow({}),
          contestRow({ contest_id: "2093", name: "Kotlin Heroes: Episode 12", start_at: "2027-01-12T14:35:00+00:00" }),
        ],
        [{ contest_id: "2093", decision: "skip", decided_at: "2027-01-05T10:00:00+00:00" }],
      ),
    );

    const load = await loadPlannerContests(supabase, NOW);

    const contests = fake.calls.findIndex((call) => call.url.includes("cp_contests"));
    expect(sent(fake, contests).params.get("platform")).toBe("eq.cf");
    expect(sent(fake, contests).params.get("start_at")).toBe("gte.2027-01-04T06:30:00.000Z");
    expect(load.ok && load.contests.map((contest) => [contest.contestId, contest.inPlanner, contest.reason])).toEqual([
      ["2090", true, "You're registered"],
      ["2091", true, "Div. 2 rounds are in by default"],
      ["2093", false, "Skipped by you"],
    ]);
    expect(load.ok && load.contests[2]?.decidedAt).toBe(Date.parse("2027-01-05T10:00:00Z"));
    expect(load.ok && load.contests[1]?.decidedAt).toBeNull();
    expect(load.ok && load.types).toEqual([
      { roundType: "div1", included: false },
      { roundType: "div2", included: true },
      { roundType: "other", included: true },
    ]);
  });

  it("leaves out rounds that have ended", async () => {
    const { supabase } = supabaseWith(...routes([contestRow({ contest_id: "2080", start_at: "2027-01-05T14:35:00+00:00" }), contestRow({})]));

    const load = await loadPlannerContests(supabase, NOW);

    expect(load.ok && load.contests.map((contest) => contest.contestId)).toEqual(["2091"]);
  });

  it("says why when Supabase refuses", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_contests", () => jsonResponse([])),
      on("GET", "pl_contest_plans", refused("permission denied for table pl_contest_plans")),
      on("GET", "pl_contest_types", () => jsonResponse(TYPES)),
    );

    expect(await loadPlannerContests(supabase, NOW)).toEqual({ ok: false, error: "permission denied for table pl_contest_plans" });
  });

  it("says so when a row isn't the shape it expects", async () => {
    const { supabase } = supabaseWith(...routes([contestRow({})], [{ contest_id: "2091", decision: "maybe", decided_at: "2027-01-05T10:00:00+00:00" }]));

    expect(await loadPlannerContests(supabase, NOW)).toEqual({ ok: false, error: "Supabase returned the contests in an unexpected shape." });
  });
});
