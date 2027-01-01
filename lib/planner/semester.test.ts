import { describe, expect, test } from "vitest";
import { SEMESTER } from "./semester";

describe("SEMESTER", () => {
  test("is IITH's Jan–Apr 2027 semester: classes from Mon 4 Jan, exams to 30 Apr, the import's cut-off 45 days before", () => {
    expect(SEMESTER).toEqual({
      label: "Jan–Apr 2027",
      start: Date.parse("2027-01-04T00:00:00+05:30"),
      end: Date.parse("2027-04-30T23:59:59+05:30"),
      cutoff: Date.parse("2026-11-20T00:00:00+05:30"),
    });
  });
});
