import type { Course, CourseColour } from "@/lib/planner/model";

/** Each course colour's class: written out whole, so Tailwind finds them. */
const DOT: Readonly<Record<CourseColour, string>> = {
  blue: "bg-course-blue",
  orange: "bg-course-orange",
  teal: "bg-course-teal",
  yellow: "bg-course-yellow",
  pink: "bg-course-pink",
  green: "bg-course-green",
  violet: "bg-course-violet",
  red: "bg-course-red",
};

export const COLOUR_NAMES: Readonly<Record<CourseColour, string>> = {
  blue: "Blue",
  orange: "Orange",
  teal: "Teal",
  yellow: "Yellow",
  pink: "Pink",
  green: "Green",
  violet: "Violet",
  red: "Red",
};

/** A course's colour: a 10 px dot, a cue only, so screen readers skip it. */
export function CourseDot({ colour }: { colour: CourseColour }) {
  return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[colour]}`}></span>;
}

/** A course as rows name it: its colour beside its short name, which says it in words. */
export function CourseTag({ course }: { course: Pick<Course, "shortName" | "colour"> }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold">
      <CourseDot colour={course.colour} />
      {course.shortName}
    </span>
  );
}
