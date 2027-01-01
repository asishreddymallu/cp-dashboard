import { describe, expect, test, vi } from "vitest";
import type { Grade, GradePoint, Semester } from "@/lib/planner/cgpa";
import { renderHtml, textOf } from "@/test/render";
import { neededLine } from "./cgpa-target";
import { CgpaView } from "./cgpa-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const, id: "x" });
const ACTIONS = { saveSemester: reply, deleteSemester: reply, saveGrade: reply, deleteGrade: reply, addPasted: reply, setPoints: reply };
const SCALE: GradePoint[] = [
  { letter: "A", points: 10, position: 1 },
  { letter: "B", points: 8, position: 2 },
  { letter: "F", points: 0, position: 3 },
  { letter: "S", points: null, position: 4 },
];
const SEMESTERS: Semester[] = [
  { id: "s1", number: 1, label: "Jul–Nov 2025" },
  { id: "s2", number: 2, label: null },
];
const grade = (semesterId: string, code: string, credits: number, letter: string, additional = false): Grade => ({
  id: `${semesterId}-${code}`,
  semesterId,
  code,
  name: `Course ${code}`,
  credits,
  letter,
  additional,
});
const GRADES = [grade("s1", "CS1010", 3, "A"), grade("s1", "MA1110", 4, "B"), grade("s1", "ID1054", 1.5, "S"), grade("s2", "EE1010", 3, "B", true)];

const render = (courses = [{ code: "AI1110", shortName: "Prob", credits: 3 }, { code: "CS2233", shortName: "DS", credits: null }]) =>
  renderHtml(<CgpaView scale={SCALE} semesters={SEMESTERS} grades={GRADES} courses={courses} actions={ACTIONS} />);

describe("CgpaView", () => {
  test("shows the CGPA cut to two decimals, over the credits that count", () => {
    const text = textOf(render());

    // (30 + 32) / 7 = 8.857…, cut to 8.85.
    expect(text).toContain("CGPA8.85Over 7 credits in 2 semesters; a course taken again counts its latest grade.");
  });

  test("lists each semester with its SGPA, and each course with its credits and grade", () => {
    const text = textOf(render());

    expect(text).toContain("Semester 1 · Jul–Nov 2025SGPA 8.85 · 7 credits");
    expect(text).toContain("CS1010Course CS10103 creditsAEdit");
    expect(text).toContain("ID1054Course ID10541.5 credits · Not countedSEdit");
    expect(text).toContain("Semester 2No SGPA yet");
    expect(text).toContain("EE1010Course EE10103 credits · Additional: not in the CGPABEdit");
    expect(text).toContain("Add semester 3");
  });

  test("the calculator counts this semester's courses with credits, and says which have none", () => {
    const text = textOf(render());

    expect(text).toContain("This semester3 credits in 1 course");
    expect(text).toContain("Type a target to see the SGPA it needs.");
    expect(text).toContain("1 course has no credits yet, so it isn't counted: add them on Courses.");
  });

  test("lists the grade points to edit, a grade with none as not counted", () => {
    const html = render();

    expect(html).toMatch(/<input id="points-A"[^>]*value="10"/);
    expect(html).toMatch(/<input id="points-S"[^>]*placeholder="Not counted"[^>]*value=""/);
  });

  test("with no grades yet, says how to start", () => {
    expect(textOf(renderHtml(<CgpaView scale={SCALE} semesters={[]} grades={[]} courses={[]} actions={ACTIONS} />))).toContain(
      "CGPA–Add your past semesters' grades to work it out.",
    );
  });
});

describe("neededLine", () => {
  test("says what a target needs, in words", () => {
    expect(neededLine({ kind: "needs", sgpa: 8.88 }, 8.3, 21)).toBe("You need an SGPA of 8.88 this semester, over 21 credits.");
    expect(neededLine({ kind: "anyPass", sgpa: 3.5 }, 6.5, 20)).toBe("Passing every course (an SGPA of 3.50) keeps you at 6.50 or above.");
    expect(neededLine({ kind: "already" }, 5, 20)).toBe("You stay at 5.00 or above whatever this semester brings.");
    expect(neededLine({ kind: "outOfReach", best: 8.6666 }, 9.5, 20)).toBe("Out of reach this semester: the most it can bring you to is 8.66.");
  });
});
