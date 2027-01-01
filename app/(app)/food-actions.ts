"use server";

import type { Change } from "@/lib/change-result";
import * as food from "@/lib/food/change";
import { foodChangeDeps } from "@/lib/food/server";

/*
 * Food's changes, for /food, its Plan tab and Today's Meals card. Each
 * checks the owner and validates its input (lib/food/change.ts); the page
 * refreshes itself after a change.
 */

export async function savePlanDay(input: unknown): Promise<Change> {
  return food.savePlanDay(input, foodChangeDeps());
}

export async function setMealTime(input: unknown): Promise<Change> {
  return food.setMealTime(input, foodChangeDeps());
}

export async function saveTarget(input: unknown): Promise<Change> {
  return food.saveTarget(input, foodChangeDeps());
}

export async function moveTarget(input: unknown): Promise<Change> {
  return food.moveTarget(input, foodChangeDeps());
}

export async function setTargetArchived(input: unknown): Promise<Change> {
  return food.setTargetArchived(input, foodChangeDeps());
}

export async function deleteTarget(input: unknown): Promise<Change> {
  return food.deleteTarget(input, foodChangeDeps());
}

export async function checkMeal(input: unknown): Promise<Change> {
  return food.checkMeal(input, foodChangeDeps());
}

export async function tickTarget(input: unknown): Promise<Change> {
  return food.tickTarget(input, foodChangeDeps());
}
