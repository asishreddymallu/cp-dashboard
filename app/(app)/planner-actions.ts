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
import { after } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import { pushContestsToGoogle, pushTaskToGoogle } from "@/lib/google/server";
import { loadCourses } from "@/lib/planner/load";
import type { Course } from "@/lib/planner/model";
import {
  setContestDecision as setContestDecisionWith,
  setContestType as setContestTypeWith,
} from "@/lib/planner/contest-change";
import {
  deleteCourse as deleteCourseWith,
  deleteMark as deleteMarkWith,
  saveMark as saveMarkWith,
} from "@/lib/planner/marks-change";
import { contestChangeDeps, markChangeDeps, plannerChangeDeps } from "@/lib/planner/server";
import { createClient } from "@/lib/supabase/server";

/** Quick add's courses, read when it opens, so no page reads them for it: the active ones. */
export async function quickAddCourses(): Promise<{ ok: true; courses: Course[] } | { ok: false; error: string }> {
  if ((await getOwnerSession()) === null) return { ok: false, error: "You're signed out. Sign in again to add tasks." };
  const load = await loadCourses(await createClient());
  if (!load.ok) return { ok: false, error: `Couldn't read your courses: ${load.error}` };
  return { ok: true, courses: load.courses.filter((course) => course.archivedAt === null) };
}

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
  return pushed(await saveTaskWith(input, plannerChangeDeps()));
}

export async function setTaskStatus(input: unknown): Promise<PlannerChange> {
  return pushed(await setTaskStatusWith(input, plannerChangeDeps()));
}

export async function deleteTask(input: unknown): Promise<PlannerChange> {
  return pushed(await deleteTaskWith(input, plannerChangeDeps()));
}

export async function restoreTask(input: unknown): Promise<PlannerChange> {
  return pushed(await restoreTaskWith(input, plannerChangeDeps()));
}

/** Adds a mark, or edits one. */
export async function saveMark(input: unknown): Promise<PlannerChange> {
  return saveMarkWith(input, markChangeDeps());
}

export async function deleteMark(input: unknown): Promise<PlannerChange> {
  return deleteMarkWith(input, markChangeDeps());
}

/** Deletes a course nothing hangs off; one with marks or tasks says what's in the way. */
export async function deleteCourse(input: unknown): Promise<PlannerChange> {
  return deleteCourseWith(input, markChangeDeps());
}

/** Skip a Codeforces round, include it whatever its type, or give it back to its type; its event follows. */
export async function setContestDecision(input: unknown): Promise<PlannerChange> {
  const change = await setContestDecisionWith(input, contestChangeDeps());
  if (change.ok) after(() => pushContestsToGoogle([change.id]));
  return change;
}

/** Switch a type of Codeforces round on or off in the Planner; the rounds' events follow. */
export async function setContestType(input: unknown): Promise<PlannerChange> {
  const change = await setContestTypeWith(input, contestChangeDeps());
  if (change.ok) after(() => pushContestsToGoogle("all"));
  return change;
}


/**
 * After a task changes, its event on the Kernel calendar follows, once the
 * reply has gone (after()): best-effort, the scheduled sync catching up.
 */
function pushed(change: PlannerChange): PlannerChange {
  if (change.ok) after(() => pushTaskToGoogle(change.id));
  return change;
}
