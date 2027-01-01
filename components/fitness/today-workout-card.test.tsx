import { describe, expect, test } from "vitest";
import type { LoggedSet, Session, Split } from "@/lib/fitness/model";
import { dayView } from "@/lib/fitness/today";
import { renderHtml, spokenTextOf, textOf } from "@/test/render";
import { TodayWorkoutCard } from "./today-workout-card";

const MONDAY = "2027-01-04";
const SPLIT: Split = {
  exercises: [
    { id: "bench", name: "Bench press", archivedAt: null },
    { id: "ohp", name: "Overhead press", archivedAt: null },
  ],
  workouts: [
    { id: "push", name: "Push", archivedAt: null },
    { id: "pull", name: "Pull", archivedAt: null },
  ],
  workoutExercises: [
    { id: "t1", workoutId: "push", exerciseId: "bench", position: 1, targetSets: 2, repsLow: 8, repsHigh: 10, targetWeightKg: 60, restSeconds: 120 },
    { id: "t2", workoutId: "push", exerciseId: "ohp", position: 2, targetSets: 3, repsLow: 8, repsHigh: null, targetWeightKg: null, restSeconds: 90 },
  ],
  days: [{ weekday: 1, workoutId: "push", usualTime: null }, { weekday: 3, workoutId: "pull", usualTime: null }],
};
const set = (id: string, exerciseId: string, setNumber: number): LoggedSet => ({
  id,
  sessionId: "s1",
  exerciseId,
  setNumber,
  reps: 10,
  weightKg: 60,
  loggedAt: Date.parse("2027-01-04T12:30:00Z") + setNumber * 60_000,
});
const session = (fields: Partial<Session>): Session => ({ id: "s1", day: MONDAY, workoutId: "push", status: "open", finishedAt: null, sets: [], ...fields });
const card = (day: string, sessions: Session[] = [], split: Split = SPLIT) => renderHtml(<TodayWorkoutCard day={day} view={dayView(day, split, sessions)} />);

describe("TodayWorkoutCard", () => {
  test("points to the split when there's none", () => {
    expect(textOf(card(MONDAY, [], { exercises: [], workouts: [], workoutExercises: [], days: [] }))).toContain("No split yet. Set up your week.");
  });

  test("names a rest day and the next workout", () => {
    expect(textOf(card("2027-01-05"))).toContain("Tue · Rest dayRest day. Next: Pull on Wednesday.");
  });

  test("lists the day's exercises with their sets so far, and offers Start", () => {
    const html = card(MONDAY);
    const text = textOf(html);
    expect(text).toContain("Mon · Push");
    expect(text).toContain("Bench press2 × 8–10 · 60 kg · rest 2 min");
    expect(spokenTextOf(html)).toContain("Sets logged: 0/2");
    expect(text).toContain("Start workout");
    expect(html).toContain('href="/fitness"');
  });

  test("marks an exercise whose sets are all in, and offers Continue", () => {
    const html = card(MONDAY, [session({ sets: [set("a", "bench", 1), set("b", "bench", 2)] })]);
    expect(html).toContain("text-ok");
    expect(textOf(html)).toContain("Continue");
  });

  test("says how a finished workout went, and when one was skipped", () => {
    const sets = [set("a", "bench", 1), set("b", "bench", 2)];
    const done = textOf(card(MONDAY, [session({ status: "done", finishedAt: Date.parse("2027-01-04T13:20:00Z"), sets })]));
    expect(done).toContain("Done · 49 min · 2 sets · 1,200 kg");
    expect(done).toContain("See workout");
    expect(textOf(card(MONDAY, [session({ status: "skipped" })]))).toContain("Skipped today.");
  });

  test("counts another workout done the same day", () => {
    expect(textOf(card(MONDAY, [session({ id: "s2", workoutId: "pull" })]))).toContain("1 more workout today");
  });
});
