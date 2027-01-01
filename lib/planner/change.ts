import { z } from "zod";
import { istDayAt } from "@/lib/date";
import { MAX_ESTIMATE_MINUTES } from "./estimate";
import { isDateWord, isKindKeyword } from "./kinds";
import { COURSE_COLOURS, EXAM_PARTS, TASK_KINDS, TASK_SOURCES, TASK_STATUSES, isDeadline, isEvent } from "./model";
import { NOT_THERE, type PlannerWrites, type Written } from "./store";

/** Every change answers with the row's id, or a reason fit to show beside the button. */
export type PlannerChange = { ok: true; id: string } | { ok: false; error: string };

export interface ChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: PlannerWrites;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to change your planner.";
const NOT_A_COURSE = "That isn't a course here.";
const NOT_A_TASK = "That isn't a task here.";
const NOT_A_DATE = "That isn't a date.";

/** Text from a form: trimmed, and empty as none. */
const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .nullable()
    .transform((value) => (value === null || value === "" ? null : value));

const courseInput = z
  .object({
    id: z.uuid({ error: NOT_A_COURSE }).nullable(),
    code: z
      .string()
      .transform((value) => value.replace(/\s+/g, "").toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9]{2,12}$/, { error: "A course code is 2 to 12 letters and digits, like CS2233." })),
    name: z.string().trim().min(1, { error: "Give the course a name." }).max(120, { error: "A course name is at most 120 characters." }),
    shortName: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9]{0,7}$/, {
        error: "A short name is a letter and up to 7 more letters or digits, like DS.",
      })
      .refine((value) => !isKindKeyword(value), {
        error: (issue) => `"${String(issue.input)}" is a word quick add reads as a kind. Pick another short name.`,
      })
      .refine((value) => !isDateWord(value), {
        error: (issue) => `"${String(issue.input)}" is a word quick add reads as a date. Pick another short name.`,
      }),
    credits: z
      .number({ error: "Credits are a number from 0 to 20." })
      .min(0, { error: "Credits are a number from 0 to 20." })
      .max(20, { error: "Credits are a number from 0 to 20." })
      .nullable(),
    professor: optionalText(120, "A professor's name is at most 120 characters."),
    colour: z.enum(COURSE_COLOURS, { error: "Pick one of the course colours." }),
    slot: optionalText(4, "A slot is up to 4 letters or digits, like A or P1.")
      .transform((value) => value?.toUpperCase() ?? null)
      .refine((value) => value === null || /^[A-Z0-9]{1,4}$/.test(value), {
        error: "A slot is up to 4 letters or digits, like A or P1.",
      }),
    segmentFrom: z.number().int().min(1, { error: "Segments are 1 to 6." }).max(6, { error: "Segments are 1 to 6." }).nullable(),
    segmentTo: z.number().int().min(1, { error: "Segments are 1 to 6." }).max(6, { error: "Segments are 1 to 6." }).nullable(),
    room: optionalText(40, "A room is at most 40 characters."),
  })
  .superRefine((course, context) => {
    if ((course.segmentFrom === null) !== (course.segmentTo === null)) {
      context.addIssue({ code: "custom", message: "Give both the first and the last segment, or neither." });
    } else if (course.segmentFrom !== null && course.segmentTo !== null && course.segmentFrom > course.segmentTo) {
      context.addIssue({ code: "custom", message: "The first segment can't come after the last." });
    }
  });

const isRealDay = (day: string) => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().startsWith(day);
};

const taskInput = z
  .object({
    id: z.uuid({ error: NOT_A_TASK }).nullable(),
    courseId: z.uuid({ error: NOT_A_COURSE }).nullable(),
    kind: z.enum(TASK_KINDS, { error: "That isn't a kind of task." }),
    title: z.string().trim().min(1, { error: "Give it a title." }).max(200, { error: "A title is at most 200 characters." }),
    // A day and a time in India; no time means the whole day, due 23:59.
    due: z
      .object({
        day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: NOT_A_DATE }).refine(isRealDay, { error: NOT_A_DATE }),
        time: z
          .string()
          .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { error: "A time is hours and minutes, like 23:59." })
          .nullable(),
      })
      .nullable(),
    estimateMinutes: z
      .number()
      .int({ error: "An estimate is 1 minute to a week." })
      .min(1, { error: "An estimate is 1 minute to a week." })
      .max(MAX_ESTIMATE_MINUTES, { error: "An estimate is 1 minute to a week." })
      .nullable(),
    status: z.enum(TASK_STATUSES, { error: "That isn't a status." }),
    notes: optionalText(5000, "Notes are at most 5,000 characters."),
    source: z.enum(TASK_SOURCES, { error: "That isn't where a task comes from." }),
    // A quiz's or exam's: left out, they're none.
    examPart: z.enum(EXAM_PARTS, { error: "That isn't a part of the exams." }).nullable().optional(),
    room: optionalText(40, "A room is at most 40 characters.").optional(),
    syllabus: optionalText(2000, "A syllabus is at most 2,000 characters.").optional(),
  })
  .superRefine((task, context) => {
    if (!isDeadline(task.kind)) return;
    if (task.courseId === null) context.addIssue({ code: "custom", message: "A deadline needs a course." });
    if (task.due === null) context.addIssue({ code: "custom", message: "A deadline needs a due date." });
  });

const courseArchive = z.object({ id: z.uuid({ error: NOT_A_COURSE }), archived: z.boolean() });
const taskStatus = z.object({ id: z.uuid({ error: NOT_A_TASK }), status: z.enum(TASK_STATUSES, { error: "That isn't a status." }) });
const taskId = z.object({ id: z.uuid({ error: NOT_A_TASK }) });

/** Adds a course, or edits one when it has an id. */
export async function saveCourse(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = courseInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...course } = parsed.data;
  const row = {
    code: course.code,
    name: course.name,
    short_name: course.shortName,
    credits: course.credits,
    professor: course.professor,
    colour: course.colour,
    slot: course.slot,
    segment_from: course.segmentFrom,
    segment_to: course.segmentTo,
    room: course.room,
  };
  const written =
    id === null
      ? await deps.writes.insertCourse(row)
      : await deps.writes.updateCourse(id, { ...row, updated_at: deps.now().toISOString() });
  return settle(written, (constraint) =>
    constraint === "pl_courses_short_name_active"
      ? `Another active course already has the short name ${course.shortName}.`
      : constraint === "pl_courses_code_key"
        ? `There's already a course with the code ${course.code}.`
        : null,
  );
}

/** Archives a course (out of quick add and the pickers; its tasks keep it), or brings it back. */
export async function setCourseArchived(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = courseArchive.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const now = deps.now().toISOString();
  const written = await deps.writes.updateCourse(parsed.data.id, {
    archived_at: parsed.data.archived ? now : null,
    updated_at: now,
  });
  return settle(written, (constraint) =>
    constraint === "pl_courses_short_name_active"
      ? "Another active course has this course's short name. Rename one of them first."
      : null,
  );
}

/** Adds a task, or edits one when it has an id. Saved as done, it's done now. */
export async function saveTask(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = taskInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, due, source, examPart, room, syllabus, ...task } = parsed.data;
  const now = deps.now().toISOString();
  // Only an exam has a part, and only a quiz or exam a room and syllabus (the database holds to it too).
  const exam = {
    exam_part: task.kind === "exam" ? (examPart ?? null) : null,
    room: isEvent(task.kind) ? (room ?? null) : null,
    syllabus: isEvent(task.kind) ? (syllabus ?? null) : null,
  };
  const changes = {
    course_id: task.courseId,
    kind: task.kind,
    title: task.title,
    due_at: due === null ? null : new Date(dueAt(due)).toISOString(),
    due_all_day: due !== null && due.time === null,
    estimate_minutes: task.estimateMinutes,
    status: task.status,
    done_at: task.status === "done" ? now : null,
    notes: task.notes,
    ...exam,
  };
  const written =
    id === null
      ? await deps.writes.insertTask({ ...changes, source })
      : await deps.writes.updateTask(id, { ...changes, updated_at: now });
  return settle(written, (constraint) =>
    constraint === "pl_tasks_course_id_fkey" ? "That course isn't there any more: reload the page." : null,
  );
}

/** To do, doing, or done (now). */
export async function setTaskStatus(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = taskStatus.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const now = deps.now().toISOString();
  const { id, status } = parsed.data;
  return settle(await deps.writes.updateTask(id, { status, done_at: status === "done" ? now : null, updated_at: now }));
}

/** Deletes a task, kept so Undo can bring it back. */
export async function deleteTask(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  return markDeleted(input, deps, true);
}

/** Undo after Delete. */
export async function restoreTask(input: unknown, deps: ChangeDeps): Promise<PlannerChange> {
  return markDeleted(input, deps, false);
}

async function markDeleted(input: unknown, deps: ChangeDeps, deleted: boolean): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = taskId.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const now = deps.now().toISOString();
  return settle(await deps.writes.updateTask(parsed.data.id, { deleted_at: deleted ? now : null, updated_at: now }));
}

/** When `due` is, in India time: its time, or 23:59 for a whole day. */
function dueAt(due: { day: string; time: string | null }): number {
  if (due.time === null) return istDayAt(due.day, 23, 59);
  const [hours = 0, minutes = 0] = due.time.split(":").map(Number);
  return istDayAt(due.day, hours, minutes);
}

function invalid(error: z.ZodError): PlannerChange {
  return { ok: false, error: error.issues[0]?.message ?? "That isn't something the planner can save." };
}

/** The write's answer, with a clash the database caught put in words when `explain` knows it. */
function settle(written: Written, explain: (constraint: string) => string | null = () => null): PlannerChange {
  if (written.ok) return written;
  console.error("[planner] write failed:", written.error);
  if (written.error === NOT_THERE) return { ok: false, error: NOT_THERE };
  const known = written.constraint === null ? null : explain(written.constraint);
  return { ok: false, error: known ?? `Couldn't save it: ${written.error}` };
}
