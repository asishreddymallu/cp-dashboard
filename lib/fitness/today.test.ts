import { describe, expect, it } from "vitest";
import type { DatedSet, LoggedSet, Session, Split, WorkoutExercise } from "./model";
import {
  bestBefore,
  chosenDay,
  dayView,
  exercisesFor,
  inLogWindow,
  lastTime,
  logWindow,
  nextPlanned,
  nextSet,
  prefill,
  summarize,
} from "./today";

const target = (id: string, workoutId: string, exerciseId: string, position: number, fields: Partial<WorkoutExercise> = {}): WorkoutExercise => ({
  id,
  workoutId,
  exerciseId,
  position,
  targetSets: 3,
  repsLow: 8,
  repsHigh: null,
  targetWeightKg: null,
  restSeconds: 90,
  ...fields,
});

/** Push on Monday at 18:00 and Thursday, Legs on Wednesday; Pull exists but isn't on the week. */
const SPLIT: Split = {
  exercises: [
    { id: "bench", name: "Bench press", archivedAt: null },
    { id: "ohp", name: "Overhead press", archivedAt: null },
    { id: "squat", name: "Squat", archivedAt: null },
    { id: "dips", name: "Dips", archivedAt: 5 },
  ],
  workouts: [
    { id: "push", name: "Push", archivedAt: null },
    { id: "legs", name: "Legs", archivedAt: null },
    { id: "pull", name: "Pull", archivedAt: null },
    { id: "old", name: "Old", archivedAt: 5 },
  ],
  workoutExercises: [
    target("t2", "push", "ohp", 2),
    target("t1", "push", "bench", 1, { targetSets: 2, targetWeightKg: 60 }),
    target("t3", "legs", "squat", 1),
  ],
  days: [
    { weekday: 1, workoutId: "push", usualTime: "18:00" },
    { weekday: 4, workoutId: "push", usualTime: null },
    { weekday: 3, workoutId: "legs", usualTime: null },
  ],
};

let next = 0;
function logged(exerciseId: string, setNumber: number, kg: number | null, reps: number, sessionId = "s1"): LoggedSet {
  next += 1;
  return { id: `set${next}`, sessionId, exerciseId, setNumber, reps, weightKg: kg, loggedAt: Date.parse("2027-01-04T12:30:00Z") + next * 60_000 };
}
const dated = (day: string, set: LoggedSet): DatedSet => ({ ...set, day });
const session = (day: string, workoutId: string, fields: Partial<Session> = {}): Session => ({
  id: `${workoutId}-${day}`,
  day,
  workoutId,
  status: "open",
  finishedAt: null,
  sets: [],
  ...fields,
});

describe("the 7-day window", () => {
  it("is today and the 6 days before, today first", () => {
    expect(logWindow("2027-01-04")).toEqual(["2027-01-04", "2027-01-03", "2027-01-02", "2027-01-01", "2026-12-31", "2026-12-30", "2026-12-29"]);
    expect(inLogWindow("2026-12-29", "2027-01-04")).toBe(true);
    expect(inLogWindow("2026-12-28", "2027-01-04")).toBe(false);
    expect(inLogWindow("2027-01-05", "2027-01-04")).toBe(false);
  });

  it("takes a ?day= in the window, and today for anything else", () => {
    expect(chosenDay("2027-01-01", "2027-01-04")).toBe("2027-01-01");
    for (const value of [undefined, "2026-12-01", "2027-01-05", "yesterday"]) expect(chosenDay(value, "2027-01-04")).toBe("2027-01-04");
  });
});

describe("dayView", () => {
  it("shows Monday's planned workout with its exercises in order and usual time", () => {
    const view = dayView("2027-01-04", SPLIT, []);
    expect(view.kind).toBe("workouts");
    if (view.kind !== "workouts") return;
    expect(view.cards).toHaveLength(1);
    expect(view.cards[0]).toMatchObject({ planned: true, usualTime: "18:00", session: null });
    expect(view.cards[0]?.exercises.map((exercise) => exercise.name)).toEqual(["Bench press", "Overhead press"]);
    expect(view.others.map((workout) => workout.name)).toEqual(["Legs", "Pull"]);
  });

  it("puts the planned workout first, then any other logged that day", () => {
    const view = dayView("2027-01-04", SPLIT, [session("2027-01-04", "pull"), session("2027-01-04", "push"), session("2027-01-05", "legs")]);
    if (view.kind !== "workouts") throw new Error(view.kind);
    expect(view.cards.map((each) => [each.workout.name, each.planned, each.session?.id])).toEqual([
      ["Push", true, "push-2027-01-04"],
      ["Pull", false, "pull-2027-01-04"],
    ]);
    expect(view.others.map((workout) => workout.name)).toEqual(["Legs"]);
  });

  it("shows a workout done on a rest day, and an archived one that was logged", () => {
    const view = dayView("2027-01-10", SPLIT, [session("2027-01-10", "old")]);
    if (view.kind !== "workouts") throw new Error(view.kind);
    expect(view.cards.map((each) => [each.workout.name, each.planned])).toEqual([["Old", false]]);
  });

  it("calls a day with nothing planned a rest day, and names the next workout", () => {
    expect(dayView("2027-01-05", SPLIT, [])).toMatchObject({ kind: "rest", next: { day: "2027-01-06", workout: { name: "Legs" } } });
    // Sunday wraps to Monday.
    expect(dayView("2027-01-10", SPLIT, [])).toMatchObject({ kind: "rest", next: { day: "2027-01-11", workout: { name: "Push" } } });
  });

  it("is the empty state with no active workouts, and a rest day with nothing on the week", () => {
    expect(dayView("2027-01-04", { exercises: [], workouts: [], workoutExercises: [], days: [] }, [])).toEqual({ kind: "no-workouts" });
    expect(dayView("2027-01-04", { ...SPLIT, days: [] }, [])).toMatchObject({ kind: "rest", next: null });
    expect(nextPlanned("2027-01-04", { ...SPLIT, days: [] })).toBeNull();
  });
});

describe("exercisesFor", () => {
  it("keeps an exercise with sets that the workout no longer has, after the rest", () => {
    const sets = [logged("dips", 1, null, 12), logged("bench", 2, 60, 8), logged("bench", 1, 60, 10)];
    const exercises = exercisesFor("push", SPLIT, session("2027-01-04", "push", { sets }));
    expect(exercises.map((exercise) => [exercise.name, exercise.target?.id ?? null, exercise.sets.map((set) => set.setNumber)])).toEqual([
      ["Bench press", "t1", [1, 2]],
      ["Overhead press", "t2", []],
      ["Dips", null, [1]],
    ]);
  });
});

describe("last time, prefill and bests", () => {
  const history = [
    dated("2026-12-31", logged("bench", 1, 57.5, 10, "a")),
    dated("2026-12-31", logged("bench", 2, 57.5, 9, "a")),
    dated("2026-12-28", logged("bench", 1, 55, 10, "b")),
    dated("2027-01-04", logged("bench", 1, 60, 10, "c")),
  ];

  it("finds the exercise's last day before this one, in set order", () => {
    expect(lastTime("bench", "2027-01-04", history)).toMatchObject({ day: "2026-12-31", sets: [{ setNumber: 1 }, { setNumber: 2 }] });
    expect(lastTime("bench", "2026-12-28", history)).toBeNull();
    expect(lastTime("ohp", "2027-01-04", history)).toBeNull();
  });

  it("fills a set from last time's same set, or its last, else from the target", () => {
    const last = lastTime("bench", "2027-01-04", history);
    const bench = SPLIT.workoutExercises.find((each) => each.id === "t1") ?? null;
    expect(prefill(1, bench, last)).toEqual({ reps: "9", kg: "57.5" });
    expect(prefill(3, bench, last)).toEqual({ reps: "9", kg: "57.5" });
    expect(prefill(0, bench, null)).toEqual({ reps: "8", kg: "60" });
    expect(prefill(0, null, null)).toEqual({ reps: "", kg: "" });
  });

  it("knows what a new set must beat: earlier days and this session's sets", () => {
    expect(bestBefore("bench", "2027-01-04", history, [])).toBeCloseTo(57.5 * (40 / 30), 10);
    expect(bestBefore("bench", "2027-01-04", history, [logged("bench", 1, 70, 5)])).toBeCloseTo(70 * (35 / 30), 10);
    expect(bestBefore("ohp", "2027-01-04", history, [])).toBeNull();
  });
});

describe("nextSet", () => {
  it("is the first exercise short of its target in an open card", () => {
    const view = dayView("2027-01-04", SPLIT, [session("2027-01-04", "push", { sets: [logged("bench", 1, 60, 10), logged("bench", 2, 60, 9)] })]);
    if (view.kind !== "workouts") throw new Error(view.kind);
    expect(nextSet(view.cards)).toEqual({ workoutId: "push", exerciseId: "ohp" });
  });

  it("skips finished and skipped workouts", () => {
    const view = dayView("2027-01-04", SPLIT, [session("2027-01-04", "push", { status: "done", finishedAt: 1 })]);
    if (view.kind !== "workouts") throw new Error(view.kind);
    expect(nextSet(view.cards)).toBeNull();
  });
});

describe("summarize", () => {
  it("counts sets and volume, times a workout logged on its day, and lists each lift's new best", () => {
    const sets = [logged("bench", 1, 60, 10), logged("bench", 2, 62.5, 10), logged("ohp", 1, 40, 8)];
    const done = session("2027-01-04", "push", { status: "done", finishedAt: (sets[0]?.loggedAt ?? 0) + 52 * 60_000, sets });
    const history = [dated("2026-12-31", logged("bench", 1, 60, 8, "a")), ...sets.map((set) => dated("2027-01-04", set))];
    const summary = summarize(done, exercisesFor("push", SPLIT, done), history);
    expect(summary).toMatchObject({ sets: 3, volumeKg: 1545, durationMs: 52 * 60_000 });
    expect(summary.newBests.map((set) => set.weightKg)).toEqual([62.5]);
  });

  it("has no duration for a workout filled in on a later day", () => {
    const sets = [logged("bench", 1, 60, 10)];
    const backfilled = session("2027-01-02", "push", { status: "done", finishedAt: (sets[0]?.loggedAt ?? 0) + 60_000, sets });
    expect(summarize(backfilled, exercisesFor("push", SPLIT, backfilled), []).durationMs).toBeNull();
  });
});
