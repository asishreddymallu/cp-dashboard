"use server";

import {
  addPastedGrades as addPastedGradesWith,
  deleteGrade as deleteGradeWith,
  deleteSemester as deleteSemesterWith,
  saveGrade as saveGradeWith,
  saveSemester as saveSemesterWith,
  setGradePoints as setGradePointsWith,
} from "@/lib/planner/grades-change";
import type { PlannerChange } from "@/lib/planner/change";
import { gradeChangeDeps } from "@/lib/planner/server";

/*
 * The CGPA page's changes: semesters, their courses' grades, and the grade
 * points. Each checks the owner and validates its input
 * (lib/planner/grades-change.ts); the page refreshes itself after a change.
 */

export async function saveSemester(input: unknown): Promise<PlannerChange> {
  return saveSemesterWith(input, gradeChangeDeps());
}

export async function deleteSemester(input: unknown): Promise<PlannerChange> {
  return deleteSemesterWith(input, gradeChangeDeps());
}

export async function saveGrade(input: unknown): Promise<PlannerChange> {
  return saveGradeWith(input, gradeChangeDeps());
}

export async function deleteGrade(input: unknown): Promise<PlannerChange> {
  return deleteGradeWith(input, gradeChangeDeps());
}

export async function addPastedGrades(input: unknown): Promise<PlannerChange> {
  return addPastedGradesWith(input, gradeChangeDeps());
}

export async function setGradePoints(input: unknown): Promise<PlannerChange> {
  return setGradePointsWith(input, gradeChangeDeps());
}
