import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadContestCalendar, loadRunningRound, pickBanner, type ContestSummary } from "./load";

const NOW = Date.parse("2026-12-29T14:00:00.000Z");
const HOUR = 3_600_000;

function row(id: string, startAt: number, overrides: Record<string, unknown> = {}) {
  return {
    contest_id: id,
    name: `Round ${id}`,
    kind: "CF",
    start_at: new Date(startAt).toISOString(),
    duration_s: 7200,
    phase: "BEFORE",
    registered: null,
    ...overrides,
  };
}

function summary(id: string, startAt: number, takingPart = false): ContestSummary {
  return {
    contestId: id,
    name: `Round ${id}`,
    kind: "CF",
    startAt,
    durationS: 7200,
    phase: "BEFORE",
    registered: null,
    takingPart,
  };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("loadContestCalendar", () => {
  test("lists the rounds that haven't ended, soonest first, marking the ones you take part in", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_contests", () =>
        jsonResponse([
          row("2300", NOW - 26 * HOUR, { phase: "FINISHED" }),
          row("2301", NOW - HOUR, { phase: "CODING", registered: true }),
          row("2306", NOW + 7 * 24 * HOUR),
        ]),
      ),
      on("GET", "cp_my_contests", () => jsonResponse([{ contest_id: "2301" }, { contest_id: "2300" }])),
    );

    const load = await loadContestCalendar(supabase, NOW);

    expect(load).toEqual({
      ok: true,
      contests: [
        { ...summary("2301", NOW - HOUR, true), phase: "CODING", registered: true },
        summary("2306", NOW + 7 * 24 * HOUR),
      ],
    });
    const { params } = sent(fake, fake.calls.findIndex((call) => call.url.includes("cp_contests")));
    expect(params.get("platform")).toBe("eq.cf");
    expect(params.get("order")).toBe("start_at.asc");
    expect(params.getAll("start_at")).toEqual([
      `gte.${new Date(NOW - 48 * HOUR).toISOString()}`,
      `lte.${new Date(NOW + 14 * 24 * HOUR).toISOString()}`,
    ]);
  });

  test("says why when the contests can't be read, and logs it", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_contests", refused("permission denied for table cp_contests")),
      on("GET", "cp_my_contests", () => jsonResponse([])),
    );
    await expect(loadContestCalendar(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the contests: permission denied for table cp_contests",
    });
    expect(consoleError).toHaveBeenCalled();
  });

  test("says when they come back in a shape it can't use", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_contests", () => jsonResponse([row("1", NOW, { kind: "TEAMS" })])),
      on("GET", "cp_my_contests", () => jsonResponse([])),
    );
    await expect(loadContestCalendar(supabase, NOW)).resolves.toMatchObject({ ok: false });
  });
});

describe("pickBanner", () => {
  test("shows your running round before any other", () => {
    const contests = [summary("1", NOW - HOUR), summary("2", NOW - HOUR, true), summary("3", NOW + HOUR)];
    expect(pickBanner(contests, NOW)).toEqual({ kind: "yours", contest: contests[1] });
  });

  test("shows a running round you aren't in, then the next round within a day", () => {
    expect(pickBanner([summary("1", NOW - HOUR), summary("3", NOW + HOUR)], NOW)?.kind).toBe("running");
    expect(pickBanner([summary("3", NOW + 23 * HOUR)], NOW)).toMatchObject({ kind: "next", contest: { contestId: "3" } });
  });

  test("shows nothing when the next round is over a day away", () => {
    expect(pickBanner([summary("3", NOW + 25 * HOUR)], NOW)).toBeNull();
  });
});

describe("loadRunningRound", () => {
  test("gives the round and its end while it runs, and nothing before or after", async () => {
    const start = NOW - HOUR;
    const { supabase } = supabaseWith(
      on("GET", "cp_contests", () => jsonResponse([{ name: "Good Bye 2026", start_at: new Date(start).toISOString(), duration_s: 10800 }])),
    );
    await expect(loadRunningRound(supabase, "2301", NOW)).resolves.toEqual({ name: "Good Bye 2026", endAt: start + 10_800_000 });
    await expect(loadRunningRound(supabase, "2301", start - 1)).resolves.toBeNull();
    await expect(loadRunningRound(supabase, "2301", start + 10_800_000)).resolves.toBeNull();
  });

  test("is null for a round it doesn't have, or can't read", async () => {
    const empty = supabaseWith(on("GET", "cp_contests", () => jsonResponse([])));
    await expect(loadRunningRound(empty.supabase, "1", NOW)).resolves.toBeNull();
    const failing = supabaseWith(on("GET", "cp_contests", refused("timeout")));
    await expect(loadRunningRound(failing.supabase, "1", NOW)).resolves.toBeNull();
  });
});
