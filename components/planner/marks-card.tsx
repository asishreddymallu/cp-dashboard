import { Card } from "@/components/ui/card";
import { WarnIcon } from "@/components/ui/icons";
import { courseTotal, markRows, oneDecimal, totalLine, type Mark } from "@/lib/planner/marks";
import type { Course, Task } from "@/lib/planner/model";
import { CourseTag } from "./course-tag";
import { MarkRowView, NewMark, type MarkAction } from "./mark-editor";

interface MarksCardProps {
  course: Course;
  marks: readonly Mark[];
  /** The course's quizzes and exams: each gets a row, marked or not. */
  exams: readonly Task[];
  save: MarkAction;
  remove: MarkAction;
}

/** A course's marks: the running total, then its quizzes and exams and other marks, each editable in place. */
export function MarksCard({ course, marks, exams, save, remove }: MarksCardProps) {
  const total = courseTotal(marks);
  const rows = markRows(marks, exams);
  return (
    <Card
      title={
        <span className="inline-flex flex-wrap items-baseline gap-x-2">
          <CourseTag course={course} />
          <span className="font-normal text-text-soft">{course.name}</span>
        </span>
      }
      meta={total.percent === null ? "Nothing marked yet" : `${oneDecimal(total.percent)}% so far`}
    >
      <div className="flex flex-col gap-1 border-b border-border-subtle px-5 py-3">
        <p className="font-medium">{totalLine(total)}</p>
        {total.overweight ? (
          <p className="flex items-start gap-2 text-pretty">
            <WarnIcon className="mt-0.75 shrink-0 text-warn" />
            The weights add up to {oneDecimal(total.planned)}%: check them.
          </p>
        ) : null}
      </div>
      {rows.length > 0 ? (
        <ul className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <MarkRowView key={row.key} row={row} courseId={course.id} save={save} remove={remove} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-3 text-pretty text-text-muted">No quizzes, exams or marks yet.</p>
      )}
      <NewMark courseId={course.id} courseName={course.shortName} save={save} />
    </Card>
  );
}
