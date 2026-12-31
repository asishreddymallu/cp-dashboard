import { COURSE_COLOURS, type Course, type CourseColour } from "./model";

/** The first colour no active course has, in the validated order; all eight taken, the first again. */
export function nextColour(courses: readonly Course[]): CourseColour {
  const taken = new Set(courses.filter((course) => course.archivedAt === null).map((course) => course.colour));
  return COURSE_COLOURS.find((colour) => !taken.has(colour)) ?? COURSE_COLOURS[0];
}

/**
 * The course form's fields as saveCourse's input: numbers as numbers and
 * empty fields as none. saveCourse checks and tidies the rest.
 */
export function courseInputFrom(form: FormData, id: string | null) {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const optional = (name: string) => (text(name).trim() === "" ? null : text(name).trim());
  const number = (name: string) => (text(name).trim() === "" ? null : Number(text(name)));
  return {
    id,
    code: text("code"),
    name: text("name"),
    shortName: text("shortName"),
    credits: number("credits"),
    professor: optional("professor"),
    colour: text("colour"),
    slot: optional("slot"),
    segmentFrom: number("segmentFrom"),
    segmentTo: number("segmentTo"),
    room: optional("room"),
  };
}
