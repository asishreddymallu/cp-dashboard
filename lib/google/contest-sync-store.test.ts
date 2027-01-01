import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabaseContestSyncStore } from "./contest-sync-store";

const AT = new Date("2027-01-06T06:30:00Z");
const TYPES = [{ round_type: "div2", included: true }];
const contestRow = (id: string, start: string) => ({ contest_id: id, name: `Codeforces Round ${id} (Div. 2)`, start_at: start, duration_s: 7200, registered: null });

describe("createSupabaseContestSyncStore", () => {
  it("reads the rounds' events", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_contest_events", () =>
        jsonResponse([
          {
            contest_id: "2091",
            event_id: "e1",
            etag: null,
            start_at: "2027-01-09T14:35:00+00:00",
            end_at: "2027-01-09T16:35:00+00:00",
            fingerprint: "f",
            event_updated_at: "2027-01-06T06:00:00+00:00",
          },
        ]),
      ),
    );

    expect(await createSupabaseContestSyncStore(supabase).contestMappings()).toEqual({
      ok: true,
      value: [
        {
          contestId: "2091",
          eventId: "e1",
          etag: null,
          start: Date.parse("2027-01-09T14:35:00Z"),
          end: Date.parse("2027-01-09T16:35:00Z"),
          fingerprint: "f",
          eventUpdatedAt: Date.parse("2027-01-06T06:00:00Z"),
        },
      ],
    });
  });

  it("saves and forgets an event by round", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "pl_contest_events", noContent), on("DELETE", "pl_contest_events", noContent));
    const store = createSupabaseContestSyncStore(supabase);

    await store.saveContestMapping(
      { contestId: "2091", eventId: "e1", etag: "\"3\"", start: Date.parse("2027-01-09T14:35:00Z"), end: Date.parse("2027-01-09T16:35:00Z"), fingerprint: "f", eventUpdatedAt: AT.getTime() },
      AT,
    );
    await store.deleteContestMapping("2091");

    expect(sent(fake, 0).body).toEqual({
      contest_id: "2091",
      event_id: "e1",
      etag: "\"3\"",
      start_at: "2027-01-09T14:35:00.000Z",
      end_at: "2027-01-09T16:35:00.000Z",
      fingerprint: "f",
      event_updated_at: AT.toISOString(),
      synced_at: AT.toISOString(),
    });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("contest_id");
    expect(sent(fake, 1)).toMatchObject({ method: "DELETE" });
    expect(sent(fake, 1).params.get("contest_id")).toBe("eq.2091");
  });

  it("reads the rounds in the window and the ones named, once each, with whether they're in the Planner", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_contests", () => jsonResponse([contestRow("2091", "2027-01-09T14:35:00+00:00")])),
      on("GET", "pl_contest_plans", () => jsonResponse([{ contest_id: "2080", decision: "skip", decided_at: "2027-01-01T00:00:00+00:00" }])),
      on("GET", "pl_contest_types", () => jsonResponse(TYPES)),
    );

    const read = await createSupabaseContestSyncStore(supabase).plannerContests(["2091"], Date.parse("2026-12-07T06:30:00Z"));

    expect(read.ok && read.value.map((contest) => [contest.contestId, contest.inPlanner])).toEqual([["2091", true]]);
    const named = fake.calls.map((_, index) => sent(fake, index)).find((request) => request.table === "cp_contests" && request.params.has("contest_id"));
    expect(named?.params.get("contest_id")).toBe("in.(2091)");
  });

  it("records a Skip, as a delete in Google means", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "pl_contest_plans", noContent));

    expect(await createSupabaseContestSyncStore(supabase).skipContest("2091", AT)).toEqual({ ok: true, value: null });
    expect(sent(fake, 0).body).toEqual({ contest_id: "2091", decision: "skip", decided_at: AT.toISOString() });
    expect(sent(fake, 0).prefer).toContain("resolution=merge-duplicates");
  });

  it("says why Supabase refused, and that there's no secret key when there isn't one", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_contests", refused("permission denied for table cp_contests")),
      on("GET", "pl_contest_plans", () => jsonResponse([])),
      on("GET", "pl_contest_types", () => jsonResponse(TYPES)),
    );

    expect(await createSupabaseContestSyncStore(supabase).plannerContests([], 0)).toEqual({ ok: false, error: "permission denied for table cp_contests" });
    expect(await createSupabaseContestSyncStore(null).contestMappings()).toEqual({
      ok: false,
      error: "The server has no SUPABASE_SECRET_KEY, so Google can't be synced.",
    });
  });
});
