import { z } from "zod";
import { dayText, invalid, settle, timeText, type Change } from "@/lib/change-result";
import { istDay, istWeekday } from "@/lib/date";
import { MAX_PLAN_LENGTH, MAX_TARGETS, MAX_TARGET_LABEL, MEALS, MEAL_STATUSES, type Meal } from "./model";
import type { FoodWrites, TargetPlace } from "./store";
import { inCheckWindow } from "./today";

/*
 * Food's changes (docs/FITNESS-FOOD.md): the meal plan, usual times,
 * targets, and a day's checks (today or yesterday only). Each checks the
 * owner and validates its input first; the writes use the secret key.
 */

export interface FoodChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: FoodWrites;
  now: () => Date;
}

const TAG = "[food]";
const SIGNED_OUT = "You're signed out. Sign in again to change your meals.";
const FALLBACK = "That isn't something your meal plan can save.";
export const OUT_OF_WINDOW = "Meals and targets can be checked for today and yesterday only.";
const NOT_A_TARGET = "That isn't a target here.";

const weekday = z.number().int().min(1, { error: "Weekdays are Monday to Sunday." }).max(7, { error: "Weekdays are Monday to Sunday." });
const meal = z.enum(MEALS, { error: "Meals are breakfast, lunch, snacks and dinner." });
const planText = z.string().trim().max(MAX_PLAN_LENGTH, { error: `A meal's plan is at most ${MAX_PLAN_LENGTH} characters.` });
const label = z
  .string()
  .trim()
  .min(1, { error: "Say what the target is, like 8 glasses of water." })
  .max(MAX_TARGET_LABEL, { error: `A target is at most ${MAX_TARGET_LABEL} characters.` });

const planDayInput = z.object({
  weekday,
  meals: z.object({ breakfast: planText, lunch: planText, snacks: planText, dinner: planText }),
});
const mealTimeInput = z.object({ meal, usualTime: timeText("A time is hours and minutes, like 08:00.").nullable() });
const targetInput = z.object({ id: z.uuid({ error: NOT_A_TARGET }).nullable(), label });
const archiveInput = z.object({ id: z.uuid({ error: NOT_A_TARGET }), archived: z.boolean() });
const moveInput = z.object({ id: z.uuid({ error: NOT_A_TARGET }), direction: z.enum(["up", "down"], { error: "Move it up or down." }) });
const idInput = z.object({ id: z.uuid({ error: NOT_A_TARGET }) });
const day = dayText("That isn't a day.");
const checkMealInput = z.object({ day, meal, status: z.enum(MEAL_STATUSES, { error: "A meal is done or skipped." }).nullable() });
const tickInput = z.object({ day, targetId: z.uuid({ error: NOT_A_TARGET }), done: z.boolean() });

const labelClash = (text: string) => (constraint: string) =>
  constraint === "fd_targets_label_active" ? `You have a target “${text}” already.` : null;

/** A weekday's four meals as typed: a filled one is planned, an empty one isn't. */
export async function savePlanDay(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = planDayInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { weekday: on, meals } = parsed.data;
  const now = deps.now().toISOString();
  const filled = MEALS.filter((each) => meals[each] !== "").map((each) => ({ weekday: on, meal: each, plan: meals[each], updated_at: now }));
  const empty: Meal[] = MEALS.filter((each) => meals[each] === "");
  if (filled.length > 0) {
    const written = await deps.writes.upsertPlanMeals(filled);
    if (!written.ok) return settle(written, TAG);
  }
  if (empty.length > 0) {
    const written = await deps.writes.deletePlanMeals(on, empty);
    if (!written.ok) return settle(written, TAG);
  }
  return { ok: true, id: String(on) };
}

/** When you usually have a meal, or none. */
export async function setMealTime(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = mealTimeInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { meal: which, usualTime } = parsed.data;
  const written =
    usualTime === null
      ? await deps.writes.clearMealTime(which)
      : await deps.writes.setMealTime({ meal: which, usual_time: usualTime, updated_at: deps.now().toISOString() });
  return settle(written, TAG);
}

/** Adds a target after the others, or rewords one. */
export async function saveTarget(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = targetInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { id, label: text } = parsed.data;
  if (id !== null) {
    return settle(await deps.writes.updateTarget(id, { label: text, updated_at: deps.now().toISOString() }), TAG, labelClash(text));
  }
  const targets = await deps.writes.targets();
  if (!targets.ok) return { ok: false, error: `Couldn't read your targets: ${targets.error}` };
  const current = targets.rows.filter((row) => row.archived_at === null);
  if (current.length >= MAX_TARGETS) return { ok: false, error: `A day holds at most ${MAX_TARGETS} targets: archive one first.` };
  const position = Math.min(targets.rows.reduce((last, row) => Math.max(last, row.position), 0) + 1, 50);
  return settle(await deps.writes.insertTarget({ label: text, position }), TAG, labelClash(text));
}

/** Moves an active target one place up or down; at the end, it stays. */
export async function moveTarget(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = moveInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const targets = await deps.writes.targets();
  if (!targets.ok) return { ok: false, error: `Couldn't read your targets: ${targets.error}` };
  const order = targets.rows.filter((row) => row.archived_at === null);
  const from = order.findIndex((row) => row.id === parsed.data.id);
  if (from < 0) return { ok: false, error: "It isn't there any more: reload the page." };
  const to = from + (parsed.data.direction === "up" ? -1 : 1);
  if (to < 0 || to >= order.length) return { ok: true, id: parsed.data.id };
  [order[from], order[to]] = [order[to] as TargetPlace, order[from] as TargetPlace];
  const now = deps.now().toISOString();
  for (const [index, row] of order.entries()) {
    if (row.position === index + 1) continue;
    const written = await deps.writes.updateTarget(row.id, { position: index + 1, updated_at: now });
    if (!written.ok) return settle(written, TAG);
  }
  return { ok: true, id: parsed.data.id };
}

/** Archives a target (off the checklist; its days stay), or brings it back. */
export async function setTargetArchived(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = archiveInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const now = deps.now().toISOString();
  const written = await deps.writes.updateTarget(parsed.data.id, { archived_at: parsed.data.archived ? now : null, updated_at: now });
  return settle(written, TAG, (constraint) =>
    constraint === "fd_targets_label_active" ? "Another target has the same words: reword one of them first." : null,
  );
}

/** Deletes a target never ticked; one that was says so and stays. */
export async function deleteTarget(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const found = await deps.writes.targetTicks(parsed.data.id);
  if (!found.ok) return { ok: false, error: `Couldn't check the target: ${found.error}` };
  const ticked = `“${found.label ?? "This target"}” has been ticked: archive it to keep its days.`;
  if (found.ticks > 0) return { ok: false, error: ticked };
  return settle(await deps.writes.deleteTarget(parsed.data.id), TAG, (constraint) =>
    constraint === "fd_target_checks_target_id_fkey" ? ticked : null,
  );
}

/** A meal done or skipped on a day, with what the plan said for it; null clears it. */
export async function checkMeal(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = checkMealInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { day: on, meal: which, status } = parsed.data;
  if (!inCheckWindow(on, istDay(deps.now().getTime()))) return { ok: false, error: OUT_OF_WINDOW };
  if (status === null) return settle(await deps.writes.deleteMealCheck(on, which), TAG);
  const plan = await deps.writes.planFor(istWeekday(on), which);
  if (!plan.ok) return { ok: false, error: `Couldn't read the plan: ${plan.error}` };
  return settle(await deps.writes.upsertMealCheck({ day: on, meal: which, status, plan: plan.plan, checked_at: deps.now().toISOString() }), TAG);
}

/** A target ticked, or unticked, for a day. */
export async function tickTarget(input: unknown, deps: FoodChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = tickInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { day: on, targetId, done } = parsed.data;
  if (!inCheckWindow(on, istDay(deps.now().getTime()))) return { ok: false, error: OUT_OF_WINDOW };
  const written = done
    ? await deps.writes.tickTarget({ day: on, target_id: targetId, checked_at: deps.now().toISOString() })
    : await deps.writes.untickTarget(on, targetId);
  return settle(written, TAG, (constraint) =>
    constraint === "fd_target_checks_target_id_fkey" ? "That target isn't there any more: reload the page." : null,
  );
}
