import { DAY_MS, MINUTE_MS, OWNER_TIME_ZONE, istDay, istDayAt, shiftDay } from "@/lib/date";
import { timeOfDay } from "@/lib/planner/format";
import { isDeadline, isEvent, KIND_LABELS, type CourseColour, type TaskKind, type TaskStatus } from "@/lib/planner/model";

/*
 * The Kernel calendar's rules (Planner part 3, round 1), free of Google's
 * API so they're tested on their own: which tasks become events, what each
 * looks like, and who wins when both sides change. Google owns when and
 * whether (move or delete an event there); Kernel owns what (title, course,
 * kind, notes, done). When both change the same thing, the later change
 * wins, and a tie goes to Kernel.
 */

export interface SyncTask {
  id: string;
  courseId: string | null;
  kind: TaskKind;
  title: string;
  dueAt: number | null;
  dueAllDay: boolean;
  estimateMinutes: number | null;
  status: TaskStatus;
  deletedAt: number | null;
  updatedAt: number;
  notes: string | null;
  /** A quiz's or exam's room: the event's location. */
  room: string | null;
}

export type EventTime = { kind: "timed"; start: number; end: number } | { kind: "allDay"; day: string };

/** Only open tasks due from this long ago go on the calendar. */
export const SYNC_WINDOW_DAYS = 30;
const MARKER_MINUTES = 15;
const EVENT_MINUTES = 60;
const KERNEL_TASKS = "https://kernel-asish.vercel.app/tasks";

/** Open deadlines (timed or all-day) and timed to-dos, due from 30 days ago. */
export function wantsEvent(task: SyncTask, now: number): boolean {
  if (task.deletedAt !== null || task.status === "done" || task.dueAt === null) return false;
  if (task.dueAt < now - SYNC_WINDOW_DAYS * DAY_MS) return false;
  return isDeadline(task.kind) || !task.dueAllDay;
}

/**
 * A quiz or exam happens at its time: it starts then, for its estimate or an
 * hour. Anything else is due by its time: a 15-minute block ending then. A
 * whole-day task is an all-day event.
 */
export function eventTimeOf(task: SyncTask & { dueAt: number }): EventTime {
  if (task.dueAllDay) return { kind: "allDay", day: istDay(task.dueAt) };
  if (isEvent(task.kind)) return { kind: "timed", start: task.dueAt, end: task.dueAt + (task.estimateMinutes ?? EVENT_MINUTES) * MINUTE_MS };
  return { kind: "timed", start: task.dueAt - MARKER_MINUTES * MINUTE_MS, end: task.dueAt };
}

/** Google's event colours nearest the Planner's eight. */
const COLOR_IDS: Readonly<Record<CourseColour, string>> = {
  blue: "7",
  orange: "6",
  teal: "2",
  yellow: "5",
  pink: "4",
  green: "10",
  violet: "1",
  red: "11",
};

/** "2027-01-08T23:59:00+05:30": India time, as Google Calendar takes it. */
export function istDateTime(at: number): string {
  return `${istDay(at)}T${timeOfDay(at)}:00+05:30`;
}

function whenLine(task: SyncTask & { dueAt: number }): string {
  const label = isDeadline(task.kind) ? KIND_LABELS[task.kind] : "";
  if (task.dueAllDay) return `${label || "Due"} ${label ? "due " : ""}by the end of the day.`.replace(/\s+/g, " ");
  if (isEvent(task.kind)) return `${label} at ${timeOfDay(task.dueAt)}.`;
  return label ? `${label} due ${timeOfDay(task.dueAt)}.` : `Due ${timeOfDay(task.dueAt)}.`;
}

/** The event Kernel writes for a task: its course, India time, the course's colour, and the task's id, privately. */
export function eventBody(task: SyncTask & { dueAt: number }, course: { shortName: string; colour: CourseColour } | null) {
  const time = eventTimeOf(task);
  const link = task.notes?.startsWith("https://") ? `\n${task.notes.split(/\s/)[0]}` : "";
  return {
    summary: course ? `${course.shortName} · ${task.title}` : task.title,
    description: `${whenLine(task)}${link}\n\nKernel keeps this event: move or delete it here, change anything else in Kernel (${KERNEL_TASKS}).`,
    start: time.kind === "allDay" ? { date: time.day } : { dateTime: istDateTime(time.start), timeZone: OWNER_TIME_ZONE },
    end: time.kind === "allDay" ? { date: shiftDay(time.day, 1) } : { dateTime: istDateTime(time.end), timeZone: OWNER_TIME_ZONE },
    ...(course ? { colorId: COLOR_IDS[course.colour] } : {}),
    // A quiz's or exam's location is its room, Kernel's: cleared with it. Anything else's is yours in Google.
    ...(isEvent(task.kind) ? { location: task.room ?? "" } : {}),
    // A quiz or exam takes your time; a due-by marker doesn't.
    transparency: time.kind === "timed" && isEvent(task.kind) ? "opaque" : "transparent",
    extendedProperties: { private: { kernelTaskId: task.id } },
  };
}

interface EventEnds {
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

/** An event's time as Google holds it; null when it's neither timed nor all-day. */
export function timeFromEvent(event: EventEnds): EventTime | null {
  if (event.start?.date) return { kind: "allDay", day: event.start.date };
  const start = event.start?.dateTime ? Date.parse(event.start.dateTime) : NaN;
  const end = event.end?.dateTime ? Date.parse(event.end.dateTime) : NaN;
  return Number.isFinite(start) && Number.isFinite(end) ? { kind: "timed", start, end } : null;
}

function sameTime(a: EventTime, b: EventTime): boolean {
  if (a.kind === "allDay" || b.kind === "allDay") return a.kind === b.kind && a.kind === "allDay" && b.kind === "allDay" && a.day === b.day;
  return a.start === b.start && a.end === b.end;
}

/** The due time a moved event means: a quiz's or exam's start, anything else's end, or an all-day event's day. */
function dueFrom(kind: TaskKind, time: EventTime): { dueAt: number; allDay: boolean } {
  if (time.kind === "allDay") return { dueAt: istDayAt(time.day, 23, 59), allDay: true };
  return { dueAt: isEvent(kind) ? time.start : time.end, allDay: false };
}

/** A task's event, and how both looked at the last sync. */
export interface Mapping {
  taskId: string;
  eventId: string;
  etag: string | null;
  time: EventTime;
  /** The task's updatedAt at the last sync. */
  taskSyncedAt: number;
  /** The event's updated time at the last sync. */
  eventUpdatedAt: number;
}

export interface EventSeen {
  id: string;
  updated: number | null;
  time: EventTime | null;
}

/** What Google says of the event since the last sync. */
export type GoogleSide = { kind: "unchanged" } | { kind: "deleted"; at: number | null } | { kind: "changed"; event: EventSeen };

export type SyncAction =
  | { do: "nothing" }
  | { do: "insert" }
  | { do: "update" }
  | { do: "deleteEvent" }
  | { do: "forget" }
  | { do: "recreate" }
  | { do: "deleteTask" }
  | { do: "moveTask"; dueAt: number; allDay: boolean }
  | { do: "restoreTask"; dueAt: number; allDay: boolean };

interface ResolveInput {
  task: SyncTask | null;
  mapping: Mapping | null;
  google: GoogleSide;
  now: number;
}

/** What one task and its event need, given what changed on each side since the last sync. */
export function resolve({ task, mapping, google, now }: ResolveInput): SyncAction {
  const want = task !== null && wantsEvent(task, now);
  if (!mapping) return want ? { do: "insert" } : { do: "nothing" };
  const kernelChanged = task !== null && task.updatedAt > mapping.taskSyncedAt;

  if (google.kind === "deleted") {
    if (!want) return { do: "forget" };
    // The later change wins: an edit in Kernel after the delete brings the event back.
    return kernelChanged && task.updatedAt > (google.at ?? now) ? { do: "recreate" } : { do: "deleteTask" };
  }

  const event = google.kind === "changed" ? google.event : null;
  const moved = event?.time ? !sameTime(event.time, mapping.time) : false;
  const googleAt = event?.updated ?? now;
  if (!want || task.dueAt === null) {
    // Moved in Google after a delete in Kernel: the later change wins, and the task comes back.
    if (task?.deletedAt != null && moved && event?.time && googleAt > task.updatedAt) return { do: "restoreTask", ...dueFrom(task.kind, event.time) };
    return { do: "deleteEvent" };
  }
  if (moved && event?.time) {
    const kernelMoved = kernelChanged && !sameTime(eventTimeOf({ ...task, dueAt: task.dueAt }), mapping.time);
    if (kernelMoved && task.updatedAt >= googleAt) return { do: "update" };
    return { do: "moveTask", ...dueFrom(task.kind, event.time) };
  }
  // Kernel changed something, or Google changed what Kernel owns (a title): Kernel's version goes out.
  return kernelChanged || event ? { do: "update" } : { do: "nothing" };
}
