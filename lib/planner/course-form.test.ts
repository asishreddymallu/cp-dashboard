import { describe, expect, it } from "vitest";
import { courseInputFrom, nextColour } from "./course-form";
import type { Course } from "./model";

function course(fields: Partial<Course>): Course {
  return {
    id: "c",
    code: "CS2233",
    name: "Data Structures",
    shortName: "DS",
    credits: null,
    professor: null,
    colour: "blue",
    slot: null,
    segmentFrom: null,
    segmentTo: null,
    room: null,
    archivedAt: null,
    ...fields,
  };
}

describe("nextColour", () => {
  it("gives a new course the first colour no active course has, in the validated order", () => {
    expect(nextColour([])).toBe("blue");
    expect(nextColour([course({ colour: "blue" }), course({ colour: "teal" })])).toBe("orange");
  });

  it("doesn't count archived courses, and starts over when all eight are taken", () => {
    expect(nextColour([course({ colour: "blue", archivedAt: 1 })])).toBe("blue");
    const all = (["blue", "orange", "teal", "yellow", "pink", "green", "violet", "red"] as const).map((colour) =>
      course({ colour }),
    );
    expect(nextColour(all)).toBe("blue");
  });
});

describe("courseInputFrom", () => {
  it("reads the form's fields: numbers as numbers, empty ones as none", () => {
    const form = new FormData();
    for (const [name, value] of Object.entries({
      code: "cs2233",
      name: "Data Structures",
      shortName: "DS",
      credits: "3",
      professor: " ",
      colour: "teal",
      slot: "A",
      segmentFrom: "1",
      segmentTo: "",
      room: "",
    })) {
      form.set(name, value);
    }

    expect(courseInputFrom(form, "id-1")).toEqual({
      id: "id-1",
      code: "cs2233",
      name: "Data Structures",
      shortName: "DS",
      credits: 3,
      professor: null,
      colour: "teal",
      slot: "A",
      segmentFrom: 1,
      segmentTo: null,
      room: null,
    });
  });
});
