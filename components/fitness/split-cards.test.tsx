import { describe, expect, test, vi } from "vitest";
import type { Split } from "@/lib/fitness/model";
import { renderHtml, textOf } from "@/test/render";
import { ExercisesCard } from "./exercises-card";
import { WeekCard } from "./week-card";
import { WorkoutsCard, type WorkoutsCardActions } from "./workouts-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const, id: "x" });
const WORKOUT_ACTIONS: WorkoutsCardActions = {
  saveWorkout: reply,
  setWorkoutArchived: reply,
  deleteWorkout: reply,
  saveWorkoutExercise: reply,
  moveWorkoutExercise: reply,
  removeWorkoutExercise: reply,
};
const SPLIT: Split = {
  exercises: [
    { id: "bench", name: "Bench press", archivedAt: null },
    { id: "ohp", name: "Overhead press", archivedAt: null },
    { id: "dips", name: "Dips", archivedAt: 5 },
  ],
  workouts: [
    { id: "push", name: "Push", archivedAt: null },
    { id: "old", name: "Old push", archivedAt: 5 },
  ],
  workoutExercises: [
    { id: "t2", workoutId: "push", exerciseId: "ohp", position: 2, targetSets: 3, repsLow: 8, repsHigh: null, targetWeightKg: null, restSeconds: 90 },
    { id: "t1", workoutId: "push", exerciseId: "bench", position: 1, targetSets: 4, repsLow: 8, repsHigh: 10, targetWeightKg: 60, restSeconds: 120 },
  ],
  days: [
    { weekday: 1, workoutId: "push", usualTime: "18:00" },
    { weekday: 4, workoutId: "push", usualTime: null },
  ],
};

describe("WeekCard", () => {
  test("lists Monday to Sunday with each day's workout, Rest, and usual time", () => {
    const html = renderHtml(<WeekCard days={SPLIT.days} workouts={[SPLIT.workouts[0]!]} setSplitDay={reply} />);
    const text = textOf(html);
    for (const day of ["Monday", "Tuesday", "Sunday"]) expect(text).toContain(day);
    expect(html.match(/<option value="push" selected="">Push<\/option>/g)).toHaveLength(2);
    expect(html.match(/<option value="" selected="">Rest<\/option>/g)).toHaveLength(5);
    expect(html).toContain('value="18:00"');
    // A rest day has no time to set.
    expect(html.match(/type="time"[^>]*disabled=""/g)).toHaveLength(5);
  });
});

describe("WorkoutsCard", () => {
  test("with no workouts, asks for the first one with the page's accent button", () => {
    const html = renderHtml(<WorkoutsCard split={{ exercises: [], workouts: [], workoutExercises: [], days: [] }} actions={WORKOUT_ACTIONS} />);
    expect(textOf(html)).toContain("No workouts yet. Name your first, like Push, then give it exercises.");
    expect(html).toContain("bg-accent");
  });

  test("shows each workout's days and its exercises in order, with moves only where they go", () => {
    const html = renderHtml(<WorkoutsCard split={SPLIT} actions={WORKOUT_ACTIONS} />);
    const text = textOf(html);
    expect(text).toContain("On Monday and Thursday");
    expect(text.indexOf("Bench press")).toBeLessThan(text.indexOf("Overhead press"));
    expect(text).toContain("4 × 8–10 · 60 kg · rest 2 min");
    expect(html).not.toContain('aria-label="Move Bench press up"');
    expect(html).toContain('aria-label="Move Bench press down"');
    expect(html).not.toContain('aria-label="Move Overhead press down"');
    expect(text).toContain("Archived (1)");
    expect(html).toContain('<option value="Bench press">');
    expect(html).not.toContain('<option value="Dips">');
  });
});

describe("ExercisesCard", () => {
  test("lists the active exercises with Rename, Archive and Delete, and the archived apart", () => {
    const text = textOf(renderHtml(<ExercisesCard exercises={SPLIT.exercises} actions={{ saveExercise: reply, setExerciseArchived: reply, deleteExercise: reply }} />));
    expect(text).toContain("Bench pressRenameArchiveDelete");
    expect(text).toContain("Archived (1)");
    expect(text).toContain("DipsRestore");
  });

  test("shows nothing before there are exercises", () => {
    expect(renderHtml(<ExercisesCard exercises={[]} actions={{ saveExercise: reply, setExerciseArchived: reply, deleteExercise: reply }} />)).toBe("");
  });
});
