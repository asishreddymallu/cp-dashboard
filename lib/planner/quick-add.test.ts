import { describe, expect, test } from "vitest";
import { missingFor, parseQuickAdd, type Draft } from "./quick-add";

const FRI_3PM = Date.parse("2027-01-01T15:00:00+05:30");
const MON_10AM = Date.parse("2027-01-04T10:00:00+05:30");
const COURSES = [
  { id: "ds", code: "CS2233", shortName: "DS" },
  { id: "ca", code: "CS2323", shortName: "CA" },
];

/** A draft's due time as India time, for reading the tests. */
const ist = (draft: Draft) =>
  draft.due && {
    at: new Date(draft.due.at + 5.5 * 3_600_000).toISOString().slice(0, 16).replace("T", " "),
    allDay: draft.due.allDay,
  };

describe("parseQuickAdd: the plan's three examples", () => {
  test("DS assignment 3 fri 11:59pm", () => {
    const draft = parseQuickAdd("DS assignment 3 fri 11:59pm", COURSES, MON_10AM);

    expect(draft).toMatchObject({ courseId: "ds", kind: "assignment", title: "Assignment 3", estimateMinutes: null });
    expect(ist(draft)).toEqual({ at: "2027-01-08 23:59", allDay: false });
  });

  test("CA quiz 2 next tue 9am", () => {
    const draft = parseQuickAdd("CA quiz 2 next tue 9am", COURSES, FRI_3PM);

    expect(draft).toMatchObject({ courseId: "ca", kind: "quiz", title: "Quiz 2" });
    expect(ist(draft)).toEqual({ at: "2027-01-05 09:00", allDay: false });
  });

  test("finish portfolio hero 2h", () => {
    const draft = parseQuickAdd("finish portfolio hero 2h", COURSES, FRI_3PM);

    expect(draft).toEqual({
      courseId: null,
      unknownCourse: null,
      kind: "task",
      title: "Finish portfolio hero",
      due: null,
      estimateMinutes: 120,
    });
  });
});

describe("parseQuickAdd: a course you haven't added", () => {
  test("CA quiz 2 next tue 9am, with no course called CA: a quiz, CA out of the title, and CA named as missing", () => {
    const draft = parseQuickAdd("CA quiz 2 next tue 9am", [], FRI_3PM);

    expect(draft).toMatchObject({ courseId: null, unknownCourse: "CA", kind: "quiz", title: "Quiz 2" });
    expect(ist(draft)).toEqual({ at: "2027-01-05 09:00", allDay: false });
  });

  test("reads a course code in any case, and a word in capitals right before the kind word", () => {
    expect(parseQuickAdd("ma1110 assignment 1 fri", COURSES, FRI_3PM)).toMatchObject({
      courseId: null,
      unknownCourse: "ma1110",
      kind: "assignment",
      title: "Assignment 1",
    });
    expect(parseQuickAdd("submit OS lab 3 by fri", COURSES, FRI_3PM)).toMatchObject({
      unknownCourse: "OS",
      kind: "lab",
      title: "Submit lab 3",
    });
  });

  test("takes the word as written, without the punctuation around it", () => {
    expect(parseQuickAdd("(CA) quiz 2", [], FRI_3PM)).toMatchObject({ unknownCourse: "CA", title: "Quiz 2" });
  });

  test("a known course wins: nothing is missing", () => {
    expect(parseQuickAdd("CA quiz 2", COURSES, FRI_3PM)).toMatchObject({ courseId: "ca", unknownCourse: null });
  });

  test.each([
    ["a word in lower case", "pop quiz practice", "Pop quiz practice"],
    ["a word in lower case with a digit, not shaped like a code", "fix v2 lab report", "Fix v2 lab report"],
    ["one capital letter", "A quiz on graphs", "A quiz on graphs"],
    ["a word in capitals away from the kind word", "read OS notes before the quiz", "Read OS notes before the quiz"],
    ["a word in capitals after the kind word", "test API routes", "Test API routes"],
    ["capitals with no kind word", "email TA about grades", "Email TA about grades"],
  ])("isn't a course: %s, so the line stays a to-do as written", (_, line, title) => {
    expect(parseQuickAdd(line, COURSES, FRI_3PM)).toMatchObject({ courseId: null, unknownCourse: null, kind: "task", title });
  });
});

describe("parseQuickAdd: courses and kinds", () => {
  test("matches a short name in any case, and a course with no kind word stays a to-do", () => {
    const draft = parseQuickAdd("ds revise trees sat", COURSES, FRI_3PM);

    expect(draft).toMatchObject({ courseId: "ds", kind: "task", title: "Revise trees" });
    expect(ist(draft)).toEqual({ at: "2027-01-02 23:59", allDay: true });
  });

  test("matches a course code, and drops a dangling 'due' from the title", () => {
    const draft = parseQuickAdd("cs2233 assignment 4 due 15 jan", COURSES, FRI_3PM);

    expect(draft).toMatchObject({ courseId: "ds", kind: "assignment", title: "Assignment 4" });
    expect(ist(draft)).toEqual({ at: "2027-01-15 23:59", allDay: true });
  });

  test("a kind word without a course is a to-do, so 'test the login page' isn't an exam", () => {
    expect(parseQuickAdd("test the login page 1h", COURSES, FRI_3PM)).toMatchObject({
      courseId: null,
      kind: "task",
      title: "Test the login page",
      estimateMinutes: 60,
    });
  });

  test("only matches whole words", () => {
    expect(parseQuickAdd("read dsa notes", COURSES, FRI_3PM).courseId).toBeNull();
  });

  test("reads an empty line as an empty to-do", () => {
    expect(parseQuickAdd("   ", COURSES, FRI_3PM)).toEqual({
      courseId: null,
      unknownCourse: null,
      kind: "task",
      title: "",
      due: null,
      estimateMinutes: null,
    });
  });
});

describe("missingFor", () => {
  const draft: Draft = {
    courseId: "ds",
    unknownCourse: null,
    kind: "assignment",
    title: "Assignment 3",
    due: null,
    estimateMinutes: null,
  };

  test("a deadline needs a course and a due time; anything needs a title", () => {
    expect(missingFor(draft)).toEqual(["due"]);
    expect(missingFor({ ...draft, courseId: null, due: { at: 1, allDay: true } })).toEqual(["course"]);
    expect(missingFor({ ...draft, title: " ", kind: "task", courseId: null })).toEqual(["title"]);
  });

  test("a to-do needs only its title", () => {
    expect(missingFor({ ...draft, kind: "task", courseId: null })).toEqual([]);
  });
});

describe("parseQuickAdd: an exam", () => {
  test("Prob midsem 24 feb 9am is Probability's mid-sem exam at 09:00 India time", () => {
    const draft = parseQuickAdd("Prob midsem 24 feb 9am", [...COURSES, { id: "prob", code: "AI1110", shortName: "Prob" }], MON_10AM);

    expect(draft).toMatchObject({ courseId: "prob", kind: "exam", title: "Midsem" });
    expect(ist(draft)).toEqual({ at: "2027-02-24 09:00", allDay: false });
  });
});
