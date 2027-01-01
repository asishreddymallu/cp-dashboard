import { describe, expect, test } from "vitest";
import { cgpaOf, formatGpa, neededThisSemester, projection, sgpaOf, truncate2, type Grade, type GradePoint, type Semester } from "./cgpa";

const SCALE: GradePoint[] = [
  ["A+", 10],
  ["A", 10],
  ["A-", 9],
  ["B", 8],
  ["B-", 7],
  ["C", 6],
  ["C-", 5],
  ["D", 4],
  ["F", 0],
  ["FR", 0],
  ["S", null],
  ["U", null],
  ["AU", null],
  ["I", null],
].map(([letter, points], index) => ({ letter: String(letter), points: points as number | null, position: index + 1 }));

const SEMESTERS: Semester[] = [
  { id: "s1", number: 1, label: "Jul–Nov 2025" },
  { id: "s2", number: 2, label: "Jan–Apr 2026" },
];
const grade = (semesterId: string, code: string, credits: number, letter: string, additional = false): Grade => ({
  id: `${semesterId}-${code}`,
  semesterId,
  code,
  name: code,
  credits,
  letter,
  additional,
});

describe("sgpaOf: a semester's weighted average", () => {
  test("weighs each grade's points by its credits, leaving out S, U, AU, I and additional courses", () => {
    const sgpa = sgpaOf(
      [grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 4, "B"), grade("s1", "ID1054", 1.5, "S"), grade("s1", "LA1760", 2, "A+", true)],
      SCALE,
    );

    expect(sgpa).toEqual({ value: (3 * 10 + 4 * 8) / 7, credits: 7, points: 62 });
  });

  test("counts a fail at 0, and has no value with nothing counted", () => {
    expect(sgpaOf([grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 3, "F")], SCALE).value).toBe(5);
    expect(sgpaOf([grade("s1", "ID1054", 1.5, "S")], SCALE).value).toBeNull();
  });
});

describe("cgpaOf: every semester, a course taken again counting only its latest grade", () => {
  test("a fail counts until a later pass replaces it", () => {
    const failed = [grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 4, "F")];
    expect(cgpaOf(SEMESTERS, failed, SCALE)).toMatchObject({ value: 30 / 7, credits: 7 });

    const cleared = [...failed, grade("s2", "MA1110", 4, "B"), grade("s2", "EE1010", 3, "A-")];
    expect(cgpaOf(SEMESTERS, cleared, SCALE)).toMatchObject({ value: (30 + 32 + 27) / 10, credits: 10, points: 89 });
  });

  test("leaves out courses named as this semester's, for the calculator to add", () => {
    expect(cgpaOf(SEMESTERS, [grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 4, "F")], SCALE, new Set(["MA1110"]))).toMatchObject({
      value: 10,
      credits: 3,
    });
  });
});

describe("truncate2 and formatGpa: two decimals, cut rather than rounded", () => {
  test.each([
    [8.4399, "8.43"],
    [8.435, "8.43"],
    [9.999, "9.99"],
    [10, "10.00"],
    [8.43, "8.43"],
    [7.1, "7.10"],
  ])("%d shows as %s", (value, shown) => {
    expect(formatGpa(value)).toBe(shown);
  });

  test("never drops a hundredth to floating point", () => {
    expect(truncate2(0.29 * 100 / 100)).toBe(0.29);
    expect(truncate2(8.43)).toBe(8.43);
  });
});

describe("neededThisSemester: the SGPA that reaches a target CGPA", () => {
  const past = { value: 8, credits: 40, points: 320 };

  test("the SGPA needed over this semester's credits, rounded up to the hundredth", () => {
    expect(neededThisSemester(past, 20, 8.5)).toEqual({ kind: "needs", sgpa: 9.5 });
    expect(neededThisSemester(past, 21, 8.3)).toEqual({ kind: "needs", sgpa: 8.88 });
  });

  test("out of reach: says the most this semester can bring it to", () => {
    expect(neededThisSemester(past, 20, 9.5)).toEqual({ kind: "outOfReach", best: (320 + 200) / 60 });
  });

  test("any pass will do, or it's there whatever happens", () => {
    expect(neededThisSemester(past, 20, 6.5)).toEqual({ kind: "anyPass", sgpa: 3.5 });
    expect(neededThisSemester(past, 20, 5)).toEqual({ kind: "already" });
  });

  test("with no credits this semester, or no grades yet", () => {
    expect(neededThisSemester(past, 0, 8.5)).toEqual({ kind: "noCredits" });
    expect(neededThisSemester({ value: null, credits: 0, points: 0 }, 20, 8.5)).toEqual({ kind: "needs", sgpa: 8.5 });
  });
});

describe("projection: this semester's SGPA and the CGPA after it, from the grades you expect", () => {
  test("adds this semester's expected grades, a course taken again replacing its past grade", () => {
    const grades = [grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 4, "F")];
    const result = projection(SEMESTERS, grades, SCALE, [
      { code: "MA1110", credits: 4, letter: "B" },
      { code: "AI1110", credits: 3, letter: "A-" },
      { code: "ID1100", credits: 1, letter: "" },
    ]);

    expect(result.sgpa).toEqual({ value: (32 + 27) / 7, credits: 7, points: 59 });
    expect(result.cgpa).toMatchObject({ value: (30 + 32 + 27) / 10, credits: 10 });
  });
});
