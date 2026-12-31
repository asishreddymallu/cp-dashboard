"use server";

import {
  deleteTask as deleteTaskWith,
  restoreTask as restoreTaskWith,
  saveCourse as saveCourseWith,
  saveTask as saveTaskWith,
  setCourseArchived as setCourseArchivedWith,
  setTaskStatus as setTaskStatusWith,
  type PlannerChange,
} from "@/lib/planner/change";
import { plannerChangeDeps } from "@/lib/planner/server";

/*
 * The Planner's changes, for the Courses and Tasks pages, quick add and the
 * Due soon card. Each checks the owner and validates its input
 * (lib/planner/change.ts); the page refreshes itself after a change.
 */

export async function saveCourse(input: unknown): Promise<PlannerChange> {
  return saveCourseWith(input, plannerChangeDeps());
}

export async function setCourseArchived(input: unknown): Promise<PlannerChange> {
  return setCourseArchivedWith(input, plannerChangeDeps());
}

export async function saveTask(input: unknown): Promise<PlannerChange> {
  return saveTaskWith(input, plannerChangeDeps());
}

export async function setTaskStatus(input: unknown): Promise<PlannerChange> {
  return setTaskStatusWith(input, plannerChangeDeps());
}

export async function deleteTask(input: unknown): Promise<PlannerChange> {
  return deleteTaskWith(input, plannerChangeDeps());
}

export async function restoreTask(input: unknown): Promise<PlannerChange> {
  return restoreTaskWith(input, plannerChangeDeps());
}
