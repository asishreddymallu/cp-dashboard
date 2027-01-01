import { describe, expect, it } from "vitest";
import type { DatedSet, Exercise } from "./model";
import {
  beatsBest,
  bestEstimate,
  bestSet,
  changeOver,
  estimatedOneRepMax,
  liftSeries,
  liftSummaries,
  newBestIds,
  volumeKg,
} from "./progress";

let next = 0;
/** A logged set of bench press: `kg` null for bodyweight. */
function set(day: string, setNumber: number, kg: number | null, reps: number, exerciseId = "bench"): DatedSet {
  next += 1;
  return { id: `s${next}`, sessionId: `w-${day}`, exerciseId, setNumber, reps, weightKg: kg, loggedAt: next, day };
}

describe("estimatedOneRepMax (Epley)", () => {
  it("is w × (1 + r/30): 80 kg × 5 is 93.3 kg", () => {
    expect(estimatedOneRepMax(80, 5)).toBeCloseTo(93.333, 3);
  });

  it("gives a single as its own 1RM", () => {
    expect(estimatedOneRepMax(100, 1)).toBe(100);
  });

  it("agrees with Brzycki at 10 reps (× 4/3)", () => {
    expect(estimatedOneRepMax(60, 10)).toBeCloseTo(80, 10);
  });

  it("has none past 12 reps, for bodyweight sets, or for 0 reps", () => {
    expect(estimatedOneRepMax(60, 12)).toBeCloseTo(84, 10);
    expect(estimatedOneRepMax(60, 13)).toBeNull();
    expect(estimatedOneRepMax(null, 8)).toBeNull();
    expect(estimatedOneRepMax(60, 0)).toBeNull();
  });

  it("comes out exactly equal for equal estimates, so ties are real ties", () => {
    expect(estimatedOneRepMax(80, 5)).toBe(estimatedOneRepMax(70, 10));
  });
});

describe("volumeKg", () => {
  it("adds reps × kg, leaving bodyweight sets out", () => {
    expect(volumeKg([set("2027-01-04", 1, 60, 10), set("2027-01-04", 2, 62.5, 8), set("2027-01-04", 3, null, 12)])).toBe(1100);
  });
});

describe("bestSet", () => {
  it("takes the highest estimate", () => {
    const heavy = set("2027-01-04", 1, 100, 2);
    expect(bestSet([set("2027-01-04", 2, 80, 8), heavy, set("2027-01-05", 1, 90, 3)])).toBe(heavy);
  });

  it("breaks an equal estimate by the heavier weight, then the earlier set", () => {
    const heavier = set("2027-01-05", 1, 80, 5);
    expect(bestSet([set("2027-01-04", 1, 70, 10), heavier])).toBe(heavier);
    const earlier = set("2027-01-04", 1, 80, 5);
    expect(bestSet([set("2027-01-06", 1, 80, 5), earlier])).toBe(earlier);
  });

  it("ranks an estimate above a heavy set past 12 reps, and weight above bodyweight", () => {
    const estimated = set("2027-01-04", 1, 40, 8);
    expect(bestSet([set("2027-01-04", 2, 50, 15), estimated])).toBe(estimated);
    const weighted = set("2027-01-04", 1, 10, 15);
    expect(bestSet([set("2027-01-04", 2, null, 30), weighted])).toBe(weighted);
  });

  it("ranks bodyweight sets by reps, and has none for no sets", () => {
    const most = set("2027-01-05", 1, null, 12);
    expect(bestSet([set("2027-01-04", 1, null, 10), most])).toBe(most);
    expect(bestSet([])).toBeNull();
  });
});

describe("new bests", () => {
  it("flags a set whose estimate beats every earlier one, not the very first set", () => {
    const first = set("2027-01-04", 1, 60, 10);
    const same = set("2027-01-04", 2, 60, 10);
    const better = set("2027-01-06", 1, 62.5, 10);
    const worse = set("2027-01-08", 1, 60, 8);
    expect([...newBestIds([worse, better, same, first])]).toEqual([better.id]);
  });

  it("says whether a set about to be logged would be one", () => {
    const earlier = [set("2027-01-04", 1, 60, 10)];
    expect(beatsBest({ weightKg: 62.5, reps: 10 }, earlier)).toBe(true);
    expect(beatsBest({ weightKg: 60, reps: 10 }, earlier)).toBe(false);
    expect(beatsBest({ weightKg: 62.5, reps: 10 }, [])).toBe(false);
    expect(beatsBest({ weightKg: null, reps: 20 }, earlier)).toBe(false);
  });

  it("finds the best estimate, or none", () => {
    expect(bestEstimate([set("2027-01-04", 1, 60, 10), set("2027-01-04", 2, null, 8)])).toBeCloseTo(80, 10);
    expect(bestEstimate([set("2027-01-04", 1, null, 8)])).toBeNull();
  });
});

describe("liftSeries and changeOver", () => {
  const sets = [
    set("2027-01-04", 1, 60, 10),
    set("2027-01-04", 2, 60, 8),
    set("2026-12-01", 1, 55, 10),
    set("2026-12-07", 1, 57.5, 10),
    set("2027-01-06", 1, null, 12),
  ];

  it("gives one point per day, oldest first, with the day's best, volume, sets and reps", () => {
    const series = liftSeries(sets);
    expect(series.map((point) => point.day)).toEqual(["2026-12-01", "2026-12-07", "2027-01-04", "2027-01-06"]);
    expect(series[2]).toMatchObject({ bestE1rm: 80, volumeKg: 1080, sets: 2, reps: 18 });
    expect(series[3]).toMatchObject({ bestE1rm: null, volumeKg: 0, sets: 1 });
  });

  it("compares the latest estimate with the last day 28 or more days before it", () => {
    const series = liftSeries(sets.slice(0, 4));
    // 4 Jan (80) against 7 Dec (76.7), the last day on or before 7 Dec.
    expect(changeOver(series)).toBeCloseTo(80 - 57.5 * (40 / 30), 10);
  });

  it("has no change when no day is old enough, or the latest day has no estimate", () => {
    expect(changeOver(liftSeries(sets.slice(0, 2)))).toBeNull();
    expect(changeOver(liftSeries(sets))).toBeNull();
    expect(changeOver([])).toBeNull();
  });
});

describe("liftSummaries", () => {
  const exercises: Exercise[] = [
    { id: "bench", name: "Bench press", archivedAt: null },
    { id: "row", name: "Barbell row", archivedAt: 1 },
    { id: "curl", name: "Curl", archivedAt: null },
  ];

  it("lists each lift with sets, the latest done first, archived ones included", () => {
    const summaries = liftSummaries(
      [set("2027-01-04", 1, 60, 10), set("2027-01-06", 1, 50, 8, "row"), set("2027-01-05", 1, 62.5, 8)],
      exercises,
    );
    expect(summaries.map((lift) => [lift.exercise.name, lift.lastDay, lift.days])).toEqual([
      ["Barbell row", "2027-01-06", 1],
      ["Bench press", "2027-01-05", 2],
    ]);
    expect(summaries[1]?.bestE1rm).toBeCloseTo(80, 10);
  });

  it("orders lifts done on the same day by name", () => {
    const summaries = liftSummaries([set("2027-01-04", 1, 60, 10), set("2027-01-04", 1, 50, 8, "row")], exercises);
    expect(summaries.map((lift) => lift.exercise.name)).toEqual(["Barbell row", "Bench press"]);
  });
});
