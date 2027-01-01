import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { createSupabaseLogWrites } from "./log-store";
import { createSupabaseSplitWrites } from "./split-store";

/** A count reply, as PostgREST sends it for head requests. */
const counted = (count: number) => () => new Response(null, { status: 200, headers: { "content-range": `*/${count}` } });

describe("the split's writes", () => {
  it("adds an exercise and names a clash's constraint", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "ft_exercises", () => jsonResponse({ id: "e1" }, 201)));
    expect(await createSupabaseSplitWrites(supabase).insertExercise({ name: "Squat" })).toEqual({ ok: true, id: "e1" });
    expect(sent(fake, 0).body).toEqual({ name: "Squat" });
    const clash = supabaseWith(on("POST", "ft_workouts", refused('duplicate key value violates unique constraint "ft_workouts_name_active"', 409, "23505")));
    expect(await createSupabaseSplitWrites(clash.supabase).insertWorkout({ name: "Push" })).toMatchObject({ ok: false, constraint: "ft_workouts_name_active" });
  });

  it("counts what holds an exercise", async () => {
    const { supabase } = supabaseWith(
      on("GET", "ft_exercises", () => jsonResponse({ name: "Bench press" })),
      on("HEAD", "ft_sets", counted(3)),
      on("HEAD", "ft_workout_exercises", counted(1)),
    );
    expect(await createSupabaseSplitWrites(supabase).exerciseHolds("e1")).toEqual({ ok: true, name: "Bench press", sets: 3, workouts: 1 });
  });

  it("reads a workout's days and sessions", async () => {
    const { supabase } = supabaseWith(
      on("GET", "ft_workouts", () => jsonResponse({ name: "Push", archived_at: null })),
      on("GET", "ft_split_days", () => jsonResponse([{ weekday: 1 }, { weekday: 4 }])),
      on("HEAD", "ft_sessions", counted(2)),
    );
    expect(await createSupabaseSplitWrites(supabase).workoutHolds("w1")).toEqual({ ok: true, name: "Push", archived: false, weekdays: [1, 4], sessions: 2 });
  });

  it("puts a workout on a day by weekday, and clears a day that may have had none", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "ft_split_days", () => jsonResponse({ weekday: 1 }, 201)),
      on("DELETE", "ft_split_days", noContent),
    );
    const writes = createSupabaseSplitWrites(supabase);
    expect(await writes.setSplitDay({ weekday: 1, workout_id: "w1", usual_time: "18:00", updated_at: "now" })).toEqual({ ok: true, id: "1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("weekday");
    expect(await writes.clearSplitDay(7)).toEqual({ ok: true, id: "7" });
  });

  it("says so for every write and read when the server has no secret key", async () => {
    const writes = createSupabaseSplitWrites(null);
    expect(await writes.insertExercise({ name: "Squat" })).toEqual({ ok: false, error: NO_SECRET_KEY, constraint: null });
    expect(await writes.workoutHolds("w1")).toEqual({ ok: false, error: NO_SECRET_KEY });
  });

  it("passes a read's refusal on", async () => {
    const { supabase } = supabaseWith(on("GET", "ft_exercises", refused("permission denied")));
    expect(await createSupabaseSplitWrites(supabase).activeExercises()).toEqual({ ok: false, error: "permission denied" });
  });
});

describe("the log's writes", () => {
  it("finds a day's session with its set count", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "ft_sessions", () => jsonResponse({ id: "s1", day: "2027-01-04", status: "open" })),
      on("HEAD", "ft_sets", counted(2)),
    );
    expect(await createSupabaseLogWrites(supabase).sessionOn("2027-01-04", "w1")).toEqual({
      ok: true,
      session: { id: "s1", day: "2027-01-04", status: "open", sets: 2 },
    });
    expect(sent(fake, 0).params.get("day")).toBe("eq.2027-01-04");
  });

  it("finds none, and a set's day", async () => {
    const { supabase } = supabaseWith(
      on("GET", "ft_sessions", () => jsonResponse(null)),
      on("GET", "ft_sets", () => jsonResponse({ id: "set1", ft_sessions: { day: "2027-01-03" } })),
    );
    const writes = createSupabaseLogWrites(supabase);
    expect(await writes.sessionById("s9")).toEqual({ ok: true, session: null });
    expect(await writes.setDay("set1")).toEqual({ ok: true, day: "2027-01-03" });
  });

  it("upserts a set on its session, exercise and number", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "ft_sets", () => jsonResponse({ id: "set1" }, 201)));
    const row = { session_id: "s1", exercise_id: "e1", set_number: 1, reps: 10, weight_kg: 60, updated_at: "now" };
    expect(await createSupabaseLogWrites(supabase).upsertSet(row)).toEqual({ ok: true, id: "set1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("session_id,exercise_id,set_number");
    expect(sent(fake, 0).prefer).toContain("resolution=merge-duplicates");
  });

  it("says so when the server has no secret key", async () => {
    const writes = createSupabaseLogWrites(null);
    expect(await writes.upsertSet({ session_id: "s", exercise_id: "e", set_number: 1, reps: 1, weight_kg: null, updated_at: "now" })).toEqual({
      ok: false,
      error: NO_SECRET_KEY,
      constraint: null,
    });
    expect(await writes.sessionOn("2027-01-04", "w1")).toEqual({ ok: false, error: NO_SECRET_KEY });
  });
});
