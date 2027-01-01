import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import { NO_SECRET_KEY, answer, first, type Found, type Written } from "@/lib/supabase/written";
import type { Meal, MealStatus } from "./model";

/*
 * Food's writes (fd_plan_meals, fd_meal_times, fd_targets, fd_meal_checks,
 * fd_target_checks), made with the secret key after the owner check
 * (lib/food/change.ts), and the reads a change makes first.
 */

export interface TargetPlace {
  id: string;
  label: string;
  position: number;
  archived_at: string | null;
}

export interface FoodWrites {
  /** Writes these meals' plans for a weekday, over what was there. */
  upsertPlanMeals(rows: readonly { weekday: number; meal: Meal; plan: string; updated_at: string }[]): Promise<Written>;
  /** Clears these meals' plans for a weekday; none there is fine. */
  deletePlanMeals(weekday: number, meals: readonly Meal[]): Promise<Written>;
  /** What the plan says for a weekday's meal, to keep with a check. */
  planFor(weekday: number, meal: Meal): Promise<Found<{ plan: string | null }>>;
  setMealTime(row: { meal: Meal; usual_time: string; updated_at: string }): Promise<Written>;
  /** Clears a meal's usual time; none there is fine. */
  clearMealTime(meal: Meal): Promise<Written>;
  targets(): Promise<Found<{ rows: TargetPlace[] }>>;
  insertTarget(row: { label: string; position: number }): Promise<Written>;
  updateTarget(id: string, changes: { label?: string; position?: number; archived_at?: string | null; updated_at: string }): Promise<Written>;
  deleteTarget(id: string): Promise<Written>;
  /** How many days a target was ticked: what stops it being deleted. */
  targetTicks(id: string): Promise<Found<{ label: string | null; ticks: number }>>;
  upsertMealCheck(row: { day: string; meal: Meal; status: MealStatus; plan: string | null; checked_at: string }): Promise<Written>;
  /** Clears a day's meal check; none there is fine. */
  deleteMealCheck(day: string, meal: Meal): Promise<Written>;
  /** Ticks a target for a day; ticked already is fine. */
  tickTarget(row: { day: string; target_id: string; checked_at: string }): Promise<Written>;
  /** Unticks it; not ticked is fine. */
  untickTarget(day: string, targetId: string): Promise<Written>;
}

type Reply = { data: unknown; error: { message?: string } | null; status: number; count?: number | null };

const refusedRead = (reply: Reply): { ok: false; error: string } | null =>
  reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : null;

/** A delete that may match nothing: it worked unless it failed, named by `id`. */
const cleared = (reply: Reply, id: string): Written => answer({ ...reply, data: { id } });

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabaseFoodWrites(write: SupabaseClient | null): FoodWrites {
  if (!write) return noFoodWrites();
  return {
    async upsertPlanMeals(rows) {
      const reply = await write.from("fd_plan_meals").upsert([...rows], { onConflict: "weekday,meal" });
      return cleared(reply, String(rows[0]?.weekday ?? ""));
    },
    deletePlanMeals: async (weekday, meals) =>
      cleared(await write.from("fd_plan_meals").delete().eq("weekday", weekday).in("meal", [...meals]), String(weekday)),
    async planFor(weekday, meal) {
      const reply = await write.from("fd_plan_meals").select("plan").eq("weekday", weekday).eq("meal", meal).maybeSingle();
      return refusedRead(reply) ?? { ok: true, plan: (reply.data as { plan: string } | null)?.plan ?? null };
    },
    setMealTime: async (row) => cleared(await write.from("fd_meal_times").upsert(row, { onConflict: "meal" }), row.meal),
    clearMealTime: async (meal) => cleared(await write.from("fd_meal_times").delete().eq("meal", meal), meal),
    async targets() {
      const reply = await write.from("fd_targets").select("id, label, position, archived_at").order("position").order("created_at");
      return refusedRead(reply) ?? { ok: true, rows: (reply.data ?? []) as TargetPlace[] };
    },
    insertTarget: async (row) => answer(await write.from("fd_targets").insert(row).select("id").single()),
    updateTarget: async (id, changes) => first(await write.from("fd_targets").update(changes).eq("id", id).select("id")),
    deleteTarget: async (id) => first(await write.from("fd_targets").delete().eq("id", id).select("id")),
    async targetTicks(id) {
      const [target, ticks] = await Promise.all([
        write.from("fd_targets").select("label").eq("id", id).maybeSingle(),
        write.from("fd_target_checks").select("id", { count: "exact", head: true }).eq("target_id", id),
      ]);
      const refused = refusedRead(target) ?? refusedRead(ticks);
      if (refused) return refused;
      return { ok: true, label: (target.data as { label: string } | null)?.label ?? null, ticks: ticks.count ?? 0 };
    },
    upsertMealCheck: async (row) =>
      answer(await write.from("fd_meal_checks").upsert(row, { onConflict: "day,meal" }).select("id").single()),
    deleteMealCheck: async (day, meal) => cleared(await write.from("fd_meal_checks").delete().eq("day", day).eq("meal", meal), `${day}:${meal}`),
    tickTarget: async (row) =>
      cleared(await write.from("fd_target_checks").upsert(row, { onConflict: "day,target_id", ignoreDuplicates: true }), row.target_id),
    untickTarget: async (day, targetId) =>
      cleared(await write.from("fd_target_checks").delete().eq("day", day).eq("target_id", targetId), targetId),
  };
}

function noFoodWrites(): FoodWrites {
  const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
  const unread = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    upsertPlanMeals: none,
    deletePlanMeals: none,
    planFor: unread,
    setMealTime: none,
    clearMealTime: none,
    targets: unread,
    insertTarget: none,
    updateTarget: none,
    deleteTarget: none,
    targetTicks: unread,
    upsertMealCheck: none,
    deleteMealCheck: none,
    tickTarget: none,
    untickTarget: none,
  };
}
