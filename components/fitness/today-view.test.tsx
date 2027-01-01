import { describe, expect, test, vi } from "vitest";
import type { DatedSet, LoggedSet, Session, Split } from "@/lib/fitness/model";
import { dayView } from "@/lib/fitness/today";
import { renderHtml, textOf, visibleTextOf } from "@/test/render";
import { dayName, DayPicker } from "./day-picker";
import { chosenWorkout } from "./other-workout";
import { TodayView, type FitnessTodayActions } from "./today-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/fitness" }));

const reply = async () => ({ ok: true as const, id: "x" });
const ACTIONS: FitnessTodayActions = {
  logSet: reply,
  deleteSet: reply,
  startWorkout: reply,
  session: { finish: reply, reopen: reply, skip: reply, discard: reply },
};
const TODAY = "2027-01-04";
const NOW = Date.parse("2027-01-04T13:00:00Z");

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
    { id: "t1", workoutId: "push", exerciseId: "bench", position: 1, targetSets: 3, repsLow: 8, repsHigh: 10, targetWeightKg: 60, restSeconds: 120 },
    { id: "t2", workoutId: "push", exerciseId: "ohp", position: 2, targetSets: 2, repsLow: 8, repsHigh: null, targetWeightKg: null, restSeconds: 90 },
  ],
  days: [{ weekday: 1, workoutId: "push", usualTime: "18:00" }],
};

const set = (id: string, exerciseId: string, setNumber: number, kg: number | null, reps: number): LoggedSet => ({
  id,
  sessionId: "s1",
  exerciseId,
  setNumber,
  reps,
  weightKg: kg,
  loggedAt: Date.parse("2027-01-04T12:30:00Z") + setNumber * 60_000,
});
const session = (fields: Partial<Session>): Session => ({ id: "s1", day: TODAY, workoutId: "push", status: "open", finishedAt: null, sets: [], ...fields });
const HISTORY: DatedSet[] = [{ ...set("old1", "bench", 1, 57.5, 10), sessionId: "s0", day: "2026-12-31" }];

function render(day: string, sessions: Session[], split: Split = SPLIT, history: DatedSet[] = HISTORY) {
  return renderHtml(<TodayView today={TODAY} day={day} now={NOW} view={dayView(day, split, sessions)} history={history} actions={ACTIONS} />);
}

describe("DayPicker", () => {
  test("links today and the 6 days before, marking the one shown", () => {
    const html = renderHtml(<DayPicker today={TODAY} chosen="2027-01-02" />);
    expect(textOf(html)).toBe("TodayYesterdaySat 2 JanFri 1 JanThu 31 DecWed 30 DecTue 29 Dec");
    expect(html).toContain('href="/fitness"');
    expect(html).toMatch(/aria-current="date"[^>]*href="\/fitness\?day=2027-01-02"|href="\/fitness\?day=2027-01-02"[^>]*aria-current="date"/);
    expect(dayName("2027-01-03", TODAY)).toBe("Yesterday");
  });
});

describe("TodayView", () => {
  test("with no workouts, says what a split is and offers one way in", () => {
    const text = textOf(render(TODAY, [], { exercises: [], workouts: [], workoutExercises: [], days: [] }));
    expect(text).toContain("Your week is empty");
    expect(text).toContain("Set up your split");
  });

  test("on a rest day, names the next workout and offers another", () => {
    const text = textOf(render("2027-01-03", []));
    expect(text).toContain("Rest day");
    expect(text).toContain("Nothing on the week for Sunday. Next: Push on Monday.");
    expect(text).toContain("Train anyway");
  });

  test("shows the planned workout with targets, last time, and set rows to log", () => {
    const html = render(TODAY, []);
    const text = visibleTextOf(html);
    expect(text).toContain("Planned · usually 18:00");
    expect(text).toContain("3 × 8–10 · 60 kg · rest 2 min");
    expect(text).toContain("Last time, Thu 31 Dec: 57.5×10");
    // Three bench rows and two overhead press rows, the bench ones filled in from last time.
    expect(html.match(/placeholder="reps"/g)).toHaveLength(5);
    expect(html).toContain('value="57.5"');
    expect(text).toContain("Skip today");
    expect(text).toContain("Do another workout");
  });

  test("makes only the next set's Log the accent button", () => {
    const html = render(TODAY, [session({ sets: [set("a", "bench", 1, 60, 10)] })]);
    expect(html.match(/bg-accent px-5/g)).toHaveLength(1);
    expect(textOf(html)).toContain("60 kg × 10");
  });

  test("flags a logged set that beat every earlier one, and offers Finish", () => {
    const sets = [set("a", "bench", 1, 60, 10)];
    const history = [...HISTORY, { ...sets[0], day: TODAY } as DatedSet];
    const text = textOf(render(TODAY, [session({ sets })], SPLIT, history));
    expect(text).toContain("New best");
    expect(text).toContain("Finish workout");
  });

  test("sums up a finished workout: time, sets, volume and new bests", () => {
    const sets = [set("a", "bench", 1, 60, 10), set("b", "bench", 2, 60, 8)];
    const history = [...HISTORY, ...sets.map((each) => ({ ...each, day: TODAY }))];
    const finishedAt = Date.parse("2027-01-04T13:20:00Z");
    const text = visibleTextOf(render(TODAY, [session({ status: "done", finishedAt, sets })], SPLIT, history));
    expect(text).toContain("Done· 49 min· 2 sets· 1,080 kg");
    expect(text).toContain("New best: Bench press 60 kg × 10 (estimated 1RM 80.0 kg)");
    expect(text).toContain("Reopen");
  });

  test("after a skip, says so with Undo and offers no set inputs", () => {
    const html = render(TODAY, [session({ status: "skipped" })]);
    expect(textOf(html)).toContain("Skipped.Undo");
    expect(html).not.toContain('placeholder="reps"');
  });

  test("shows a workout with no exercises with a way to add them", () => {
    const text = textOf(render(TODAY, [], { ...SPLIT, workoutExercises: [] }));
    expect(text).toContain("Push has no exercises yet. Add them on the Split.");
  });
});

describe("chosenWorkout", () => {
  test("keeps the pick while it's listed, and falls back to the first once it has left", () => {
    const listed = [{ id: "legs" }, { id: "pull" }];
    expect(chosenWorkout("pull", listed)).toBe("pull");
    expect(chosenWorkout("pull", [{ id: "legs" }])).toBe("legs");
    expect(chosenWorkout("pull", [])).toBe("");
  });
});
