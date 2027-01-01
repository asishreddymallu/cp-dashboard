import { describe, expect, it, vi } from "vitest";
import type { Written } from "@/lib/supabase/written";
import {
  deleteExercise,
  deleteWorkout,
  moveWorkoutExercise,
  removeWorkoutExercise,
  saveExercise,
  saveWorkout,
  saveWorkoutExercise,
  setExerciseArchived,
  setSplitDay,
  setWorkoutArchived,
  type SplitChangeDeps,
} from "./split-change";
import { weekdayList } from "./format";
import type { PlacedExercise, SplitWrites } from "./split-store";

const NOW = new Date("2027-01-04T12:30:00Z");
const AT = NOW.toISOString();
const PUSH = "11111111-1111-4111-8111-111111111111";
const BENCH = "22222222-2222-4222-8222-222222222222";
const OHP = "33333333-3333-4333-8333-333333333333";
const WE1 = "44444444-4444-4444-8444-444444444444";
const WE2 = "55555555-5555-4555-8555-555555555555";
const WE3 = "66666666-6666-4666-8666-666666666666";

type Reads = Pick<SplitWrites, "activeExercises" | "exerciseHolds" | "workoutHolds" | "workoutExercises" | "workoutExercise">;

function fakeWrites(reads: Partial<Reads> = {}, result: Written = { ok: true, id: "new" }, results: Partial<Record<keyof SplitWrites, Written>> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: keyof SplitWrites) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return results[name] ?? result;
    };
  const writes: SplitWrites = {
    insertExercise: record("insertExercise"),
    updateExercise: record("updateExercise"),
    deleteExercise: record("deleteExercise"),
    insertWorkout: record("insertWorkout"),
    updateWorkout: record("updateWorkout"),
    deleteWorkout: record("deleteWorkout"),
    insertWorkoutExercise: record("insertWorkoutExercise"),
    updateWorkoutExercise: record("updateWorkoutExercise"),
    deleteWorkoutExercise: record("deleteWorkoutExercise"),
    setSplitDay: record("setSplitDay"),
    clearSplitDay: record("clearSplitDay"),
    activeExercises: async () => ({ ok: true, rows: [{ id: BENCH, name: "Bench press" }] }),
    exerciseHolds: async () => ({ ok: true, name: "Bench press", sets: 0, workouts: 0 }),
    workoutHolds: async () => ({ ok: true, name: "Push", archived: false, weekdays: [], sessions: 0 }),
    workoutExercises: async () => ({ ok: true, rows: [] }),
    workoutExercise: async () => ({ ok: true, row: null }),
    ...reads,
  };
  return { calls, writes };
}

const deps = (writes: SplitWrites, isOwner = true): SplitChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });
const placed = (id: string, exerciseId: string, position: number): PlacedExercise => ({ id, workout_id: PUSH, exercise_id: exerciseId, position });
const ROW = { id: null, workoutId: PUSH, exerciseName: " bench PRESS ", targetSets: 4, repsLow: 8, repsHigh: 10, targetWeightKg: 60.004, restSeconds: 120 };

describe("every split change", () => {
  it("refuses a signed-out caller before reading or writing anything", async () => {
    const { calls, writes } = fakeWrites();
    for (const change of [saveExercise, saveWorkout, saveWorkoutExercise, setSplitDay, deleteWorkout, moveWorkoutExercise]) {
      expect(await change({}, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your workouts." });
    }
    expect(calls).toEqual([]);
  });
});

describe("exercises", () => {
  it("adds one, renames one, and puts a clash of names in words", async () => {
    const { calls, writes } = fakeWrites();
    expect(await saveExercise({ id: null, name: " Squat " }, deps(writes))).toEqual({ ok: true, id: "new" });
    await saveExercise({ id: BENCH, name: "Bench" }, deps(writes));
    expect(calls).toEqual([
      ["insertExercise", { name: "Squat" }],
      ["updateExercise", BENCH, { name: "Bench", updated_at: AT }],
    ]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const clash = fakeWrites({}, { ok: false, error: "dup", constraint: "ft_exercises_name_active" });
    expect(await saveExercise({ id: null, name: "Squat" }, deps(clash.writes))).toEqual({ ok: false, error: "You have an exercise called Squat already." });
    log.mockRestore();
  });

  it("refuses a name that's blank or too long", async () => {
    const { writes } = fakeWrites();
    expect(await saveExercise({ id: null, name: "  " }, deps(writes))).toEqual({ ok: false, error: "Give the exercise a name, like Bench press." });
    expect(await saveExercise({ id: null, name: "x".repeat(61) }, deps(writes))).toEqual({ ok: false, error: "An exercise's name is at most 60 characters." });
  });

  it("archives and restores one", async () => {
    const { calls, writes } = fakeWrites();
    await setExerciseArchived({ id: BENCH, archived: true }, deps(writes));
    await setExerciseArchived({ id: BENCH, archived: false }, deps(writes));
    expect(calls).toEqual([
      ["updateExercise", BENCH, { archived_at: AT, updated_at: AT }],
      ["updateExercise", BENCH, { archived_at: null, updated_at: AT }],
    ]);
  });

  it("won't archive one still in a workout, which an edit would then split into a new exercise", async () => {
    const { calls, writes } = fakeWrites({ exerciseHolds: async () => ({ ok: true, name: "Bench press", sets: 12, workouts: 1 }) });
    expect(await setExerciseArchived({ id: BENCH, archived: true }, deps(writes))).toEqual({
      ok: false,
      error: "Bench press is in a workout: take it out of the workout first.",
    });
    expect(calls).toEqual([]);
  });

  it("deletes one nothing hangs off, and says why not for the rest", async () => {
    const free = fakeWrites();
    expect(await deleteExercise({ id: BENCH }, deps(free.writes))).toEqual({ ok: true, id: "new" });
    expect(free.calls).toEqual([["deleteExercise", BENCH]]);
    const logged = fakeWrites({ exerciseHolds: async () => ({ ok: true, name: "Bench press", sets: 3, workouts: 1 }) });
    expect(await deleteExercise({ id: BENCH }, deps(logged.writes))).toEqual({ ok: false, error: "Bench press has logged sets: archive it to keep its history." });
    const inWorkout = fakeWrites({ exerciseHolds: async () => ({ ok: true, name: "Bench press", sets: 0, workouts: 1 }) });
    expect(await deleteExercise({ id: BENCH }, deps(inWorkout.writes))).toEqual({ ok: false, error: "Bench press is in a workout: take it out of the workout first." });
    expect([...logged.calls, ...inWorkout.calls]).toEqual([]);
  });
});

describe("workouts", () => {
  it("adds and renames one", async () => {
    const { calls, writes } = fakeWrites();
    await saveWorkout({ id: null, name: "Push" }, deps(writes));
    await saveWorkout({ id: PUSH, name: "Push A" }, deps(writes));
    expect(calls).toEqual([
      ["insertWorkout", { name: "Push" }],
      ["updateWorkout", PUSH, { name: "Push A", updated_at: AT }],
    ]);
  });

  it("won't archive or delete one on the week, naming the days", async () => {
    const onWeek = fakeWrites({ workoutHolds: async () => ({ ok: true, name: "Push", archived: false, weekdays: [1, 4], sessions: 2 }) });
    const error = "Push is on Monday and Thursday: take it off the week first.";
    expect(await setWorkoutArchived({ id: PUSH, archived: true }, deps(onWeek.writes))).toEqual({ ok: false, error });
    expect(await deleteWorkout({ id: PUSH }, deps(onWeek.writes))).toEqual({ ok: false, error });
    expect(onWeek.calls).toEqual([]);
  });

  it("archives one off the week, restores without checking, and won't delete one with sessions", async () => {
    const logged = fakeWrites({ workoutHolds: async () => ({ ok: true, name: "Push", archived: false, weekdays: [], sessions: 2 }) });
    await setWorkoutArchived({ id: PUSH, archived: true }, deps(logged.writes));
    await setWorkoutArchived({ id: PUSH, archived: false }, deps(logged.writes));
    expect(await deleteWorkout({ id: PUSH }, deps(logged.writes))).toEqual({ ok: false, error: "Push has workouts logged: archive it to keep them." });
    expect(logged.calls).toEqual([
      ["updateWorkout", PUSH, { archived_at: AT, updated_at: AT }],
      ["updateWorkout", PUSH, { archived_at: null, updated_at: AT }],
    ]);
    const free = fakeWrites();
    await deleteWorkout({ id: PUSH }, deps(free.writes));
    expect(free.calls).toEqual([["deleteWorkout", PUSH]]);
  });

  it("lists weekdays in words", () => {
    expect([weekdayList([1]), weekdayList([1, 4]), weekdayList([1, 3, 5])]).toEqual(["Monday", "Monday and Thursday", "Monday, Wednesday and Friday"]);
  });
});

describe("saveWorkoutExercise", () => {
  it("matches the exercise's name in any case, and adds it after the rest", async () => {
    const { calls, writes } = fakeWrites({ workoutExercises: async () => ({ ok: true, rows: [placed(WE2, OHP, 3)] }) });
    expect(await saveWorkoutExercise(ROW, deps(writes))).toEqual({ ok: true, id: "new" });
    expect(calls).toEqual([
      [
        "insertWorkoutExercise",
        { workout_id: PUSH, position: 2, exercise_id: BENCH, target_sets: 4, target_reps_low: 8, target_reps_high: 10, target_weight_kg: 60, rest_seconds: 120 },
      ],
    ]);
  });

  it("adds a new exercise when none has the name, then places it", async () => {
    const { calls, writes } = fakeWrites({}, { ok: true, id: "new" }, { insertExercise: { ok: true, id: "squat" } });
    await saveWorkoutExercise({ ...ROW, exerciseName: "Squat", repsHigh: null, targetWeightKg: null }, deps(writes));
    expect(calls).toEqual([
      ["insertExercise", { name: "Squat" }],
      [
        "insertWorkoutExercise",
        { workout_id: PUSH, position: 1, exercise_id: "squat", target_sets: 4, target_reps_low: 8, target_reps_high: null, target_weight_kg: null, rest_seconds: 120 },
      ],
    ]);
  });

  it("uses the exercise another request added in between", async () => {
    let reads = 0;
    const { calls, writes } = fakeWrites(
      { activeExercises: async () => ({ ok: true, rows: reads++ === 0 ? [] : [{ id: "squat", name: "Squat" }] }) },
      { ok: true, id: "new" },
      { insertExercise: { ok: false, error: "dup", constraint: "ft_exercises_name_active" } },
    );
    expect(await saveWorkoutExercise({ ...ROW, exerciseName: "squat" }, deps(writes))).toEqual({ ok: true, id: "new" });
    expect(calls.at(-1)?.[1]).toMatchObject({ exercise_id: "squat" });
  });

  it("edits one in place, keeping its position", async () => {
    const { calls, writes } = fakeWrites({ workoutExercises: async () => ({ ok: true, rows: [placed(WE1, BENCH, 1)] }) });
    await saveWorkoutExercise({ ...ROW, id: WE1, targetSets: 5 }, deps(writes));
    expect(calls).toEqual([
      [
        "updateWorkoutExercise",
        WE1,
        { exercise_id: BENCH, target_sets: 5, target_reps_low: 8, target_reps_high: 10, target_weight_kg: 60, rest_seconds: 120, updated_at: AT },
      ],
    ]);
  });

  it("refuses an exercise the workout has already, and a 21st", async () => {
    const twice = fakeWrites({ workoutExercises: async () => ({ ok: true, rows: [placed(WE1, BENCH, 1)] }) });
    expect(await saveWorkoutExercise(ROW, deps(twice.writes))).toEqual({ ok: false, error: "bench PRESS is in this workout already." });
    const full = fakeWrites({
      workoutExercises: async () => ({ ok: true, rows: Array.from({ length: 20 }, (_, index) => placed(`we${index}`, `ex${index}`, index + 1)) }),
    });
    expect(await saveWorkoutExercise(ROW, deps(full.writes))).toEqual({ ok: false, error: "A workout holds at most 20 exercises." });
    expect([...twice.calls, ...full.calls]).toEqual([]);
  });

  it.each([
    [{ targetSets: 0 }, "Sets are 1 to 10."],
    [{ repsLow: 12, repsHigh: 8 }, "A range ends above where it starts, like 8–12."],
    [{ targetWeightKg: 0 }, "A weight is above 0 and up to 1000 kg."],
    [{ restSeconds: 700 }, "Rest is 15 seconds to 10 minutes."],
    [{ exerciseName: "" }, "Give the exercise a name, like Bench press."],
  ])("refuses %j before writing", async (change, error) => {
    const { calls, writes } = fakeWrites();
    expect(await saveWorkoutExercise({ ...ROW, ...change }, deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });
});

describe("moving and removing a workout's exercise", () => {
  const rows = [placed(WE1, BENCH, 1), placed(WE2, OHP, 2), placed(WE3, "dips", 3)];
  const reads: Partial<Reads> = {
    workoutExercise: async (id) => ({ ok: true, row: rows.find((row) => row.id === id) ?? null }),
    workoutExercises: async () => ({ ok: true, rows }),
  };

  it("swaps it with its neighbour", async () => {
    const { calls, writes } = fakeWrites(reads);
    expect(await moveWorkoutExercise({ id: WE2, direction: "up" }, deps(writes))).toEqual({ ok: true, id: WE2 });
    expect(calls).toEqual([
      ["updateWorkoutExercise", WE2, { position: 1, updated_at: AT }],
      ["updateWorkoutExercise", WE1, { position: 2, updated_at: AT }],
    ]);
  });

  it("leaves the first where it is going up, and the last going down", async () => {
    const { calls, writes } = fakeWrites(reads);
    await moveWorkoutExercise({ id: WE1, direction: "up" }, deps(writes));
    await moveWorkoutExercise({ id: WE3, direction: "down" }, deps(writes));
    expect(calls).toEqual([]);
  });

  it("numbers tied positions afresh", async () => {
    const tied = [placed(WE1, BENCH, 1), placed(WE2, OHP, 1)];
    const { calls, writes } = fakeWrites({ workoutExercise: async () => ({ ok: true, row: tied[0] ?? null }), workoutExercises: async () => ({ ok: true, rows: tied }) });
    await moveWorkoutExercise({ id: WE1, direction: "down" }, deps(writes));
    expect(calls).toEqual([["updateWorkoutExercise", WE1, { position: 2, updated_at: AT }]]);
  });

  it("says when it's gone", async () => {
    const { calls, writes } = fakeWrites(reads);
    const gone = "77777777-7777-4777-8777-777777777777";
    const error = { ok: false, error: "It isn't there any more: reload the page." };
    expect(await moveWorkoutExercise({ id: gone, direction: "up" }, deps(writes))).toEqual(error);
    expect(await removeWorkoutExercise({ id: gone }, deps(writes))).toEqual(error);
    expect(calls).toEqual([]);
  });

  it("removes one and numbers the rest 1, 2, 3 … again, so positions never creep up", async () => {
    const left = [placed(WE1, BENCH, 1), placed(WE3, "dips", 3)];
    const { calls, writes } = fakeWrites({
      workoutExercise: async () => ({ ok: true, row: placed(WE2, OHP, 2) }),
      // Read after the delete: what's left.
      workoutExercises: async () => ({ ok: true, rows: left }),
    });
    expect(await removeWorkoutExercise({ id: WE2 }, deps(writes))).toEqual({ ok: true, id: WE2 });
    expect(calls).toEqual([
      ["deleteWorkoutExercise", WE2],
      ["updateWorkoutExercise", WE3, { position: 2, updated_at: AT }],
    ]);
  });

  it("places a new exercise no further than after the rest, whatever gaps came before", async () => {
    const gapped = [placed(WE1, BENCH, 40), placed(WE3, "dips", 49)];
    const { calls, writes } = fakeWrites({ workoutExercises: async () => ({ ok: true, rows: gapped }) });
    await saveWorkoutExercise({ ...ROW, exerciseName: "Overhead press" }, deps(writes));
    expect(calls.at(-1)?.[1]).toMatchObject({ position: 3 });
  });
});

describe("setSplitDay", () => {
  it("puts a workout on a day with a usual time, and makes a day a rest day", async () => {
    const { calls, writes } = fakeWrites();
    await setSplitDay({ weekday: 1, workoutId: PUSH, usualTime: "18:00" }, deps(writes));
    await setSplitDay({ weekday: 7, workoutId: null, usualTime: null }, deps(writes));
    expect(calls).toEqual([
      ["setSplitDay", { weekday: 1, workout_id: PUSH, usual_time: "18:00", updated_at: AT }],
      ["clearSplitDay", 7],
    ]);
  });

  it("refuses an archived or missing workout, a day 0 and a time like 24:00", async () => {
    const archived = fakeWrites({ workoutHolds: async () => ({ ok: true, name: "Old", archived: true, weekdays: [], sessions: 1 }) });
    expect(await setSplitDay({ weekday: 1, workoutId: PUSH, usualTime: null }, deps(archived.writes))).toEqual({ ok: false, error: "Old is archived: restore it first." });
    const gone = fakeWrites({ workoutHolds: async () => ({ ok: true, name: null, archived: false, weekdays: [], sessions: 0 }) });
    expect(await setSplitDay({ weekday: 1, workoutId: PUSH, usualTime: null }, deps(gone.writes))).toEqual({
      ok: false,
      error: "That workout isn't there any more: reload the page.",
    });
    expect(await setSplitDay({ weekday: 0, workoutId: null, usualTime: null }, deps(gone.writes))).toEqual({ ok: false, error: "Weekdays are Monday to Sunday." });
    expect(await setSplitDay({ weekday: 1, workoutId: PUSH, usualTime: "24:00" }, deps(gone.writes))).toEqual({ ok: false, error: "A time is hours and minutes, like 18:00." });
    expect([...archived.calls, ...gone.calls]).toEqual([]);
  });

  it("says when it couldn't check the workout", async () => {
    const { writes } = fakeWrites({ workoutHolds: async () => ({ ok: false, error: "HTTP 500" }) });
    expect(await setSplitDay({ weekday: 1, workoutId: PUSH, usualTime: null }, deps(writes))).toEqual({ ok: false, error: "Couldn't check the workout: HTTP 500" });
  });
});
