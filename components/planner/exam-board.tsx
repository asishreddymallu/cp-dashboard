import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { Countdown } from "@/components/contests/countdown";
import { Card } from "@/components/ui/card";
import { formatEstimate } from "@/lib/planner/estimate";
import { examEnd, type ExamBoard } from "@/lib/planner/exams";
import { formatDue } from "@/lib/planner/format";
import { EXAM_PART_LABELS, KIND_LABELS, type Course } from "@/lib/planner/model";
import type { DatedTask } from "@/lib/planner/sections";
import { CourseTag } from "./course-tag";
import { QuickAddButton } from "./quick-add-button";
import { SECONDARY_BUTTON, SMALL_BUTTON } from "./ui";

interface ExamBoardViewProps {
  board: ExamBoard;
  courses: readonly Course[];
  now: number;
}

/**
 * The Exams page: the next quiz or exam with its countdown, then each
 * course's quizzes and exams ahead (each with its own countdown) and past.
 */
export function ExamBoardView({ board, courses, now }: ExamBoardViewProps) {
  if (board.courses.length === 0) {
    return (
      <Card title="Quizzes and exams">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-pretty text-text-muted">
            No quizzes or exams yet. Add one with quick add, like &ldquo;Prob midsem 24 feb 9am&rdquo;.
          </p>
          <QuickAddButton className={SECONDARY_BUTTON}>Add</QuickAddButton>
        </div>
      </Card>
    );
  }
  const courseOf = new Map(courses.map((course) => [course.id, course]));
  return (
    <>
      {board.next ? <NextExam exam={board.next} course={courseOf.get(board.next.courseId ?? "") ?? null} now={now} /> : null}
      {board.courses.map((each) => (
        <Card
          key={each.course?.id ?? "none"}
          title={each.course ? <CourseTitle course={each.course} /> : "No course"}
          meta={each.upcoming.length > 0 ? `${each.upcoming.length} ahead` : "None ahead"}
        >
          <ul className="divide-y divide-border-subtle">
            {each.upcoming.map((exam) => (
              <ExamRow key={exam.id} exam={exam} now={now} />
            ))}
            {each.past.map((exam) => (
              <ExamRow key={exam.id} exam={exam} now={now} past />
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}

function CourseTitle({ course }: { course: Course }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <CourseTag course={course} />
      <span className="font-normal text-text-soft">{course.name}</span>
    </span>
  );
}

/** "Mid-sem", "Quiz" or "Exam". */
const labelOf = (exam: DatedTask) => (exam.examPart ? EXAM_PART_LABELS[exam.examPart] : KIND_LABELS[exam.kind]);

function whenLine(exam: DatedTask, now: number): ReactNode[] {
  return [
    labelOf(exam),
    formatDue(exam.dueAt, exam.dueAllDay, now),
    exam.room,
    exam.estimateMinutes === null ? null : formatEstimate(exam.estimateMinutes),
  ].filter((part) => part !== null);
}

/** The next quiz or exam, as Today's contest banner shows the next round: the one thing on the page to notice. */
function NextExam({ exam, course, now }: { exam: DatedTask; course: Course | null; now: number }) {
  const started = exam.dueAt <= now;
  return (
    <section
      aria-label="Next quiz or exam"
      className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-accent-border bg-accent-bg px-5 py-4.5"
    >
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1">
        <span className="text-xs font-semibold tracking-[0.06em] text-accent uppercase">
          {started ? "Under way" : "Next"} · {course ? course.shortName : "No course"}
        </span>
        <span className="text-lg font-semibold">{exam.title}</span>
        <span className="text-text-muted">{joined(whenLine(exam, now))}</span>
      </div>
      <div className="flex flex-col items-start gap-0.5 sm:items-end">
        <span className="text-xs text-text-muted">{started ? "Ends in" : "Starts in"}</span>
        <Countdown to={started ? examEnd(exam) : exam.dueAt} serverNow={now} refreshAtZero className="text-[28px] leading-none font-semibold text-accent" />
      </div>
    </section>
  );
}

function ExamRow({ exam, now, past = false }: { exam: DatedTask; now: number; past?: boolean }) {
  const started = exam.dueAt <= now;
  return (
    <li className="flex flex-col gap-1.5 px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className={past ? "text-text-muted" : "font-medium"}>{exam.title}</p>
          <p className="text-xs text-text-muted">{joined(whenLine(exam, now))}</p>
        </div>
        {past ? null : started ? (
          <span className="text-xs font-medium text-accent">Under way</span>
        ) : (
          <span className="flex items-baseline gap-1.5 text-xs text-text-muted">
            in
            <Countdown to={exam.dueAt} serverNow={now} className="text-sm text-text-soft" />
          </span>
        )}
        <Link href={`/tasks?edit=${exam.id}`} aria-label={`Edit ${exam.title}`} className={SMALL_BUTTON}>
          Edit
        </Link>
      </div>
      {exam.syllabus ? (
        <details className="text-text-soft">
          <summary className="w-fit cursor-pointer rounded-control text-xs font-medium text-text-muted hover:text-text">Syllabus</summary>
          <p className="mt-1 whitespace-pre-line text-pretty">{exam.syllabus}</p>
        </details>
      ) : null}
    </li>
  );
}

function joined(parts: ReactNode[]): ReactNode {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? " · " : null}
      {part}
    </Fragment>
  ));
}
