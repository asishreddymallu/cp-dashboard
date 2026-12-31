import { describe, expect, it } from "vitest";
import { opensQuickAdd, previewValues } from "./quick-add-state";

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
