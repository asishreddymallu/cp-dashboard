import "server-only";
import type { PlannerWrites } from "@/lib/planner/store";
import type { Api } from "./api";
import { listCourses, listCoursework, type ClassroomCourse } from "./classroom";
import { matchCourse, planWork, termOf, type Coursework, type WorkPlan } from "./classroom-rules";
import type { ClassroomCourseRow, SyncStore, WorkRow } from "./sync-store";

/*
 * The Classroom import (Planner part 3, round 1): this semester's courses,
 * linked to Kernel courses by code, and their coursework as deadlines, each
 * coursework id once. The rules are classroom-rules.ts; this runs them.
 */

export interface ImportSummary {
  /** Active Classroom courses listed. */
  courses: number;
  /** Of them, this semester's (or included by you). */
  importing: number;
  created: number;
  updated: number;
  /** Coursework waiting for its course to have a Kernel course. */
  waiting: number;
  /** A course whose coursework Classroom wouldn't give, in Kernel's words. */
  errors: string[];
}

interface ImportDeps {
  api: Api;
  store: SyncStore;
  writes: PlannerWrites;
  now: number;
}

type Counts = Pick<ImportSummary, "created" | "updated" | "waiting" | "errors">;

export async function importClassroom(deps: ImportDeps): Promise<{ ok: true; summary: ImportSummary } | { ok: false; error: string }> {
  const { api, store, now } = deps;
  const listed = await listCourses(api);
  if (!listed.ok) return { ok: false, error: `Listing your Classroom courses: ${listed.sorted.summary}` };
  const [known, kernel] = await Promise.all([store.classroomCourses(), store.kernelCourses()]);
  if (!known.ok) return { ok: false, error: known.error };
  if (!kernel.ok) return { ok: false, error: kernel.error };

  const saved = await store.saveSeenCourses(
    listed.value.map((course) => ({ classroomId: course.id, name: course.name, section: course.section, createdAt: course.createdAt })),
    new Date(now),
  );
  if (!saved.ok) return { ok: false, error: saved.error };

  const byId = new Map(known.value.map((row) => [row.classroomId, row]));
  const summary: ImportSummary = { courses: listed.value.length, importing: 0, created: 0, updated: 0, waiting: 0, errors: [] };
  for (const course of listed.value) {
    const row = byId.get(course.id);
    const decision = row?.decision ?? "auto";
    if (!termOf({ name: course.name, section: course.section, createdAt: course.createdAt }, decision).importing) continue;
    summary.importing += 1;
    const courseId = await linkedCourse(store, course, row, kernel.value);
    const counts = await importCourse(deps, course, courseId);
    if ("error" in counts) summary.errors.push(`${course.name}: ${counts.error}`);
    else {
      summary.created += counts.created;
      summary.updated += counts.updated;
      summary.waiting += counts.waiting;
      summary.errors.push(...counts.errors.map((error) => `${course.name}: ${error}`));
    }
  }
  await store.saveImport(new Date(now), summary);
  return { ok: true, summary };
}

/** The Kernel course a Classroom course goes to: linked before, or matched now by its code. */
async function linkedCourse(
  store: SyncStore,
  course: ClassroomCourse,
  row: ClassroomCourseRow | undefined,
  kernel: Parameters<typeof matchCourse>[1],
): Promise<string | null> {
  if (row?.courseId) return row.courseId;
  const matched = matchCourse([course.name, course.section ?? "", course.heading ?? ""], kernel);
  if (matched) await store.linkCourse(course.id, matched);
  return matched;
}

async function importCourse(deps: ImportDeps, course: ClassroomCourse, courseId: string | null): Promise<Counts | { error: string }> {
  const { api, store, writes, now } = deps;
  const [listed, records] = await Promise.all([listCoursework(api, course.id), store.work(course.id)]);
  if (!listed.ok) return { error: listed.sorted.summary };
  if (!records.ok) return { error: records.error };
  const byWork = new Map(records.value.map((record) => [record.courseworkId, record]));
  const taskIds = records.value.flatMap((record) => (record.taskId ? [record.taskId] : []));
  const tasks = await store.taskStates(taskIds);
  if (!tasks.ok) return { error: tasks.error };
  const byTask = new Map(tasks.value.map((task) => [task.id, task]));

  const counts: Counts = { created: 0, updated: 0, waiting: 0, errors: [] };
  const rows: WorkRow[] = [];
  for (const work of listed.value) {
    const record = byWork.get(work.id) ?? null;
    const task = record?.taskId ? (byTask.get(record.taskId) ?? null) : null;
    const plan = planWork({ work, record, task, courseId, now });
    const applied = await apply(writes, plan, record?.taskId ?? null, now);
    if ("error" in applied) {
      // Not remembered, so the next import tries again; said, so it isn't missed.
      counts.errors.push(`${work.title}: ${applied.error}`);
      continue;
    }
    if (applied.taskId === undefined) continue;
    const taskId = applied.taskId;
    if (plan.action === "create") counts.created += 1;
    if (plan.action === "update") counts.updated += 1;
    if (plan.action === "wait") counts.waiting += 1;
    const row = recordOf(course.id, work, plan, record, taskId, now);
    if (row) rows.push(row);
  }
  const saved = await store.saveWork(rows, new Date(now));
  return saved.ok ? counts : { error: saved.error };
}

/** Writes the plan's task: the task id to remember (undefined: nothing to remember), or why it couldn't. */
async function apply(
  writes: PlannerWrites,
  plan: WorkPlan,
  taskId: string | null,
  now: number,
): Promise<{ taskId: string | null | undefined } | { error: string }> {
  if (plan.action === "skip") return { taskId: undefined };
  if (plan.action === "create") {
    const written = await writes.insertTask(plan.task);
    return written.ok ? { taskId: written.id } : { error: written.error };
  }
  if (plan.action === "update") {
    const written = await writes.updateTask(plan.taskId, { ...plan.changes, updated_at: new Date(now).toISOString() });
    return written.ok ? { taskId: plan.taskId } : { error: written.error };
  }
  return { taskId: plan.action === "wait" ? null : taskId };
}

/** What to remember of the coursework now: Classroom's latest, so only its later changes count. */
function recordOf(
  classroomId: string,
  work: Coursework,
  plan: WorkPlan,
  record: WorkRow | null,
  taskId: string | null,
  now: number,
): WorkRow | null {
  const due = work.due ?? (record ? { at: record.dueAt, allDay: record.dueAllDay } : null);
  if (!due) return null;
  const doneByClassroom = plan.action === "create" || plan.action === "update" ? plan.doneByClassroom : (record?.doneByClassroom ?? false);
  return {
    courseworkId: work.id,
    classroomId,
    taskId,
    title: work.title,
    dueAt: due.at,
    dueAllDay: due.allDay,
    submissionState: work.submissionState,
    doneByClassroom,
    link: work.link,
    taskCreatedAt: plan.action === "create" ? now : (record?.taskCreatedAt ?? null),
  };
}
