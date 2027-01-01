import { describe, expect, test } from "vitest";
import { eventBody, eventTimeOf, resolve, timeFromEvent, wantsEvent, type Mapping, type SyncTask } from "./calendar-rules";

const NOW = Date.parse("2027-01-05T10:00:00+05:30");
const at = (iso: string) => Date.parse(iso);
const DUE = at("2027-01-08T23:59:00+05:30");

const task = (fields: Partial<SyncTask> = {}): SyncTask => ({
  id: "t1",
  courseId: "ds",
  kind: "assignment",
  title: "Assignment 3",
  dueAt: DUE,
  dueAllDay: false,
  estimateMinutes: null,
  status: "todo",
  deletedAt: null,
  updatedAt: at("2027-01-05T09:00:00+05:30"),
  notes: null,
  room: null,
  ...fields,
});
/** A task that has a due time, as eventTimeOf and eventBody take. */
const dated = (fields: Partial<SyncTask> = {}) => task(fields) as SyncTask & { dueAt: number };

describe("eventBody: a quiz's or exam's room", () => {
  test("is a quiz's or exam's location, cleared when the room is; anything else's is left to you", () => {
    expect(eventBody(dated({ kind: "exam", title: "Midsem", room: "LHC 1" }), null)).toMatchObject({ location: "LHC 1" });
    expect(eventBody(dated({ kind: "exam", title: "Midsem" }), null)).toMatchObject({ location: "" });
    expect(eventBody(dated({ kind: "assignment" }), null)).not.toHaveProperty("location");
  });
});

describe("wantsEvent: which tasks go on the Kernel calendar", () => {
  test("open deadlines, timed or all-day, and timed to-dos, due from 30 days ago", () => {
    expect(wantsEvent(task(), NOW)).toBe(true);
    expect(wantsEvent(task({ dueAllDay: true }), NOW)).toBe(true);
    expect(wantsEvent(task({ kind: "task" }), NOW)).toBe(true);
    expect(wantsEvent(task({ dueAt: at("2026-12-10T10:00:00+05:30") }), NOW)).toBe(true);
  });

  test.each([
    ["a to-do due on a day only", { kind: "task" as const, dueAllDay: true }],
    ["a task with no due date", { dueAt: null }],
    ["a done task", { status: "done" as const }],
    ["a deleted task", { deletedAt: NOW }],
    ["a task due over 30 days ago", { dueAt: at("2026-12-01T10:00:00+05:30") }],
  ])("not %s", (_, fields) => {
    expect(wantsEvent(task(fields), NOW)).toBe(false);
  });
});

describe("eventTimeOf and eventBody: how a task looks in Google", () => {
  test("a deadline is a 15-minute block ending at its due time", () => {
    expect(eventTimeOf(dated())).toEqual({ kind: "timed", start: DUE - 15 * 60_000, end: DUE });
  });

  test("a quiz or exam starts at its time and lasts its estimate, or an hour", () => {
    const quiz = at("2027-01-05T09:00:00+05:30");
    expect(eventTimeOf(dated({ kind: "quiz", dueAt: quiz }))).toEqual({ kind: "timed", start: quiz, end: quiz + 60 * 60_000 });
    expect(eventTimeOf(dated({ kind: "exam", dueAt: quiz, estimateMinutes: 180 }))).toEqual({ kind: "timed", start: quiz, end: quiz + 180 * 60_000 });
  });

  test("a whole-day task is an all-day event that day", () => {
    expect(eventTimeOf(dated({ dueAllDay: true }))).toEqual({ kind: "allDay", day: "2027-01-08" });
  });

  test("carries the course, India time, the course's colour, and the task's id, privately", () => {
    const body = eventBody(dated({ notes: "https://classroom.google.com/c/a/w1" }), { shortName: "DS", colour: "green" });

    expect(body).toEqual({
      summary: "DS · Assignment 3",
      description:
        "Assignment due 23:59.\nhttps://classroom.google.com/c/a/w1\n\nKernel keeps this event: move or delete it here, change anything else in Kernel (https://kernel-asish.vercel.app/tasks).",
      start: { dateTime: "2027-01-08T23:44:00+05:30", timeZone: "Asia/Kolkata" },
      end: { dateTime: "2027-01-08T23:59:00+05:30", timeZone: "Asia/Kolkata" },
      colorId: "10",
      transparency: "transparent",
      extendedProperties: { private: { kernelTaskId: "t1" } },
    });
  });

  test("a quiz marks you busy; an all-day event ends the next day, as Google counts it", () => {
    expect(eventBody(dated({ kind: "quiz", title: "Quiz 2" }), null)).toMatchObject({ summary: "Quiz 2", transparency: "opaque" });
    expect(eventBody(dated({ dueAllDay: true }), null)).toMatchObject({ start: { date: "2027-01-08" }, end: { date: "2027-01-09" } });
  });
});

describe("timeFromEvent", () => {
  test("reads a timed or an all-day event, and nothing it can't", () => {
    expect(timeFromEvent({ start: { dateTime: "2027-01-08T23:44:00+05:30" }, end: { dateTime: "2027-01-08T23:59:00+05:30" } })).toEqual({
      kind: "timed",
      start: DUE - 15 * 60_000,
      end: DUE,
    });
    expect(timeFromEvent({ start: { date: "2027-01-09" }, end: { date: "2027-01-10" } })).toEqual({ kind: "allDay", day: "2027-01-09" });
    expect(timeFromEvent({})).toBeNull();
  });
});

describe("resolve: Google owns when and whether; Kernel owns what; the later change wins", () => {
  const synced = at("2027-01-05T08:00:00+05:30");
  const mapping: Mapping = {
    taskId: "t1",
    eventId: "e1",
    etag: null,
    time: { kind: "timed", start: DUE - 15 * 60_000, end: DUE },
    taskSyncedAt: synced,
    eventUpdatedAt: synced,
  };
  const unchangedTask = task({ updatedAt: synced });
  const movedTo = (end: string, updated: string) => ({
    kind: "changed" as const,
    event: { id: "e1", updated: at(updated), time: { kind: "timed" as const, start: at(end) - 15 * 60_000, end: at(end) } },
  });

  test("a task with no event gets one; one that wants none gets nothing", () => {
    expect(resolve({ task: task(), mapping: null, google: { kind: "unchanged" }, now: NOW })).toEqual({ do: "insert" });
    expect(resolve({ task: task({ status: "done" }), mapping: null, google: { kind: "unchanged" }, now: NOW })).toEqual({ do: "nothing" });
  });

  test("Kernel changed it, Google didn't: Kernel's version goes to Google", () => {
    expect(resolve({ task: task({ title: "Renamed" }), mapping, google: { kind: "unchanged" }, now: NOW })).toEqual({ do: "update" });
  });

  test("moved in Google only: the task takes the new time (the end, for a deadline)", () => {
    expect(resolve({ task: unchangedTask, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:30:00+05:30"), now: NOW })).toEqual({
      do: "moveTask",
      dueAt: at("2027-01-10T18:00:00+05:30"),
      allDay: false,
    });
  });

  test("moved to all-day in Google: the task is due that day", () => {
    const google = { kind: "changed" as const, event: { id: "e1", updated: at("2027-01-05T09:30:00+05:30"), time: { kind: "allDay" as const, day: "2027-01-09" } } };

    expect(resolve({ task: unchangedTask, mapping, google, now: NOW })).toEqual({ do: "moveTask", dueAt: at("2027-01-09T23:59:00+05:30"), allDay: true });
  });

  test("both moved it: the later change wins", () => {
    const kernelMoved = task({ dueAt: at("2027-01-09T12:00:00+05:30"), updatedAt: at("2027-01-05T09:40:00+05:30") });

    expect(resolve({ task: kernelMoved, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:30:00+05:30"), now: NOW })).toEqual({ do: "update" });
    expect(resolve({ task: kernelMoved, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:50:00+05:30"), now: NOW })).toMatchObject({ do: "moveTask" });
  });

  test("Kernel renamed it while Google moved it: both stand", () => {
    const renamed = task({ title: "Renamed", updatedAt: at("2027-01-05T09:40:00+05:30") });

    expect(resolve({ task: renamed, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:30:00+05:30"), now: NOW })).toMatchObject({ do: "moveTask" });
  });

  test("a title changed in Google (no move) is put back from Kernel", () => {
    const retitled = { kind: "changed" as const, event: { id: "e1", updated: at("2027-01-05T09:30:00+05:30"), time: mapping.time } };

    expect(resolve({ task: unchangedTask, mapping, google: retitled, now: NOW })).toEqual({ do: "update" });
  });

  test("deleted in Google: the task is deleted, unless Kernel changed it later, when the event comes back", () => {
    expect(resolve({ task: unchangedTask, mapping, google: { kind: "deleted", at: at("2027-01-05T09:30:00+05:30") }, now: NOW })).toEqual({ do: "deleteTask" });
    expect(resolve({ task: task({ updatedAt: at("2027-01-05T09:40:00+05:30") }), mapping, google: { kind: "deleted", at: at("2027-01-05T09:30:00+05:30") }, now: NOW })).toEqual({
      do: "recreate",
    });
  });

  test("done or deleted in Kernel: the event goes; moved in Google after a Kernel delete, the task comes back", () => {
    expect(resolve({ task: task({ status: "done", updatedAt: at("2027-01-05T09:40:00+05:30") }), mapping, google: { kind: "unchanged" }, now: NOW })).toEqual({
      do: "deleteEvent",
    });
    const deleted = task({ deletedAt: at("2027-01-05T09:20:00+05:30"), updatedAt: at("2027-01-05T09:20:00+05:30") });
    expect(resolve({ task: deleted, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:30:00+05:30"), now: NOW })).toEqual({
      do: "restoreTask",
      dueAt: at("2027-01-10T18:00:00+05:30"),
      allDay: false,
    });
    expect(resolve({ task: deleted, mapping, google: movedTo("2027-01-10T18:00:00+05:30", "2027-01-05T09:10:00+05:30"), now: NOW })).toEqual({ do: "deleteEvent" });
  });

  test("an event already gone for a task that wants none is simply forgotten", () => {
    expect(resolve({ task: task({ status: "done" }), mapping, google: { kind: "deleted", at: null }, now: NOW })).toEqual({ do: "forget" });
  });
});
