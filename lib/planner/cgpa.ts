/*
 * The CGPA (docs/PLANNER.md, Exams and grades), as IITH's Academic Handbook
 * 2022 (3.5.5) works it out: a credit-weighted average of grade points. A
 * course taken again counts only its latest grade; a fail counts at 0 until
 * then; additional courses and S, U, AU and I aren't counted. Shown to two
 * decimals, cut rather than rounded, so it never shows more than you have.
 */

export interface GradePoint {
  letter: string;
  /** Null: not counted. */
  points: number | null;
  position: number;
}

export interface Semester {
  id: string;
  number: number;
  label: string | null;
}

export interface Grade {
  id: string;
  semesterId: string;
  code: string;
  name: string;
  credits: number;
  letter: string;
  /** Extra, minor or honours: listed, not counted. */
  additional: boolean;
}

export interface Average {
  /** Null with nothing counted. */
  value: number | null;
  credits: number;
  /** Credits times points, summed. */
  points: number;
}

/** A grade as it counts: its credits and points, or nothing. */
interface Counted {
  code: string;
  credits: number;
  points: number;
}

function counted(grades: readonly Pick<Grade, "code" | "credits" | "letter" | "additional">[], scale: readonly GradePoint[]): Counted[] {
  const pointsOf = new Map(scale.map((grade) => [grade.letter, grade.points]));
  return grades.flatMap((grade) => {
    const points = pointsOf.get(grade.letter);
    return grade.additional || points === null || points === undefined ? [] : [{ code: grade.code, credits: grade.credits, points }];
  });
}

function average(rows: readonly Counted[]): Average {
  const credits = rows.reduce((sum, row) => sum + row.credits, 0);
  const points = rows.reduce((sum, row) => sum + row.credits * row.points, 0);
  return { value: credits > 0 ? points / credits : null, credits, points };
}

/** A semester's SGPA: every counted grade in it, a fail included. */
export function sgpaOf(grades: readonly Grade[], scale: readonly GradePoint[]): Average {
  return average(counted(grades, scale));
}

/**
 * The CGPA over every semester: each course's latest grade only. Codes in
 * `leaveOut` (this semester's courses, for the calculator) don't count.
 */
export function cgpaOf(semesters: readonly Semester[], grades: readonly Grade[], scale: readonly GradePoint[], leaveOut: ReadonlySet<string> = new Set()): Average {
  const order = new Map(semesters.map((semester) => [semester.id, semester.number]));
  const latest = new Map<string, Grade>();
  for (const grade of [...grades].sort((a, b) => (order.get(a.semesterId) ?? 0) - (order.get(b.semesterId) ?? 0))) {
    if (!grade.additional) latest.set(grade.code, grade);
  }
  return average(counted([...latest.values()].filter((grade) => !leaveOut.has(grade.code)), scale));
}

/** Cut to two decimals: 8.4399 is 8.43. A hair added first, so 8.43 stays 8.43 in floating point. */
export function truncate2(value: number): number {
  return Math.floor(value * 100 + 1e-9) / 100;
}

/** "8.43", "10.00". */
export function formatGpa(value: number): string {
  return truncate2(value).toFixed(2);
}

/** The lowest passing grade's points (D). */
const PASS_POINTS = 4;

export type Needed =
  | { kind: "needs"; sgpa: number }
  | { kind: "anyPass"; sgpa: number }
  | { kind: "already" }
  | { kind: "outOfReach"; best: number }
  | { kind: "noCredits" };

/**
 * The SGPA this semester's `credits` need for the CGPA to reach `target`,
 * given the rest (`past`, this semester's courses left out): rounded up to
 * the hundredth, since the CGPA is cut, never rounded up.
 */
export function neededThisSemester(past: Average, credits: number, target: number): Needed {
  if (credits <= 0) return { kind: "noCredits" };
  const needed = (target * (past.credits + credits) - past.points) / credits;
  const sgpa = Math.ceil(needed * 100 - 1e-9) / 100;
  if (needed > 10) return { kind: "outOfReach", best: (past.points + 10 * credits) / (past.credits + credits) };
  if (needed <= 0) return { kind: "already" };
  return needed <= PASS_POINTS ? { kind: "anyPass", sgpa } : { kind: "needs", sgpa };
}

/** A course this semester with the grade you expect; an empty letter isn't counted yet. */
export interface ExpectedGrade {
  code: string;
  credits: number;
  letter: string;
}

/** This semester's SGPA and the CGPA after it, from the grades you expect; a course taken again replaces its past grade. */
export function projection(
  semesters: readonly Semester[],
  grades: readonly Grade[],
  scale: readonly GradePoint[],
  expected: readonly ExpectedGrade[],
): { sgpa: Average; cgpa: Average } {
  const now = counted(
    expected.filter((each) => each.letter !== "").map((each) => ({ ...each, additional: false })),
    scale,
  );
  const before = cgpaOf(semesters, grades, scale, new Set(now.map((row) => row.code)));
  const sgpa = average(now);
  const credits = before.credits + sgpa.credits;
  const points = before.points + sgpa.points;
  return { sgpa, cgpa: { value: credits > 0 ? points / credits : null, credits, points } };
}
