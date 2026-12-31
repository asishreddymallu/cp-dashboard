import { describe, expect, test } from "vitest";
import { readAnnouncement } from "./paste";

const FRI_3PM = Date.parse("2027-01-01T15:00:00+05:30");
const COURSES = [
  { id: "ds", code: "CS2233", shortName: "DS" },
  { id: "ca", code: "CS2323", shortName: "CA" },
];
const istOf = (at: number) => new Date(at + 5.5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

const ANNOUNCEMENT = `Dear students,

Assignment 3 for CS2233 has been posted on Classroom. Please submit it by Friday, 8 January 2027, 11:59 PM.
The quiz on 12/1 is cancelled.`;

describe("readAnnouncement", () => {
  test("finds the course, the kind, a title and the due date next to 'submit by'", () => {
    const { draft, dates, chosen } = readAnnouncement(ANNOUNCEMENT, COURSES, FRI_3PM);

    expect(draft).toMatchObject({ courseId: "ds", kind: "assignment", title: "Assignment 3" });
    expect(draft.due && istOf(draft.due.at)).toBe("2027-01-08 23:59");
    expect(dates.map((date) => istOf(date.at))).toEqual(["2027-01-08 23:59", "2027-01-12 23:59"]);
    expect(chosen).toBe(0);
  });

  test("prefers a date next to a deadline word over one that comes first", () => {
    const { draft, chosen } = readAnnouncement("The quiz was on 12 Jan. Submit the report by 20 Jan.", COURSES, FRI_3PM);

    expect(chosen).toBe(1);
    expect(draft.due && istOf(draft.due.at)).toBe("2027-01-20 23:59");
  });

  test("without a deadline word, takes the first date still to come", () => {
    const { chosen } = readAnnouncement("Lab 2 was on 30 Dec and Lab 3 is on 6 Jan.", COURSES, FRI_3PM);

    expect(chosen).toBe(1);
  });

  test("keeps the kind it found even without a course, for you to pick the course", () => {
    const { draft, dates, chosen } = readAnnouncement("Project groups are final; the project is due in March.", [], FRI_3PM);

    expect(draft).toMatchObject({ courseId: null, kind: "project" });
    expect(dates).toHaveLength(1);
    expect(chosen).toBe(0);
  });

  test("with no kind word and number, suggests the first line that isn't a greeting", () => {
    const { draft } = readAnnouncement("Hi all,\nDS class moves to Room 204 on Tuesday 5 Jan.", COURSES, FRI_3PM);

    expect(draft).toMatchObject({ courseId: "ds", kind: "task", title: "DS class moves to Room 204 on Tuesday 5 Jan." });
  });

  test("cuts a long first line at a word, at most 80 characters", () => {
    const line = "Please read the following chapters of the textbook carefully before the next lecture on graphs";
    const { draft } = readAnnouncement(line, COURSES, FRI_3PM);

    expect(draft.title.length).toBeLessThanOrEqual(80);
    expect(line.startsWith(draft.title)).toBe(true);
  });

  test("finds no date in a text without one", () => {
    expect(readAnnouncement("Office hours are cancelled.", COURSES, FRI_3PM)).toMatchObject({ dates: [], chosen: null });
  });
});
