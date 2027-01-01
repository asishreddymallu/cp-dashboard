import { Card } from "@/components/ui/card";
import { cgpaOf, formatGpa, sgpaOf, type Grade, type GradePoint, type Semester } from "@/lib/planner/cgpa";
import { CgpaTarget, type ThisSemesterCourse } from "./cgpa-target";
import { AddSemester, DeleteSemester, GradeRowView, NewGrade, PasteGrades, type GradeAction, creditsLabel } from "./grade-editors";
import { GradePointsCard } from "./grade-points-card";

export interface GradeActions {
  saveSemester: GradeAction;
  deleteSemester: GradeAction;
  saveGrade: GradeAction;
  deleteGrade: GradeAction;
  addPasted: GradeAction;
  setPoints: GradeAction;
}

interface CgpaViewProps {
  scale: readonly GradePoint[];
  semesters: readonly Semester[];
  grades: readonly Grade[];
  /** This semester: your active courses. */
  courses: readonly ThisSemesterCourse[];
  actions: GradeActions;
}

/** The CGPA page: the CGPA so far, what this semester needs for a target, each semester's grades, and the grade points. */
export function CgpaView({ scale, semesters, grades, courses, actions }: CgpaViewProps) {
  const cgpa = cgpaOf(semesters, grades, scale);
  const nextNumber = Math.min(16, (semesters.at(-1)?.number ?? 0) + 1);
  return (
    <>
      <section aria-label="Your CGPA" className="flex flex-wrap items-end gap-x-8 gap-y-2 rounded-card border border-border px-5 py-4.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-text-muted">CGPA</span>
          <span className="font-mono text-4xl leading-none font-semibold tabular-nums">{cgpa.value === null ? "–" : formatGpa(cgpa.value)}</span>
        </div>
        <p className="pb-1 text-pretty text-text-muted">
          {cgpa.value === null
            ? "Add your past semesters' grades to work it out."
            : `Over ${creditsLabel(cgpa.credits)} in ${semesters.length} semester${semesters.length === 1 ? "" : "s"}; a course taken again counts its latest grade.`}
        </p>
      </section>
      <CgpaTarget semesters={semesters} grades={grades} scale={scale} courses={courses} />
      {semesters.map((semester) => {
        const own = grades.filter((grade) => grade.semesterId === semester.id);
        const sgpa = sgpaOf(own, scale);
        return (
          <Card
            key={semester.id}
            title={`Semester ${semester.number}${semester.label ? ` · ${semester.label}` : ""}`}
            meta={sgpa.value === null ? "No SGPA yet" : `SGPA ${formatGpa(sgpa.value)} · ${creditsLabel(sgpa.credits)}`}
          >
            {own.length > 0 ? (
              <ul className="divide-y divide-border-subtle">
                {own.map((grade) => (
                  <GradeRowView key={grade.id} grade={grade} scale={scale} save={actions.saveGrade} remove={actions.deleteGrade} />
                ))}
              </ul>
            ) : (
              <p className="px-5 py-3 text-pretty text-text-muted">No courses yet: add them one by one, or paste them from your grade card.</p>
            )}
            <div className="flex flex-wrap items-start gap-2 border-t border-border-subtle px-5 py-3">
              <NewGrade semesterId={semester.id} scale={scale} save={actions.saveGrade} />
              <PasteGrades semesterId={semester.id} letters={scale.map((grade) => grade.letter)} add={actions.addPasted} />
              <div className="ml-auto">
                <DeleteSemester semester={semester} courses={own.length} remove={actions.deleteSemester} />
              </div>
            </div>
          </Card>
        );
      })}
      {semesters.length < 16 ? (
        <div>
          <AddSemester number={nextNumber} save={actions.saveSemester} />
        </div>
      ) : null}
      <GradePointsCard scale={scale} save={actions.setPoints} />
    </>
  );
}
