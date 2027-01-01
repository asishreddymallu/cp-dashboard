import "server-only";
import { z } from "zod";
import { courseCodesIn, suggestedCourseName, termOf, type Decision } from "./classroom-rules";
import type { KernelCourse, SyncStore } from "./sync-store";

/*
 * What the settings page shows of the Classroom import and the calendar sync
 * (Planner part 3, round 1): each Classroom course and why it's in or out,
 * and what the last runs did. Read with the secret key, for the owner only.
 */

export interface ClassroomCourseView {
  classroomId: string;
  name: string;
  section: string | null;
  decision: Decision;
  importing: boolean;
  /** Why, in words: "This semester: made in Classroom on 28 Dec 2026". */
  reason: string;
  linked: KernelCourse | null;
  /** A course code in its name, to fill in "Add as a course". */
  suggestedCode: string | null;
  /** Its name without codes, months or years, to fill in "Add as a course": "Probability". */
  suggestedName: string;
}

const importSchema = z.object({
  courses: z.number(),
  importing: z.number(),
  created: z.number(),
  updated: z.number(),
  waiting: z.number(),
  errors: z.array(z.string()),
});
const syncSchema = z.object({
  pushed: z.number(),
  pulled: z.number(),
  removed: z.number(),
  conflicts: z.number(),
  errors: z.array(z.string()),
  contests: z
    .object({ pushed: z.number(), removed: z.number(), skipped: z.number(), errors: z.array(z.string()) })
    .optional(),
});

export type ImportRun = z.infer<typeof importSchema>;
export type SyncRun = z.infer<typeof syncSchema>;

export interface SyncStatus {
  error: string | null;
  courses: ClassroomCourseView[];
  /** Active Kernel courses, to link a Classroom course to. */
  kernelCourses: KernelCourse[];
  lastImportAt: number | null;
  lastImport: ImportRun | null;
  lastSyncAt: number | null;
  lastSync: SyncRun | null;
}

const EMPTY: Omit<SyncStatus, "error"> = { courses: [], kernelCourses: [], lastImportAt: null, lastImport: null, lastSyncAt: null, lastSync: null };

export async function readSyncStatus({ isOwner, syncStore }: { isOwner: () => Promise<boolean>; syncStore: SyncStore }): Promise<SyncStatus> {
  if (!(await isOwner())) return { ...EMPTY, error: "Sign in as the owner first." };
  const [courses, kernel, runs] = await Promise.all([syncStore.classroomCourses(), syncStore.kernelCourses(), syncStore.lastRuns()]);
  const failed = [courses, kernel, runs].find((read) => !read.ok);
  if (failed && !failed.ok) return { ...EMPTY, error: failed.error };
  if (!courses.ok || !kernel.ok || !runs.ok) return { ...EMPTY, error: "Couldn't read the sync." };

  const byId = new Map(kernel.value.map((course) => [course.id, course]));
  const lastImport = importSchema.safeParse(runs.value.lastImport);
  const lastSync = syncSchema.safeParse(runs.value.lastSync);
  return {
    error: null,
    courses: courses.value.map((course) => {
      const verdict = termOf(course, course.decision);
      return {
        classroomId: course.classroomId,
        name: course.name,
        section: course.section,
        decision: course.decision,
        importing: verdict.importing,
        reason: verdict.reason,
        linked: course.courseId ? (byId.get(course.courseId) ?? null) : null,
        suggestedCode: courseCodesIn(course.name, course.section ?? "")[0] ?? null,
        suggestedName: suggestedCourseName(course.name),
      };
    }),
    kernelCourses: kernel.value.filter((course) => course.archivedAt === null),
    lastImportAt: runs.value.lastImportAt,
    lastImport: lastImport.success ? lastImport.data : null,
    lastSyncAt: runs.value.lastSyncAt,
    lastSync: lastSync.success ? lastSync.data : null,
  };
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "3 Classroom courses, 2 this semester: 1 new deadline, 0 updated, 1 waiting for a Kernel course." */
export function importLine(run: ImportRun): string {
  return `${plural(run.courses, "Classroom course")}, ${run.importing} this semester: ${plural(run.created, "new deadline")}, ${run.updated} updated, ${run.waiting} waiting for a Kernel course.`;
}

/**
 * "3 sent to Google, 1 taken from Google, 0 taken off the calendar, 1 change
 * on both sides settled. Codeforces rounds: 2 sent, 0 taken off, 1 skipped
 * after a delete in Google."
 */
export function syncLine(run: SyncRun): string {
  const tasks = `${run.pushed} sent to Google, ${run.pulled} taken from Google, ${run.removed} taken off the calendar, ${plural(run.conflicts, "change")} on both sides settled.`;
  if (!run.contests) return tasks;
  const { pushed, removed, skipped } = run.contests;
  return `${tasks} Codeforces rounds: ${pushed} sent, ${removed} taken off, ${skipped} skipped after a delete in Google.`;
}
