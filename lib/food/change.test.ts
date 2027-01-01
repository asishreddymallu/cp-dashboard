import { describe, expect, it, vi } from "vitest";
import type { Written } from "@/lib/supabase/written";
import {
  OUT_OF_WINDOW,
  checkMeal,
  deleteTarget,
  moveTarget,
  savePlanDay,
  saveTarget,
  setMealTime,
  setTargetArchived,
  tickTarget,
  type FoodChangeDeps,
} from "./change";
import type { FoodWrites, TargetPlace } from "./store";

// 18:00 on Monday 4 Jan 2027 in India.
const NOW = new Date("2027-01-04T12:30:00Z");
const AT = NOW.toISOString();
const WATER = "11111111-1111-4111-8111-111111111111";
const PROTEIN = "22222222-2222-4222-8222-222222222222";
const place = (id: string, position: number, archived = false): TargetPlace => ({ id, label: id, position, archived_at: archived ? AT : null });

type Reads = Pick<FoodWrites, "planFor" | "targets" | "targetTicks">;

function fakeWrites(reads: Partial<Reads> = {}, results: Partial<Record<keyof FoodWrites, Written>> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: keyof FoodWrites) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return results[name] ?? { ok: true, id: "ok" };
    };
  const writes: FoodWrites = {
    upsertPlanMeals: record("upsertPlanMeals"),
    deletePlanMeals: record("deletePlanMeals"),
    setMealTime: record("setMealTime"),
    clearMealTime: record("clearMealTime"),
    insertTarget: record("insertTarget"),
    updateTarget: record("updateTarget"),
    deleteTarget: record("deleteTarget"),
    upsertMealCheck: record("upsertMealCheck"),
    deleteMealCheck: record("deleteMealCheck"),
    tickTarget: record("tickTarget"),
    untickTarget: record("untickTarget"),
    planFor: async () => ({ ok: true, plan: "Poha and chai" }),
    targets: async () => ({ ok: true, rows: [place(WATER, 1), place(PROTEIN, 2)] }),
    targetTicks: async () => ({ ok: true, label: "8 glasses of water", ticks: 0 }),
    ...reads,
  };
  return { calls, writes };
}

const deps = (writes: FoodWrites, isOwner = true): FoodChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });

describe("every food change", () => {
  it("refuses a signed-out caller before anything", async () => {
    const { calls, writes } = fakeWrites();
    for (const change of [savePlanDay, setMealTime, saveTarget, checkMeal, tickTarget, deleteTarget]) {
      expect(await change({}, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your meals." });
    }
    expect(calls).toEqual([]);
  });
});

describe("savePlanDay", () => {
  it("writes the filled meals and clears the empty ones", async () => {
    const { calls, writes } = fakeWrites();
    const meals = { breakfast: " Poha and chai ", lunch: "", snacks: "", dinner: "Roti and sabzi" };
    expect(await savePlanDay({ weekday: 1, meals }, deps(writes))).toEqual({ ok: true, id: "1" });
    expect(calls).toEqual([
      [
        "upsertPlanMeals",
        [
          { weekday: 1, meal: "breakfast", plan: "Poha and chai", updated_at: AT },
          { weekday: 1, meal: "dinner", plan: "Roti and sabzi", updated_at: AT },
        ],
      ],
      ["deletePlanMeals", 1, ["lunch", "snacks"]],
    ]);
  });

  it("refuses a plan over 300 characters, and a weekday 8", async () => {
    const { calls, writes } = fakeWrites();
    const meals = { breakfast: "x".repeat(301), lunch: "", snacks: "", dinner: "" };
    expect(await savePlanDay({ weekday: 1, meals }, deps(writes))).toEqual({ ok: false, error: "A meal's plan is at most 300 characters." });
    expect(await savePlanDay({ weekday: 8, meals: { ...meals, breakfast: "" } }, deps(writes))).toEqual({ ok: false, error: "Weekdays are Monday to Sunday." });
    expect(calls).toEqual([]);
  });

  it("stops at a failed write and says why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { calls, writes } = fakeWrites({}, { upsertPlanMeals: { ok: false, error: "boom", constraint: null } });
    const meals = { breakfast: "Poha", lunch: "", snacks: "", dinner: "" };
    expect(await savePlanDay({ weekday: 1, meals }, deps(writes))).toEqual({ ok: false, error: "Couldn't save it: boom" });
    expect(calls).toHaveLength(1);
    log.mockRestore();
  });
});

describe("setMealTime", () => {
  it("sets a usual time, and clears one", async () => {
    const { calls, writes } = fakeWrites();
    await setMealTime({ meal: "breakfast", usualTime: "08:00" }, deps(writes));
    await setMealTime({ meal: "breakfast", usualTime: null }, deps(writes));
    expect(calls).toEqual([
      ["setMealTime", { meal: "breakfast", usual_time: "08:00", updated_at: AT }],
      ["clearMealTime", "breakfast"],
    ]);
    expect(await setMealTime({ meal: "brunch", usualTime: null }, deps(writes))).toEqual({ ok: false, error: "Meals are breakfast, lunch, snacks and dinner." });
  });
});

describe("targets", () => {
  it("adds one after the rest, and rewords one", async () => {
    const { calls, writes } = fakeWrites();
    await saveTarget({ id: null, label: " Walk 8,000 steps " }, deps(writes));
    await saveTarget({ id: WATER, label: "10 glasses of water" }, deps(writes));
    expect(calls).toEqual([
      ["insertTarget", { label: "Walk 8,000 steps", position: 3 }],
      ["updateTarget", WATER, { label: "10 glasses of water", updated_at: AT }],
    ]);
  });

  it("puts a clash in words, and keeps to 20 active targets", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const clash = fakeWrites({}, { insertTarget: { ok: false, error: "dup", constraint: "fd_targets_label_active" } });
    expect(await saveTarget({ id: null, label: "8 glasses of water" }, deps(clash.writes))).toEqual({
      ok: false,
      error: "You have a target “8 glasses of water” already.",
    });
    const full = fakeWrites({ targets: async () => ({ ok: true, rows: Array.from({ length: 20 }, (_, index) => place(`t${index}`, index + 1)) }) });
    expect(await saveTarget({ id: null, label: "One more" }, deps(full.writes))).toEqual({ ok: false, error: "A day holds at most 20 targets: archive one first." });
    log.mockRestore();
  });

  it("moves one among the active, skipping the archived", async () => {
    const { calls, writes } = fakeWrites({ targets: async () => ({ ok: true, rows: [place(WATER, 1), place("old", 2, true), place(PROTEIN, 3)] }) });
    await moveTarget({ id: PROTEIN, direction: "up" }, deps(writes));
    expect(calls).toEqual([
      ["updateTarget", PROTEIN, { position: 1, updated_at: AT }],
      ["updateTarget", WATER, { position: 2, updated_at: AT }],
    ]);
  });

  it("leaves the first where it is, and says when one's gone", async () => {
    const { calls, writes } = fakeWrites();
    expect(await moveTarget({ id: WATER, direction: "up" }, deps(writes))).toEqual({ ok: true, id: WATER });
    expect(await moveTarget({ id: "33333333-3333-4333-8333-333333333333", direction: "up" }, deps(writes))).toEqual({
      ok: false,
      error: "It isn't there any more: reload the page.",
    });
    expect(calls).toEqual([]);
  });

  it("archives and restores one", async () => {
    const { calls, writes } = fakeWrites();
    await setTargetArchived({ id: WATER, archived: true }, deps(writes));
    await setTargetArchived({ id: WATER, archived: false }, deps(writes));
    expect(calls).toEqual([
      ["updateTarget", WATER, { archived_at: AT, updated_at: AT }],
      ["updateTarget", WATER, { archived_at: null, updated_at: AT }],
    ]);
  });

  it("deletes one never ticked, and keeps one that was", async () => {
    const free = fakeWrites();
    await deleteTarget({ id: WATER }, deps(free.writes));
    expect(free.calls).toEqual([["deleteTarget", WATER]]);
    const ticked = fakeWrites({ targetTicks: async () => ({ ok: true, label: "8 glasses of water", ticks: 4 }) });
    expect(await deleteTarget({ id: WATER }, deps(ticked.writes))).toEqual({
      ok: false,
      error: "“8 glasses of water” has been ticked: archive it to keep its days.",
    });
    expect(ticked.calls).toEqual([]);
  });
});

describe("a day's checks", () => {
  it("marks a meal done with what the plan said, and clears it", async () => {
    const { calls, writes } = fakeWrites();
    await checkMeal({ day: "2027-01-04", meal: "breakfast", status: "done" }, deps(writes));
    await checkMeal({ day: "2027-01-03", meal: "dinner", status: null }, deps(writes));
    expect(calls).toEqual([
      ["upsertMealCheck", { day: "2027-01-04", meal: "breakfast", status: "done", plan: "Poha and chai", checked_at: AT }],
      ["deleteMealCheck", "2027-01-03", "dinner"],
    ]);
  });

  it("ticks and unticks a target", async () => {
    const { calls, writes } = fakeWrites();
    await tickTarget({ day: "2027-01-04", targetId: WATER, done: true }, deps(writes));
    await tickTarget({ day: "2027-01-04", targetId: WATER, done: false }, deps(writes));
    expect(calls).toEqual([
      ["tickTarget", { day: "2027-01-04", target_id: WATER, checked_at: AT }],
      ["untickTarget", "2027-01-04", WATER],
    ]);
  });

  it("takes only today and yesterday", async () => {
    const { calls, writes } = fakeWrites();
    expect(await checkMeal({ day: "2027-01-02", meal: "lunch", status: "done" }, deps(writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
    expect(await tickTarget({ day: "2027-01-05", targetId: WATER, done: true }, deps(writes))).toEqual({ ok: false, error: OUT_OF_WINDOW });
    expect(calls).toEqual([]);
  });

  it("refuses a status that isn't done or skipped, and says when the plan couldn't be read", async () => {
    const { writes } = fakeWrites({ planFor: async () => ({ ok: false, error: "HTTP 500" }) });
    expect(await checkMeal({ day: "2027-01-04", meal: "lunch", status: "eaten" }, deps(writes))).toEqual({ ok: false, error: "A meal is done or skipped." });
    expect(await checkMeal({ day: "2027-01-04", meal: "lunch", status: "done" }, deps(writes))).toEqual({ ok: false, error: "Couldn't read the plan: HTTP 500" });
  });
});
