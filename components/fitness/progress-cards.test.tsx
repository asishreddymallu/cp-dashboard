import { describe, expect, test } from "vitest";
import type { DatedSet, Exercise, Session } from "@/lib/fitness/model";
import { liftSeries, liftSummaries } from "@/lib/fitness/progress";
import { renderHtml, textOf } from "@/test/render";
import { EmptyProgress, LiftDetail, LiftsCard, RecentWorkouts } from "./progress-cards";

const BENCH: Exercise = { id: "bench", name: "Bench press", archivedAt: null };
let next = 0;
const set = (day: string, setNumber: number, kg: number | null, reps: number, exerciseId = "bench"): DatedSet => {
  next += 1;
  return { id: `s${next}`, sessionId: day, exerciseId, setNumber, reps, weightKg: kg, loggedAt: next, day };
};
const SETS = [set("2026-12-01", 1, 55, 10), set("2027-01-04", 1, 60, 10), set("2027-01-04", 2, 60, 8)];

describe("the Progress cards", () => {
  test("say what Progress will show before anything is logged", () => {
    expect(textOf(renderHtml(<EmptyProgress />))).toContain("Nothing logged yet.");
  });

  test("list each lift with its best set, estimate, last day and change in words", () => {
    const html = renderHtml(<LiftsCard lifts={liftSummaries(SETS, [BENCH])} chosen="bench" />);
    const text = textOf(html);
    expect(text).toContain("Best 60 kg × 10 · estimated 1RM 80.0 kg · last Mon 4 Jan");
    expect(text).toContain("+6.7 kg in 4 weeks");
    expect(html).toContain('href="/fitness/progress?lift=bench"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain("text-ok");
  });

  test("open one lift: its best, the formula, and every session newest first", () => {
    const lift = liftSummaries(SETS, [BENCH])[0]!;
    const text = textOf(renderHtml(<LiftDetail lift={lift} points={liftSeries(SETS)} sets={SETS} />));
    expect(text).toContain("Best 60 kg × 10 on Mon 4 Jan, an estimated 1RM of 80.0 kg.");
    expect(text).toContain("weight × (1 + reps / 30)");
    expect(text.indexOf("Mon 4 Jan60×10 · 60×8")).toBeLessThan(text.indexOf("Tue 1 Dec55×10"));
    expect(text).toContain("1RM 80.0 kg · 1,080 kg");
  });

  test("list the recent workouts with how each went", () => {
    const sessions: Session[] = [
      { id: "a", day: "2027-01-04", workoutId: "push", status: "done", finishedAt: 1, sets: SETS.slice(1) },
      { id: "b", day: "2027-01-03", workoutId: "pull", status: "skipped", finishedAt: null, sets: [] },
    ];
    const text = textOf(renderHtml(<RecentWorkouts sessions={sessions} workouts={[{ id: "push", name: "Push", archivedAt: null }]} />));
    expect(text).toContain("Mon 4 JanPushDone · 2 sets · 1,080 kg");
    expect(text).toContain("Sun 3 JanWorkoutSkipped");
  });
});
