import { describe, expect, it } from "vitest";
import {
  formatChange,
  formatDuration,
  formatE1rm,
  formatKg,
  formatReps,
  formatRest,
  formatSet,
  formatSetShort,
  formatTarget,
  formatThousands,
} from "./format";
import type { WorkoutExercise } from "./model";

const target = (fields: Partial<WorkoutExercise>): WorkoutExercise => ({
  id: "we1",
  workoutId: "push",
  exerciseId: "bench",
  position: 1,
  targetSets: 4,
  repsLow: 8,
  repsHigh: 10,
  targetWeightKg: 60,
  restSeconds: 120,
  ...fields,
});

describe("fitness formats", () => {
  it("writes kg without trailing zeros, and estimates to the tenth", () => {
    expect([formatKg(60), formatKg(62.5), formatKg(62.25)]).toEqual(["60", "62.5", "62.25"]);
    expect([formatE1rm(93.3333), formatE1rm(80)]).toEqual(["93.3", "80.0"]);
  });

  it("groups thousands with commas, whatever the locale", () => {
    expect([formatThousands(8420), formatThousands(1234567.4), formatThousands(999)]).toEqual(["8,420", "1,234,567", "999"]);
  });

  it("writes a set long and short, bodyweight as reps", () => {
    expect(formatSet({ weightKg: 60, reps: 10 })).toBe("60 kg × 10");
    expect(formatSet({ weightKg: null, reps: 12 })).toBe("12 reps");
    expect(formatSet({ weightKg: null, reps: 1 })).toBe("1 rep");
    expect([formatSetShort({ weightKg: 62.5, reps: 8 }), formatSetShort({ weightKg: null, reps: 12 })]).toEqual(["62.5×8", "12"]);
  });

  it("writes reps, rest and a whole target", () => {
    expect([formatReps(8, null), formatReps(8, 12)]).toEqual(["8", "8–12"]);
    expect([formatRest(45), formatRest(120), formatRest(90)]).toEqual(["45 s", "2 min", "1 min 30 s"]);
    expect(formatTarget(target({}))).toBe("4 × 8–10 · 60 kg · rest 2 min");
    expect(formatTarget(target({ repsHigh: null, targetWeightKg: null, restSeconds: 90 }))).toBe("4 × 8 · rest 1 min 30 s");
  });

  it("signs a change with a true minus, and says when there's none", () => {
    expect([formatChange(2.5), formatChange(-2.5), formatChange(0.04)]).toEqual(["+2.5 kg", "−2.5 kg", "no change"]);
  });

  it("writes a duration to the minute, at least 1", () => {
    expect([formatDuration(52 * 60_000), formatDuration(65 * 60_000), formatDuration(10_000)]).toEqual(["52 min", "1 h 5 min", "1 min"]);
  });
});
