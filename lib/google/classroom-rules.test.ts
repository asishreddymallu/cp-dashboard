import { describe, expect, test } from "vitest";
import {
  courseCodesIn,
  dueOfCoursework,
  kindOfCoursework,
  matchCourse,
  planWork,
  statusAfterSubmission,
  suggestedCourseName,
  termOf,
  type Coursework,
  type WorkRecord,
} from "./classroom-rules";

const NOW = Date.parse("2027-01-05T10:00:00+05:30");
const at = (iso: string) => Date.parse(iso);

describe("termOf: is a Classroom course this semester's (Jan–Apr 2027, cut-off 20 Nov 2026)?", () => {
  test("a month and year in the name decide first: MA 2120 - Sep 2026 is last semester's", () => {
    expect(termOf({ name: "MA 2120 - Sep 2026", section: null, createdAt: at("2027-01-02T00:00:00Z") }, "auto")).toEqual({
      importing: false,
      reason: "An earlier semester: its name says Sep 2026",
    });
    expect(termOf({ name: "CS2233 Data Structures", section: "Jan 2027", createdAt: at("2026-08-01T00:00:00Z") }, "auto")).toEqual({
      importing: true,
      reason: "This semester: its name says Jan 2027",
    });
  });

  test("reads ranges and long month names, and a later semester is not this one", () => {
    expect(termOf({ name: "Signals (Jan-Apr 2027)", section: null, createdAt: null }, "auto").importing).toBe(true);
    expect(termOf({ name: "Probability, September 2026", section: null, createdAt: null }, "auto").reason).toBe(
      "An earlier semester: its name says September 2026",
    );
    expect(termOf({ name: "Compilers Jul 2027", section: null, createdAt: null }, "auto")).toEqual({
      importing: false,
      reason: "A later semester: its name says Jul 2027",
    });
  });

  test("otherwise when Classroom made it: on or after the cut-off is this semester", () => {
    expect(termOf({ name: "Discrete Maths", section: null, createdAt: at("2026-12-28T05:00:00Z") }, "auto")).toEqual({
      importing: true,
      reason: "This semester: made in Classroom on 28 Dec 2026",
    });
    expect(termOf({ name: "Discrete Maths", section: null, createdAt: at("2026-08-03T05:00:00Z") }, "auto")).toEqual({
      importing: false,
      reason: "An earlier semester: made in Classroom on 3 Aug 2026",
    });
  });

  test("a month right after an underscore or a digit still counts, as does a year before one", () => {
    expect(termOf({ name: "EP1031 Physics laboratory_Jan-Apr 2026", section: null, createdAt: at("2026-01-04T00:00:00Z") }, "auto")).toEqual({
      importing: false,
      reason: "An earlier semester: its name says Jan 2026",
    });
    expect(termOf({ name: "Signals_Jan 2027_B", section: null, createdAt: null }, "auto")).toEqual({
      importing: true,
      reason: "This semester: its name says Jan 2027",
    });
    expect(termOf({ name: "Lab 2Jan 2027", section: null, createdAt: null }, "auto").reason).toBe("This semester: its name says Jan 2027");
  });

  test("your decision wins over both", () => {
    expect(termOf({ name: "MA 2120 - Sep 2026", section: null, createdAt: null }, "include")).toEqual({ importing: true, reason: "Included by you" });
    expect(termOf({ name: "Jan 2027", section: null, createdAt: null }, "skip")).toEqual({ importing: false, reason: "Skipped by you" });
  });

  test.each(["Marketing 2027", "Decision Science 2026", "Junior Design Lab 2027"])(
    "never reads a word that starts like a month as one: %s falls back to when Classroom made it",
    (name) => {
      expect(termOf({ name, section: null, createdAt: Date.parse("2026-12-28T05:00:00Z") }, "auto")).toEqual({
        importing: true,
        reason: "This semester: made in Classroom on 28 Dec 2026",
      });
    },
  );

  test("with nothing to go on, it's left out until you include it", () => {
    expect(termOf({ name: "Club", section: null, createdAt: null }, "auto")).toEqual({
      importing: false,
      reason: "Can't tell which semester: include it if it's this one",
    });
  });
});

describe("courseCodesIn and matchCourse", () => {
  test("read course codes, with or without a space, and never a month and year", () => {
    expect(courseCodesIn("MA 2120 - Sep 2026")).toEqual(["MA2120"]);
    expect(courseCodesIn("CS2233: Data Structures", "cs2233 / EE1030A")).toEqual(["CS2233", "EE1030A"]);
    expect(courseCodesIn("Seminar 2027, Sem 2026")).toEqual([]);
    expect(courseCodesIn("CS1023:SDF - 2026", "MA-2120")).toEqual(["CS1023", "MA2120"]);
  });

  test.each([
    ["2027-AI1110-AI5030 (Probability)", "Probability"],
    ["CS2323 Computer Architecture", "Computer Architecture"],
    ["EE1202 - Digital Circuits", "Digital Circuits"],
    ["CS2233 Data Structures", "Data Structures"],
    ["2026 ODE", "ODE"],
    ["Artificial Intelligence 2026", "Artificial Intelligence"],
    ["Digital Fabrication (ID1054)", "Digital Fabrication"],
    ["CS1023:SDF - 2026", "SDF"],
    ["EP1031 Physics laboratory_Jan-Apr 2026", "Physics laboratory"],
    ["Signals (Jan-Apr 2027)", "Signals"],
    ["LA1760: Communication Skills (LHC4)", "Communication Skills (LHC4)"],
    ["MA1220 - Calculus II", "Calculus II"],
    ["CS1010: Discrete Mathematics for Computer Science", "Discrete Mathematics for Computer Science"],
    ["LA 1920 Courts and Lawyers", "Courts and Lawyers"],
    ["Seminar, Sem 2026", "Seminar, Sem"],
  ])("suggests a course name without codes, years or months: %s is %s", (name, suggested) => {
    expect(suggestedCourseName(name)).toBe(suggested);
  });

  test("keeps the whole name when nothing else would be left", () => {
    expect(suggestedCourseName("MA 2120 - Sep 2026")).toBe("MA 2120 - Sep 2026");
    expect(suggestedCourseName("CA 1028-2026")).toBe("CA 1028-2026");
    expect(suggestedCourseName(`${"x".repeat(130)} 2026`)).toHaveLength(120);
  });

  test("match an active Kernel course by code", () => {
    const courses = [
      { id: "ma", code: "MA2120", archivedAt: null },
      { id: "old", code: "CS2233", archivedAt: 1 },
    ];

    expect(matchCourse(["MA 2120 - Sep 2026"], courses)).toBe("ma");
    expect(matchCourse(["CS2233"], courses)).toBeNull();
    expect(matchCourse(["Club"], courses)).toBeNull();
  });
});

describe("kindOfCoursework", () => {
  test.each([
    ["Quiz 2 (online)", "quiz"],
    ["Lab 3 report", "lab"],
    ["Mid-sem exam", "exam"],
    ["Project proposal", "project"],
    ["Problem set 4", "assignment"],
  ])("reads %s as %s", (title, kind) => {
    expect(kindOfCoursework(title)).toBe(kind);
  });
});

describe("dueOfCoursework: Classroom's due date and time are UTC", () => {
  test("a time is shown in India time", () => {
    expect(dueOfCoursework({ year: 2027, month: 1, day: 8 }, { hours: 12, minutes: 30 })).toEqual({
      at: at("2027-01-08T18:00:00+05:30"),
      allDay: false,
    });
  });

  test("23:59 India time is a whole-day deadline, as Kernel keeps them", () => {
    expect(dueOfCoursework({ year: 2027, month: 1, day: 8 }, { hours: 18, minutes: 29 })).toEqual({
      at: at("2027-01-08T23:59:00+05:30"),
      allDay: true,
    });
  });

  test("no time, or Classroom's own 23:59 UTC for 'no time', is due 23:59 India time on that day", () => {
    const wholeDay = { at: at("2027-01-08T23:59:00+05:30"), allDay: true };

    expect(dueOfCoursework({ year: 2027, month: 1, day: 8 }, undefined)).toEqual(wholeDay);
    expect(dueOfCoursework({ year: 2027, month: 1, day: 8 }, { hours: 23, minutes: 59 })).toEqual(wholeDay);
  });

  test("Classroom leaves out a zero hour or minute", () => {
    expect(dueOfCoursework({ year: 2027, month: 1, day: 8 }, {})).toEqual({ at: at("2027-01-08T05:30:00+05:30"), allDay: false });
  });

  test("no due date is no due", () => {
    expect(dueOfCoursework(undefined, undefined)).toBeNull();
  });
});

describe("statusAfterSubmission", () => {
  test.each(["TURNED_IN", "RETURNED"])("%s marks an open task done, by Classroom", (state) => {
    expect(statusAfterSubmission(state, { status: "todo", doneByClassroom: false })).toEqual({ status: "done", doneByClassroom: true });
  });

  test("unsubmitting reopens only what Classroom marked done", () => {
    expect(statusAfterSubmission("RECLAIMED_BY_STUDENT", { status: "done", doneByClassroom: true })).toEqual({ status: "todo", doneByClassroom: false });
    expect(statusAfterSubmission("RECLAIMED_BY_STUDENT", { status: "done", doneByClassroom: false })).toBeNull();
  });

  test("other or unknown states change nothing, and done stays done", () => {
    expect(statusAfterSubmission("CREATED", { status: "todo", doneByClassroom: false })).toBeNull();
    expect(statusAfterSubmission("NEW", { status: "doing", doneByClassroom: false })).toBeNull();
    expect(statusAfterSubmission("TURNED_IN", { status: "done", doneByClassroom: false })).toBeNull();
  });
});

describe("planWork: one piece of coursework, imported once", () => {
  const work: Coursework = {
    id: "w1",
    title: "Assignment 3: trees",
    due: { at: at("2027-01-08T23:59:00+05:30"), allDay: true },
    link: "https://classroom.google.com/c/abc/a/w1",
    submissionState: "CREATED",
    submittedAt: null,
  };
  const record: WorkRecord = {
    taskId: "t1",
    title: "Assignment 3: trees",
    dueAt: work.due?.at ?? 0,
    dueAllDay: true,
    doneByClassroom: false,
    taskCreatedAt: NOW - 86_400_000,
  };
  const task = { id: "t1", status: "todo" as const, deletedAt: null };

  test("a mid-sem from Classroom is an exam with its part", () => {
    const plan = planWork({ work: { ...work, title: "Mid-sem exam" }, record: null, task: null, courseId: "ds", now: NOW });

    expect(plan).toMatchObject({ action: "create", task: { kind: "exam", exam_part: "midsem" } });
  });

  test("new coursework with a Kernel course becomes a deadline", () => {
    expect(planWork({ work, record: null, task: null, courseId: "ds", now: NOW })).toEqual({
      action: "create",
      task: {
        course_id: "ds",
        kind: "assignment",
        title: "Assignment 3: trees",
        due_at: "2027-01-08T18:29:00.000Z",
        due_all_day: true,
        estimate_minutes: null,
        status: "todo",
        done_at: null,
        notes: "https://classroom.google.com/c/abc/a/w1",
        source: "classroom",
      },
      doneByClassroom: false,
    });
  });

  test("turned in before it was ever imported: imported done", () => {
    const plan = planWork({ work: { ...work, submissionState: "TURNED_IN", submittedAt: at("2027-01-06T10:00:00Z") }, record: null, task: null, courseId: "ds", now: NOW });

    expect(plan).toMatchObject({ action: "create", task: { status: "done", done_at: "2027-01-06T10:00:00.000Z" }, doneByClassroom: true });
  });

  test("without a Kernel course it waits; with no due date, or due before the semester, it's skipped", () => {
    expect(planWork({ work, record: null, task: null, courseId: null, now: NOW })).toEqual({ action: "wait" });
    expect(planWork({ work: { ...work, due: null }, record: null, task: null, courseId: "ds", now: NOW })).toEqual({ action: "skip", reason: "no_due" });
    expect(
      planWork({ work: { ...work, due: { at: at("2026-11-30T23:59:00+05:30"), allDay: true } }, record: null, task: null, courseId: "ds", now: NOW }),
    ).toEqual({ action: "skip", reason: "before_semester" });
  });

  test("a task you deleted stays deleted: never updated or made again", () => {
    expect(planWork({ work: { ...work, title: "Renamed" }, record, task: { ...task, deletedAt: NOW }, courseId: "ds", now: NOW })).toEqual({ action: "keep" });
  });

  test("Classroom's own changes update the task; unchanged ones leave your edits alone", () => {
    const moved = { at: at("2027-01-10T18:00:00+05:30"), allDay: false };

    expect(planWork({ work: { ...work, title: "Assignment 3 (extended)", due: moved }, record, task, courseId: "ds", now: NOW })).toEqual({
      action: "update",
      taskId: "t1",
      changes: { title: "Assignment 3 (extended)", due_at: "2027-01-10T12:30:00.000Z", due_all_day: false },
      doneByClassroom: false,
    });
    expect(planWork({ work, record, task, courseId: "ds", now: NOW })).toEqual({ action: "keep" });
  });

  test("turning in marks it done; unsubmitting reopens it", () => {
    const turnedIn = planWork({ work: { ...work, submissionState: "TURNED_IN", submittedAt: at("2027-01-06T10:00:00Z") }, record, task, courseId: "ds", now: NOW });
    const reclaimed = planWork({
      work: { ...work, submissionState: "RECLAIMED_BY_STUDENT" },
      record: { ...record, doneByClassroom: true },
      task: { ...task, status: "done" },
      courseId: "ds",
      now: NOW,
    });

    expect(turnedIn).toEqual({ action: "update", taskId: "t1", changes: { status: "done", done_at: "2027-01-06T10:00:00.000Z" }, doneByClassroom: true });
    expect(reclaimed).toEqual({ action: "update", taskId: "t1", changes: { status: "todo", done_at: null }, doneByClassroom: false });
  });

  test("a task deleted for good (its record's task id gone null) is never made again", () => {
    expect(planWork({ work, record: { ...record, taskId: null, taskCreatedAt: NOW - 86_400_000 }, task: null, courseId: "ds", now: NOW })).toEqual({ action: "keep" });
  });

  test("a waiting record is imported once its course is linked", () => {
    expect(planWork({ work, record: { ...record, taskId: null, taskCreatedAt: null }, task: null, courseId: "ds", now: NOW })).toMatchObject({ action: "create" });
  });

  test("a title longer than a task takes is cut to 200 characters", () => {
    const plan = planWork({ work: { ...work, title: "x".repeat(300) }, record: null, task: null, courseId: "ds", now: NOW });

    expect(plan.action === "create" && plan.task.title).toHaveLength(200);
  });
});
