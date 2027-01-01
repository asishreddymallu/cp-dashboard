"use server";

import type { Change } from "@/lib/change-result";
import * as log from "@/lib/fitness/log-change";
import { logChangeDeps, splitChangeDeps } from "@/lib/fitness/server";
import * as split from "@/lib/fitness/split-change";

/*
 * Fitness's changes, for /fitness and its Split tab. Each checks the owner
 * and validates its input (lib/fitness/split-change.ts, log-change.ts); the
 * page refreshes itself after a change.
 */

export async function saveExercise(input: unknown): Promise<Change> {
  return split.saveExercise(input, splitChangeDeps());
}

export async function setExerciseArchived(input: unknown): Promise<Change> {
  return split.setExerciseArchived(input, splitChangeDeps());
}

export async function deleteExercise(input: unknown): Promise<Change> {
  return split.deleteExercise(input, splitChangeDeps());
}

export async function saveWorkout(input: unknown): Promise<Change> {
  return split.saveWorkout(input, splitChangeDeps());
}

export async function setWorkoutArchived(input: unknown): Promise<Change> {
  return split.setWorkoutArchived(input, splitChangeDeps());
}

export async function deleteWorkout(input: unknown): Promise<Change> {
  return split.deleteWorkout(input, splitChangeDeps());
}

export async function saveWorkoutExercise(input: unknown): Promise<Change> {
  return split.saveWorkoutExercise(input, splitChangeDeps());
}

export async function moveWorkoutExercise(input: unknown): Promise<Change> {
  return split.moveWorkoutExercise(input, splitChangeDeps());
}

export async function removeWorkoutExercise(input: unknown): Promise<Change> {
  return split.removeWorkoutExercise(input, splitChangeDeps());
}

export async function setSplitDay(input: unknown): Promise<Change> {
  return split.setSplitDay(input, splitChangeDeps());
}

export async function logSet(input: unknown): Promise<Change> {
  return log.logSet(input, logChangeDeps());
}

export async function deleteSet(input: unknown): Promise<Change> {
  return log.deleteSet(input, logChangeDeps());
}

export async function startWorkout(input: unknown): Promise<Change> {
  return log.startWorkout(input, logChangeDeps());
}

export async function finishSession(input: unknown): Promise<Change> {
  return log.finishSession(input, logChangeDeps());
}

export async function reopenSession(input: unknown): Promise<Change> {
  return log.reopenSession(input, logChangeDeps());
}

export async function discardSession(input: unknown): Promise<Change> {
  return log.discardSession(input, logChangeDeps());
}

export async function skipDay(input: unknown): Promise<Change> {
  return log.skipDay(input, logChangeDeps());
}
