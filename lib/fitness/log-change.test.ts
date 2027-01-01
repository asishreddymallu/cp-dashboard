import { describe, expect, it } from "vitest";
import type { Written } from "@/lib/supabase/written";
import {
  OUT_OF_WINDOW,
  deleteSet,
  discardSession,
  finishSession,
  logSet,
  reopenSession,
  skipDay,
  startWorkout,
  type LogChangeDeps,
} from "./log-change";
import type { LogWrites, SessionFound } from "./log-store";

// 18:00 on Monday 4 Jan 2027 in India: the window runs back to Tuesday 29 Dec.
const NOW = new Date("2027-01-04T12:30:00Z");
const AT = NOW.toISOString();
const PUSH = "11111111-1111-4111-8111-111111111111";
const BENCH = "22222222-2222-4222-8222-222222222222";
const SESSION = "33333333-3333-4333-8333-333333333333";
const SET = "44444444-4444-4444-8444-444444444444";
const open = (fields: Partial<SessionFound> = {}): SessionFound => ({ id: SESSION, day: "2027-01-04", status: "open", sets: 0, ...fields });

type Reads = Pick<LogWrites, "sessionOn" | "sessionById" | "setDay">;

function fakeWrites(reads: Partial<Reads> = {}, results: Partial<Record<keyof LogWrites, Written>> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: keyof LogWrites) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return results[name] ?? { ok: true, id: name === "insertSession" ? SESSION : "ok" };
    };
  const writes: LogWrites = {
    insertSession: record("insertSession"),
    updateSession: record("updateSession"),
    deleteSession: record("deleteSession"),
    upsertSet: record("upsertSet"),
    deleteSet: record("deleteSet"),
    sessionOn: async () => ({ ok: true, session: null }),
    sessionById: async () => ({ ok: true, session: open({ sets: 2 }) }),
    setDay: async () => ({ ok: true, day: "2027-01-04" }),
    ...reads,
  };
  return { calls, writes };
}

const deps = (writes: LogWrites, isOwner = true): LogChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });
const SET_INPUT = { day: "2027-01-04", workoutId: PUSH, exerciseId: BENCH, setNumber: 2, reps: 8, weightKg: 62.5 };
const SET_ROW = { session_id: SESSION, exercise_id: BENCH, set_number: 2, reps: 8, weight_kg: 62.5, updated_at: AT };

describe("logSet", () => {
  it("makes the day's session for the first set, then logs it", async () => {
    const { calls, writes } = fakeWrites();
    expect(await logSet(SET_INPUT, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls).toEqual([
      ["insertSession", { day: "2027-01-04", workout_id: PUSH, status: "open", finished_at: null }],
      ["upsertSet", SET_ROW],
    ]);
  });

  it("logs into the session there is, a finished one included, without touching it", async () => {
    const { calls, writes } = fakeWrites({ sessionOn: async () => ({ ok: true, session: open({ status: "done", sets: 3 }) }) });
    await logSet(SET_INPUT, deps(writes));
    expect(calls).toEqual([["upsertSet", SET_ROW]]);
  });

  it("opens a skipped day again when a set is logged", async () => {
    const { calls, writes } = fakeWrites({ sessionOn: async () => ({ ok: true, session: open({ status: "skipped" }) }) }, { updateSession: { ok: true, id: SESSION } });
    await logSet(SET_INPUT, deps(writes));
    expect(calls).toEqual([
      ["updateSession", SESSION, { status: "open", finished_at: null, updated_at: AT }],
      ["upsertSet", SET_ROW],
    ]);
  });

  it("uses the session another request made when both logged a first set at once", async () => {
    let reads = 0;
    const { calls, writes } = fakeWrites(
      { sessionOn: async () => ({ ok: true, session: reads++ === 0 ? null : open({ id: "theirs" }) }) },
      { insertSession: { ok: false, error: "dup", constraint: "ft_sessions_once_a_day" } },
    );
    expect(await logSet(SET_INPUT, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(calls.at(-1)).toEqual(["upsertSet", { ...SET_ROW, session_id: "theirs" }]);
  });

  it("takes any of the last 7 India-time days, and nothing older or ahead", async () => {
    const { writes } = fakeWrites();
    expect(await logSet({ ...SET_INPUT, day: "2026-12-29" }, deps(writes))).toEqual({ ok: true, id: "ok" });
    expect(await logSet({ ...SET_INPUT, day: "2026-12-28" }, deps(writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
    expect(await logSet({ ...SET_INPUT, day: "2027-01-05" }, deps(writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
  });

  it("rounds a weight to the gram's hundredth and takes a bodyweight set", async () => {
    const { calls, writes } = fakeWrites({ sessionOn: async () => ({ ok: true, session: open() }) });
    await logSet({ ...SET_INPUT, weightKg: 62.504 }, deps(writes));
    await logSet({ ...SET_INPUT, weightKg: null }, deps(writes));
    expect(calls.map((call) => (call[1] as { weight_kg: number | null }).weight_kg)).toEqual([62.5, null]);
  });

  it.each([
    [{ reps: 0 }, "Reps are 1 to 200."],
    [{ reps: 7.5 }, "Reps are 1 to 200."],
    [{ weightKg: 0 }, "A weight is above 0 and up to 1000 kg."],
    [{ setNumber: 31 }, "A workout holds at most 30 sets of one exercise."],
    [{ day: "2027-02-30" }, "That isn't a day."],
  ])("refuses %j before writing", async (change, error) => {
    const { calls, writes } = fakeWrites();
    expect(await logSet({ ...SET_INPUT, ...change }, deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it("refuses a signed-out caller", async () => {
    const { calls, writes } = fakeWrites();
    expect(await logSet(SET_INPUT, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your workouts." });
    expect(calls).toEqual([]);
  });
});

describe("deleteSet", () => {
  it("deletes a set on a day in the window", async () => {
    const { calls, writes } = fakeWrites();
    await deleteSet({ id: SET }, deps(writes));
    expect(calls).toEqual([["deleteSet", SET]]);
  });

  it("won't touch an older day, and says when the set's gone", async () => {
    const old = fakeWrites({ setDay: async () => ({ ok: true, day: "2026-12-20" }) });
    expect(await deleteSet({ id: SET }, deps(old.writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
    const gone = fakeWrites({ setDay: async () => ({ ok: true, day: null }) });
    expect(await deleteSet({ id: SET }, deps(gone.writes))).toEqual({ ok: false, error: "It isn't there any more: reload the page." });
    expect([...old.calls, ...gone.calls]).toEqual([]);
  });
});

describe("a workout's state", () => {
  it("starts one on a day with no sets yet", async () => {
    const { calls, writes } = fakeWrites();
    expect(await startWorkout({ day: "2027-01-02", workoutId: PUSH }, deps(writes))).toEqual({ ok: true, id: SESSION });
    expect(calls).toEqual([["insertSession", { day: "2027-01-02", workout_id: PUSH, status: "open", finished_at: null }]]);
  });

  it("finishes one with sets now, and reopens it", async () => {
    const { calls, writes } = fakeWrites();
    await finishSession({ id: SESSION }, deps(writes));
    await reopenSession({ id: SESSION }, deps(writes));
    expect(calls).toEqual([
      ["updateSession", SESSION, { status: "done", finished_at: AT, updated_at: AT }],
      ["updateSession", SESSION, { status: "open", finished_at: null, updated_at: AT }],
    ]);
  });

  it("won't finish one with no sets", async () => {
    const { calls, writes } = fakeWrites({ sessionById: async () => ({ ok: true, session: open() }) });
    expect(await finishSession({ id: SESSION }, deps(writes))).toEqual({ ok: false, error: "Log a set first, or skip the day." });
    expect(calls).toEqual([]);
  });

  it("skips a day with nothing logged, whether or not it was started", async () => {
    const fresh = fakeWrites();
    await skipDay({ day: "2027-01-04", workoutId: PUSH }, deps(fresh.writes));
    expect(fresh.calls).toEqual([["insertSession", { day: "2027-01-04", workout_id: PUSH, status: "skipped", finished_at: null }]]);
    const started = fakeWrites({ sessionOn: async () => ({ ok: true, session: open() }) });
    await skipDay({ day: "2027-01-04", workoutId: PUSH }, deps(started.writes));
    expect(started.calls).toEqual([["updateSession", SESSION, { status: "skipped", finished_at: null, updated_at: AT }]]);
  });

  it("won't skip a day with sets, and skips the one another request made", async () => {
    const logged = fakeWrites({ sessionOn: async () => ({ ok: true, session: open({ sets: 1 }) }) });
    expect(await skipDay({ day: "2027-01-04", workoutId: PUSH }, deps(logged.writes))).toEqual({ ok: false, error: "You've logged sets: finish it instead." });
    let reads = 0;
    const raced = fakeWrites(
      { sessionOn: async () => ({ ok: true, session: reads++ === 0 ? null : open({ id: "theirs" }) }) },
      { insertSession: { ok: false, error: "dup", constraint: "ft_sessions_once_a_day" } },
    );
    await skipDay({ day: "2027-01-04", workoutId: PUSH }, deps(raced.writes));
    expect(raced.calls.at(-1)).toEqual(["updateSession", "theirs", { status: "skipped", finished_at: null, updated_at: AT }]);
  });

  it("discards a workout with no sets (Undo after Skip), and not one with sets", async () => {
    const empty = fakeWrites({ sessionById: async () => ({ ok: true, session: open({ status: "skipped" }) }) });
    await discardSession({ id: SESSION }, deps(empty.writes));
    expect(empty.calls).toEqual([["deleteSession", SESSION]]);
    const logged = fakeWrites();
    expect(await discardSession({ id: SESSION }, deps(logged.writes))).toEqual({ ok: false, error: "It has sets logged: delete them first." });
  });

  it("won't change a workout older than the window, or one that's gone", async () => {
    const old = fakeWrites({ sessionById: async () => ({ ok: true, session: open({ day: "2026-12-01", sets: 3 }) }) });
    expect(await finishSession({ id: SESSION }, deps(old.writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
    const gone = fakeWrites({ sessionById: async () => ({ ok: true, session: null }) });
    expect(await reopenSession({ id: SESSION }, deps(gone.writes))).toEqual({ ok: false, error: "It isn't there any more: reload the page." });
    const unread = fakeWrites({ sessionById: async () => ({ ok: false, error: "HTTP 500" }) });
    expect(await finishSession({ id: SESSION }, deps(unread.writes))).toEqual({ ok: false, error: "Couldn't read the workout: HTTP 500" });
  });
});
