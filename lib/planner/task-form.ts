import { istDay } from "@/lib/date";
import { findEstimate, formatEstimate, MAX_ESTIMATE_MINUTES } from "./estimate";
import { timeOfDay } from "./format";
import { examPartOf } from "./kinds";
import { isDeadline, isEvent, type ExamPart, type Task, type TaskKind, type TaskSource, type TaskStatus } from "./model";
import type { Draft, Missing } from "./quick-add";

/** A task as its form holds it: text throughout, empty for none. Day and time are India time. */
export interface TaskFormValues {
  courseId: string;
  kind: TaskKind;
  title: string;
  /** "YYYY-MM-DD", as a date input gives it. */
  day: string;
  /** "HH:MM", or empty for the whole day. */
  time: string;
  /** "2h", "1 h 30 min", "45 min". */
  estimate: string;
  status: TaskStatus;
  notes: string;
  /** An exam's part, or empty for none. */
  examPart: ExamPart | "";
  /** A quiz's or exam's room and syllabus; empty for none. */
  room: string;
  syllabus: string;
}

export const EMPTY_TASK_VALUES: TaskFormValues = {
  courseId: "",
  kind: "task",
  title: "",
  day: "",
  time: "",
  estimate: "",
  status: "todo",
  notes: "",
  examPart: "",
  room: "",
  syllabus: "",
};

function dueValues(at: number | null, allDay: boolean): Pick<TaskFormValues, "day" | "time"> {
  return at === null ? { day: "", time: "" } : { day: istDay(at), time: allDay ? "" : timeOfDay(at) };
}

export function valuesFromTask(task: Task): TaskFormValues {
  return {
    courseId: task.courseId ?? "",
    kind: task.kind,
    title: task.title,
    ...dueValues(task.dueAt, task.dueAllDay),
    estimate: task.estimateMinutes === null ? "" : formatEstimate(task.estimateMinutes),
    status: task.status,
    notes: task.notes ?? "",
    examPart: task.examPart ?? "",
    room: task.room ?? "",
    syllabus: task.syllabus ?? "",
  };
}

export function valuesFromDraft(draft: Draft): TaskFormValues {
  return {
    ...EMPTY_TASK_VALUES,
    courseId: draft.courseId ?? "",
    kind: draft.kind,
    title: draft.title,
    ...dueValues(draft.due?.at ?? null, draft.due?.allDay ?? false),
    estimate: draft.estimateMinutes === null ? "" : formatEstimate(draft.estimateMinutes),
    // "Prob midsem 24 feb 9am" keeps "Midsem" as its title: the part comes from it.
    examPart: examPartOf(draft.kind, draft.title) ?? "",
  };
}

/**
 * An estimate field's minutes: null when it's empty, undefined when it can't
 * be read. A bare number is minutes; otherwise the whole field must be one
 * estimate ("2h", "1 h 30 min").
 */
export function estimateMinutesFrom(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (/^\d{1,5}$/.test(trimmed)) {
    const minutes = Number(trimmed);
    return minutes >= 1 && minutes <= MAX_ESTIMATE_MINUTES ? minutes : undefined;
  }
  const found = findEstimate(trimmed);
  return found && found.index === 0 && found.length === trimmed.length ? found.minutes : undefined;
}

/** What the form still needs before it can be saved, as quick add's missingFor reads a draft. */
export function missingIn(values: TaskFormValues): Missing[] {
  const deadline = isDeadline(values.kind);
  return [
    ...(values.title.trim() === "" ? (["title"] as const) : []),
    ...(deadline && values.courseId === "" ? (["course"] as const) : []),
    ...(deadline && values.day === "" ? (["due"] as const) : []),
  ];
}

export type TaskInputResult =
  | {
      ok: true;
      input: {
        id: string | null;
        courseId: string | null;
        kind: TaskKind;
        title: string;
        due: { day: string; time: string | null } | null;
        estimateMinutes: number | null;
        status: TaskStatus;
        notes: string | null;
        source: TaskSource;
        examPart: ExamPart | null;
        room: string | null;
        syllabus: string | null;
      };
    }
  | { ok: false; error: string };

/** The form as saveTask's input, or why it can't be one yet. saveTask checks the rest. */
export function taskInputFrom(values: TaskFormValues, id: string | null, source: TaskSource): TaskInputResult {
  const estimateMinutes = estimateMinutesFrom(values.estimate);
  if (estimateMinutes === undefined) return { ok: false, error: "Write an estimate like 2h, 1h 30m or 45 min." };
  if (values.day === "" && values.time !== "") return { ok: false, error: "Give the due date too, or clear the time." };
  return {
    ok: true,
    input: {
      id,
      courseId: values.courseId === "" ? null : values.courseId,
      kind: values.kind,
      title: values.title,
      due: values.day === "" ? null : { day: values.day, time: values.time === "" ? null : values.time },
      estimateMinutes,
      status: values.status,
      notes: values.notes.trim() === "" ? null : values.notes,
      source,
      // Only an exam has a part, and only a quiz or exam a room and syllabus: the form may hold ones left from another kind.
      examPart: values.kind === "exam" && values.examPart !== "" ? values.examPart : null,
      room: isEvent(values.kind) ? orNull(values.room) : null,
      syllabus: isEvent(values.kind) ? orNull(values.syllabus) : null,
    },
  };
}

const orNull = (text: string) => (text.trim() === "" ? null : text.trim());
