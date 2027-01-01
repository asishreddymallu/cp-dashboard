import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import { MEALS, MEAL_STATUSES, type DayChecks, type FoodPlan } from "./model";

/*
 * Food's reads, with the signed-in session (RLS: the owner's only). Rows
 * are checked before they're used; anything unexpected is an error.
 */

export type FoodLoad<T> = { ok: true; data: T } | { ok: false; error: string };

const instant = z
  .string()
  .refine((value) => Number.isFinite(Date.parse(value)))
  .transform((value) => Date.parse(value));
/** A time of day, "08:00:00" from Postgres, as "08:00". */
const clock = z
  .string()
  .regex(/^\d{2}:\d{2}(?::\d{2})?$/)
  .transform((value) => value.slice(0, 5));
const meal = z.enum(MEALS);

const planRow = z.object({ weekday: z.number().int(), meal, plan: z.string() });
const timeRow = z.object({ meal, usual_time: clock });
const targetRow = z.object({ id: z.string(), label: z.string(), position: z.number().int(), archived_at: instant.nullable() });
const mealCheckRow = z.object({ meal, status: z.enum(MEAL_STATUSES), plan: z.string().nullable() });
const targetCheckRow = z.object({ target_id: z.string() });

type Reply = { data: unknown; error: { message?: string } | null; status: number };

function checked<T>(what: string, schema: z.ZodType<T>, reply: Reply): FoodLoad<T> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  const rows = schema.safeParse(reply.data);
  return rows.success ? { ok: true, data: rows.data } : { ok: false, error: `Supabase returned ${what} in an unexpected shape.` };
}

/** The week's meal plan, the usual times and every target. */
export async function loadFoodPlan(supabase: SupabaseClient): Promise<FoodLoad<FoodPlan>> {
  const [meals, times, targets] = await Promise.all([
    supabase.from("fd_plan_meals").select("weekday, meal, plan").order("weekday"),
    supabase.from("fd_meal_times").select("meal, usual_time"),
    supabase.from("fd_targets").select("id, label, position, archived_at").order("position").order("created_at"),
  ]);
  const mealRows = checked("the meal plan", z.array(planRow), meals);
  if (!mealRows.ok) return mealRows;
  const timeRows = checked("meal times", z.array(timeRow), times);
  if (!timeRows.ok) return timeRows;
  const targetRows = checked("targets", z.array(targetRow), targets);
  if (!targetRows.ok) return targetRows;
  return {
    ok: true,
    data: {
      meals: mealRows.data,
      times: timeRows.data.map((row) => ({ meal: row.meal, usualTime: row.usual_time })),
      targets: targetRows.data
        .map((row) => ({ id: row.id, label: row.label, position: row.position, archivedAt: row.archived_at }))
        .sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null) || a.position - b.position),
    },
  };
}

/** A day's checks: meals done or skipped, and targets ticked. */
export async function loadDayChecks(supabase: SupabaseClient, day: string): Promise<FoodLoad<DayChecks>> {
  const [meals, targets] = await Promise.all([
    supabase.from("fd_meal_checks").select("meal, status, plan").eq("day", day),
    supabase.from("fd_target_checks").select("target_id").eq("day", day),
  ]);
  const mealRows = checked("meal checks", z.array(mealCheckRow), meals);
  if (!mealRows.ok) return mealRows;
  const targetRows = checked("target ticks", z.array(targetCheckRow), targets);
  if (!targetRows.ok) return targetRows;
  return { ok: true, data: { meals: mealRows.data, targetIds: targetRows.data.map((row) => row.target_id) } };
}
