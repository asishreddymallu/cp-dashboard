import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_SECRET_KEY } from "@/lib/supabase/written";
import { loadDayChecks, loadFoodPlan } from "./load";
import { createSupabaseFoodWrites } from "./store";

describe("loadFoodPlan and loadDayChecks", () => {
  it("read the plan, times (tidied) and targets, archived last", async () => {
    const { supabase } = supabaseWith(
      on("GET", "fd_plan_meals", () => jsonResponse([{ weekday: 1, meal: "breakfast", plan: "Poha and chai" }])),
      on("GET", "fd_meal_times", () => jsonResponse([{ meal: "breakfast", usual_time: "08:00:00" }])),
      on("GET", "fd_targets", () =>
        jsonResponse([
          { id: "old", label: "No sugar", position: 1, archived_at: "2027-01-02T10:00:00+00:00" },
          { id: "water", label: "8 glasses of water", position: 2, archived_at: null },
        ]),
      ),
    );
    const load = await loadFoodPlan(supabase);
    expect(load.ok && load.data.times).toEqual([{ meal: "breakfast", usualTime: "08:00" }]);
    expect(load.ok && load.data.targets.map((target) => target.id)).toEqual(["water", "old"]);
  });

  it("read a day's checks, and say when the shape is off", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "fd_meal_checks", () => jsonResponse([{ meal: "lunch", status: "skipped", plan: null }])),
      on("GET", "fd_target_checks", () => jsonResponse([{ target_id: "water" }])),
    );
    expect(await loadDayChecks(supabase, "2027-01-04")).toEqual({
      ok: true,
      data: { meals: [{ meal: "lunch", status: "skipped", plan: null }], targetIds: ["water"] },
    });
    expect(sent(fake, 0).params.get("day")).toBe("eq.2027-01-04");
    const odd = supabaseWith(
      on("GET", "fd_meal_checks", () => jsonResponse([{ meal: "brunch", status: "done", plan: null }])),
      on("GET", "fd_target_checks", () => jsonResponse([])),
    );
    expect(await loadDayChecks(odd.supabase, "2027-01-04")).toEqual({ ok: false, error: "Supabase returned meal checks in an unexpected shape." });
  });

  it("pass a refusal on", async () => {
    const { supabase } = supabaseWith(
      on("GET", "fd_plan_meals", refused("permission denied for table fd_plan_meals")),
      on("GET", "fd_meal_times", () => jsonResponse([])),
      on("GET", "fd_targets", () => jsonResponse([])),
    );
    expect(await loadFoodPlan(supabase)).toEqual({ ok: false, error: "permission denied for table fd_plan_meals" });
  });
});

describe("the food writes", () => {
  it("upsert a weekday's meals, and clear others that may not be there", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "fd_plan_meals", created), on("DELETE", "fd_plan_meals", noContent));
    const writes = createSupabaseFoodWrites(supabase);
    expect(await writes.upsertPlanMeals([{ weekday: 1, meal: "breakfast", plan: "Poha", updated_at: "now" }])).toEqual({ ok: true, id: "1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("weekday,meal");
    expect(await writes.deletePlanMeals(1, ["lunch", "snacks"])).toEqual({ ok: true, id: "1" });
    expect(sent(fake, 1).params.get("meal")).toBe("in.(lunch,snacks)");
  });

  it("tick a target once, whatever the repeats", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "fd_target_checks", created));
    expect(await createSupabaseFoodWrites(supabase).tickTarget({ day: "2027-01-04", target_id: "water", checked_at: "now" })).toEqual({ ok: true, id: "water" });
    expect(sent(fake, 0).prefer).toContain("resolution=ignore-duplicates");
  });

  it("count a target's ticks", async () => {
    const { supabase } = supabaseWith(
      on("GET", "fd_targets", () => jsonResponse({ label: "8 glasses of water" })),
      on("HEAD", "fd_target_checks", () => new Response(null, { status: 200, headers: { "content-range": "*/4" } })),
    );
    expect(await createSupabaseFoodWrites(supabase).targetTicks("water")).toEqual({ ok: true, label: "8 glasses of water", ticks: 4 });
  });

  it("keep a meal check with its plan, upserted on the day and meal", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "fd_meal_checks", () => jsonResponse({ id: "c1" }, 201)));
    const row = { day: "2027-01-04", meal: "lunch" as const, status: "done" as const, plan: "Dal", checked_at: "now" };
    expect(await createSupabaseFoodWrites(supabase).upsertMealCheck(row)).toEqual({ ok: true, id: "c1" });
    expect(sent(fake, 0).params.get("on_conflict")).toBe("day,meal");
  });

  it("say so for every write and read with no secret key", async () => {
    const writes = createSupabaseFoodWrites(null);
    expect(await writes.clearMealTime("lunch")).toEqual({ ok: false, error: NO_SECRET_KEY, constraint: null });
    expect(await writes.targets()).toEqual({ ok: false, error: NO_SECRET_KEY });
  });
});
