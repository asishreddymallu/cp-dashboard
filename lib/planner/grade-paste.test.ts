import { describe, expect, test } from "vitest";
import { parseGradeLines } from "./grade-paste";

const LETTERS = ["A+", "A", "A-", "B", "B-", "C", "C-", "D", "F", "FR", "S", "U", "AU", "I"];

describe("parseGradeLines: courses pasted from a grade card", () => {
  test("reads a code, a name, credits and a letter per line, however they're separated", () => {
    const text = [
      "CS1010  Discrete Mathematics for Computer Science  3  A",
      "MA1110\tCalculus I\t2\tB-",
      "LA 1760, Communication Skills, 1.5, a+",
      "ID1054 | Digital Fabrication | 1 | S",
      "",
    ].join("\n");

    expect(parseGradeLines(text, LETTERS)).toEqual({
      rows: [
        { code: "CS1010", name: "Discrete Mathematics for Computer Science", credits: 3, letter: "A" },
        { code: "MA1110", name: "Calculus I", credits: 2, letter: "B-" },
        { code: "LA1760", name: "Communication Skills", credits: 1.5, letter: "A+" },
        { code: "ID1054", name: "Digital Fabrication", credits: 1, letter: "S" },
      ],
      problems: [],
    });
  });

  test("names the lines it can't read, and a letter that isn't on the scale", () => {
    expect(parseGradeLines("Semester 1 results\nEE1010 Circuits 3 E\nCS1020 Programming 3 A", LETTERS)).toEqual({
      rows: [{ code: "CS1020", name: "Programming", credits: 3, letter: "A" }],
      problems: ["Line 1: couldn't read a code, name, credits and grade in it.", "Line 2: E isn't a grade on the scale."],
    });
  });

  test("a course named twice keeps its last line", () => {
    expect(parseGradeLines("CS1010 Discrete 3 B\nCS1010 Discrete 3 A", LETTERS).rows).toEqual([{ code: "CS1010", name: "Discrete", credits: 3, letter: "A" }]);
  });
});
