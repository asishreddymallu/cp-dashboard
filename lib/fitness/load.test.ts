import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadLiftSets, loadRecentSessions, loadSessions, loadSplit } from "./load";

const setRow = (fields: Record<string, unknown> = {}) => ({
  id: "set1",
  session_id: "s1",
  exercise_id: "bench",
  set_number: 1,
  reps: 10,
  weight_kg: 60,
  logged_at: "2027-01-04T12:35:00+00:00",
  ...fields,
});
const sessionRow = (fields: Record<string, unknown> = {}) => ({
  id: "s1",
  day: "2027-01-04",
  workout_id: "push",
  status: "open",
  finished_at: null,
  ft_sets: [setRow({ id: "set2", set_number: 2, weight_kg: "62.50" }), setRow()],
  ...fields,
});
const split = () =>
  supabaseWith(
    on("GET", "ft_exercises", () => jsonResponse([{ id: "bench", name: "Bench press", archived_at: null }])),
    on("GET", "ft_workouts", () => jsonResponse([{ id: "push", name: "Push", archived_at: "2027-01-02T10:00:00+00:00" }])),
    on("GET", "ft_workout_exercises", () =>
      jsonResponse([
        {
          id: "t1",
          workout_id: "push",
          exercise_id: "bench",
          position: 1,
          target_sets: 4,
          target_reps_low: 8,
          target_reps_high: 10,
          target_weight_kg: "60.00",
          rest_seconds: 120,
        },
      ]),
    ),
    on("GET", "ft_split_days", () => jsonResponse([{ weekday: 1, workout_id: "push", usual_time: "18:00:00" }, { weekday: 4, workout_id: "push", usual_time: null }])),
  );

describe("loadSplit", () => {
  it("reads the four tables into the split, numerics and times tidied", async () => {
    const { supabase } = split();
    expect(await loadSplit(supabase)).toEqual({
      ok: true,
      data: {
        exercises: [{ id: "bench", name: "Bench press", archivedAt: null }],
        workouts: [{ id: "push", name: "Push", archivedAt: Date.parse("2027-01-02T10:00:00Z") }],
        workoutExercises: [
          { id: "t1", workoutId: "push", exerciseId: "bench", position: 1, targetSets: 4, repsLow: 8, repsHigh: 10, targetWeightKg: 60, restSeconds: 120 },
        ],
        days: [
          { weekday: 1, workoutId: "push", usualTime: "18:00" },
          { weekday: 4, workoutId: "push", usualTime: null },
        ],
      },
    });
  });

  it("says what went wrong: a refusal, or rows in an odd shape", async () => {
    const { supabase } = supabaseWith(
      on("GET", "ft_exercises", refused("permission denied for table ft_exercises")),
      on("GET", "ft_workouts", () => jsonResponse([])),
      on("GET", "ft_workout_exercises", () => jsonResponse([])),
      on("GET", "ft_split_days", () => jsonResponse([])),
    );
    expect(await loadSplit(supabase)).toEqual({ ok: false, error: "permission denied for table ft_exercises" });
    const odd = supabaseWith(
      on("GET", "ft_exercises", () => jsonResponse([])),
      on("GET", "ft_workouts", () => jsonResponse([])),
      on("GET", "ft_workout_exercises", () => jsonResponse([{ id: "t1" }])),
      on("GET", "ft_split_days", () => jsonResponse([])),
    );
    expect(await loadSplit(odd.supabase)).toEqual({ ok: false, error: "Supabase returned workouts' exercises in an unexpected shape." });
  });
});

describe("loadSessions", () => {
  it("reads a span of days with each session's sets in order", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "ft_sessions", () => jsonResponse([sessionRow()])));
    const load = await loadSessions(supabase, "2026-12-29", "2027-01-04");
    expect(load.ok && load.data[0]?.sets.map((set) => [set.setNumber, set.weightKg])).toEqual([
      [1, 60],
      [2, 62.5],
    ]);
    expect(sent(fake, 0).params.getAll("day")).toEqual(["gte.2026-12-29", "lte.2027-01-04"]);
  });

  it("refuses a status it doesn't know", async () => {
    const { supabase } = supabaseWith(on("GET", "ft_sessions", () => jsonResponse([sessionRow({ status: "paused" })])));
    expect(await loadSessions(supabase, "2026-12-29", "2027-01-04")).toEqual({ ok: false, error: "Supabase returned workouts in an unexpected shape." });
  });

  it("reads the latest sessions, newest first", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "ft_sessions", () => jsonResponse([sessionRow({ status: "done", finished_at: "2027-01-04T13:30:00+00:00" })])));
    const load = await loadRecentSessions(supabase, 10);
    expect(load.ok && load.data[0]?.finishedAt).toBe(Date.parse("2027-01-04T13:30:00Z"));
    expect(sent(fake, 0).params.get("order")).toBe("day.desc,created_at.desc");
    expect(sent(fake, 0).params.get("limit")).toBe("10");
  });
});

describe("loadLiftSets", () => {
  it("reads the named lifts' sets with their day", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "ft_sets", () => jsonResponse([{ ...setRow(), ft_sessions: { day: "2027-01-04" } }])));
    expect(await loadLiftSets(supabase, ["bench"])).toEqual({
      ok: true,
      data: [{ id: "set1", sessionId: "s1", exerciseId: "bench", setNumber: 1, reps: 10, weightKg: 60, loggedAt: Date.parse("2027-01-04T12:35:00Z"), day: "2027-01-04" }],
    });
    expect(sent(fake, 0).params.get("exercise_id")).toBe("in.(bench)");
  });

  it("reads nothing for no lifts, and every set when none are named", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "ft_sets", () => jsonResponse([])));
    expect(await loadLiftSets(supabase, [])).toEqual({ ok: true, data: [] });
    expect(fake.calls).toHaveLength(0);
    await loadLiftSets(supabase);
    expect(sent(fake, 0).params.get("exercise_id")).toBeNull();
  });
});
