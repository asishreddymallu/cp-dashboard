import { describe, expect, it } from "vitest";
import { opensQuickAdd, previewValues, unknownCourseNote } from "./quick-add-state";

const press = (fields: Partial<Parameters<typeof opensQuickAdd>[0]> = {}) => ({
  key: "q",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  typing: false,
  ...fields,
});

describe("opensQuickAdd", () => {
  it("opens on q", () => {
    expect(opensQuickAdd(press())).toBe(true);
  });

  it.each([
    ["while typing in a field", { typing: true }],
    ["with Ctrl", { ctrlKey: true }],
    ["with Cmd", { metaKey: true }],
    ["with Alt", { altKey: true }],
    ["as Q with Shift", { key: "Q", shiftKey: true }],
    ["held down", { repeat: true }],
    ["when something else took the key", { defaultPrevented: true }],
    ["on another key", { key: "a" }],
  ])("doesn't open %s", (_, fields) => {
    expect(opensQuickAdd(press(fields))).toBe(false);
  });
});

describe("previewValues", () => {
  const draft = {
    courseId: "ds",
    unknownCourse: null,
    kind: "assignment" as const,
    title: "Assignment 3",
    due: { at: Date.parse("2027-01-08T23:59:00+05:30"), allDay: false },
    estimateMinutes: null,
  };

  it("shows the draft as read, with what you changed by hand on top", () => {
    expect(previewValues({ draft, overrides: { title: "Assignment 3: trees" }, notes: null })).toMatchObject({
      courseId: "ds",
      title: "Assignment 3: trees",
      day: "2027-01-08",
      time: "23:59",
    });
  });

  it("keeps the announcement as notes unless the notes were changed", () => {
    expect(previewValues({ draft, overrides: {}, notes: "Submit by Friday." }).notes).toBe("Submit by Friday.");
    expect(previewValues({ draft, overrides: { notes: "" }, notes: "Submit by Friday." }).notes).toBe("");
  });
});

describe("unknownCourseNote", () => {
  const draft = {
    courseId: null,
    unknownCourse: "CA",
    kind: "quiz" as const,
    title: "Quiz 2",
    due: null,
    estimateMinutes: null,
  };

  it("names the course the line meant while the deadline still needs one", () => {
    expect(unknownCourseNote(draft, ["course", "due"])).toBe("No course called CA");
  });

  it("says nothing once a course is picked, or when the line named none", () => {
    expect(unknownCourseNote(draft, ["due"])).toBeNull();
    expect(unknownCourseNote({ ...draft, unknownCourse: null }, ["course"])).toBeNull();
  });
});
