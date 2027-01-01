import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { setContestDecision, setContestType, type ContestChangeDeps, type ContestPlanWrites, type Saved } from "./contest-change";
import { createSupabaseContestPlanWrites } from "./contest-store";

const NOW = new Date("2027-01-06T06:30:00Z");

function fakeWrites(result: Saved = { ok: true }) {
  const calls: unknown[][] = [];
  const writes: ContestPlanWrites = {
    setDecision: async (...args) => {
      calls.push(["setDecision", ...args]);
      return result;
    },
    setTypeIncluded: async (...args) => {
      calls.push(["setTypeIncluded", ...args]);
      return result;
    },
  };
  return { calls, writes };
}

const deps = (writes: ContestPlanWrites, isOwner = true): ContestChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });

describe("setContestDecision", () => {
  it("skips or includes a round, and gives it back to its type", async () => {
    const { calls, writes } = fakeWrites();

    expect(await setContestDecision({ contestId: "2091", decision: "skip" }, deps(writes))).toEqual({ ok: true, id: "2091" });
    await setContestDecision({ contestId: "2091", decision: "include" }, deps(writes));
    await setContestDecision({ contestId: "2091", decision: "auto" }, deps(writes));

    expect(calls).toEqual([
      ["setDecision", "2091", "skip", NOW.toISOString()],
      ["setDecision", "2091", "include", NOW.toISOString()],
      ["setDecision", "2091", null, NOW.toISOString()],
    ]);
  });

  it("refuses someone who isn't the owner, and input it can't read, before writing", async () => {
    const { calls, writes } = fakeWrites();

    expect(await setContestDecision({ contestId: "2091", decision: "skip" }, deps(writes, false))).toEqual({
      ok: false,
      error: "You're signed out. Sign in again to change your planner.",
    });
    expect(await setContestDecision({ contestId: "gym1", decision: "skip" }, deps(writes))).toEqual({ ok: false, error: "That isn't a Codeforces round." });
    expect(await setContestDecision({ contestId: "2091", decision: "maybe" }, deps(writes))).toEqual({ ok: false, error: "That isn't include or skip." });
    expect(calls).toEqual([]);
  });

  it("says why a write failed", async () => {
    const { writes } = fakeWrites({ ok: false, error: "permission denied" });

    expect(await setContestDecision({ contestId: "2091", decision: "skip" }, deps(writes))).toEqual({ ok: false, error: "Couldn't save it: permission denied" });
  });
});

describe("setContestType", () => {
  it("switches a round type on or off", async () => {
    const { calls, writes } = fakeWrites();

    expect(await setContestType({ roundType: "div1", included: true }, deps(writes))).toEqual({ ok: true, id: "div1" });
    expect(calls).toEqual([["setTypeIncluded", "div1", true]]);
  });

  it("refuses a type that isn't one", async () => {
    const { calls, writes } = fakeWrites();

    expect(await setContestType({ roundType: "div5", included: true }, deps(writes))).toEqual({ ok: false, error: "That isn't a type of round." });
    expect(calls).toEqual([]);
  });
});

describe("createSupabaseContestPlanWrites", () => {
  it("upserts your word on a round, or deletes it to give the round back to its type", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "pl_contest_plans", noContent), on("DELETE", "pl_contest_plans", noContent));
    const writes = createSupabaseContestPlanWrites(supabase);

    expect(await writes.setDecision("2091", "skip", NOW.toISOString())).toEqual({ ok: true });
    expect(await writes.setDecision("2091", null, NOW.toISOString())).toEqual({ ok: true });

    expect(sent(fake, 0)).toMatchObject({ method: "POST", body: { contest_id: "2091", decision: "skip", decided_at: NOW.toISOString() } });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("contest_id");
    expect(sent(fake, 0).prefer).toContain("resolution=merge-duplicates");
    expect(sent(fake, 1)).toMatchObject({ method: "DELETE" });
    expect(sent(fake, 1).params.get("contest_id")).toBe("eq.2091");
  });

  it("switches a type, and says so when the type isn't there", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", "pl_contest_types", () => jsonResponse([{ round_type: "div1" }])));
    const writes = createSupabaseContestPlanWrites(supabase);

    expect(await writes.setTypeIncluded("div1", true)).toEqual({ ok: true });
    expect(sent(fake, 0)).toMatchObject({ method: "PATCH", body: { included: true } });
    expect(sent(fake, 0).params.get("round_type")).toBe("eq.div1");

    const { supabase: empty } = supabaseWith(on("PATCH", "pl_contest_types", () => jsonResponse([])));
    expect(await createSupabaseContestPlanWrites(empty).setTypeIncluded("div1", true)).toEqual({ ok: false, error: "It isn't there any more: reload the page." });
  });

  it("says why Supabase refused, and that there's no secret key when there isn't one", async () => {
    const { supabase } = supabaseWith(on("POST", "pl_contest_plans", refused("permission denied for table pl_contest_plans")));

    expect(await createSupabaseContestPlanWrites(supabase).setDecision("2091", "skip", NOW.toISOString())).toEqual({
      ok: false,
      error: "permission denied for table pl_contest_plans",
    });
    expect(await createSupabaseContestPlanWrites(null).setTypeIncluded("div1", true)).toEqual({
      ok: false,
      error: "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.",
    });
  });
});
