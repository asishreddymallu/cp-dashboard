import { describe, expect, it } from "vitest";
import { courseInputFrom, newCourseFields, nextColour, quickCourseInput } from "./course-form";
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

describe("newCourseFields", () => {
  it("starts a course quick add didn't know from the word: a short name as the short name", () => {
    expect(newCourseFields("CA")).toEqual({ code: "", shortName: "CA" });
  });

  it("and a code, which has digits, as the code in capitals", () => {
    expect(newCourseFields("ma1110")).toEqual({ code: "MA1110", shortName: "" });
  });
});

describe("quickCourseInput", () => {
  it("is saveCourse's input: the three fields, the colour given, and the rest empty", () => {
    expect(quickCourseInput({ code: "CS2323", name: "Computer Architecture", shortName: "CA" }, "orange")).toEqual({
      id: null,
      code: "CS2323",
      name: "Computer Architecture",
      shortName: "CA",
      credits: null,
      professor: null,
      colour: "orange",
      slot: null,
      segmentFrom: null,
      segmentTo: null,
      room: null,
    });
  });
});
