import { describe, expect, test, vi } from "vitest";
import type { Course } from "@/lib/planner/model";
import { classesAround, renderHtml, textOf } from "@/test/render";
import { ArchivedCourses, CourseList } from "./course-list";
import { CourseTag } from "./course-tag";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const noop = async () => ({ ok: true as const, id: "x" });

function course(fields: Partial<Course>): Course {
  return {
    id: "ds",
    code: "CS2233",
    name: "Data Structures",
    shortName: "DS",
    credits: 3,
    professor: "Prof. Rao",
    colour: "teal",
    slot: "A",
    segmentFrom: 1,
    segmentTo: 6,
    room: "A-117",
    archivedAt: null,
    ...fields,
  };
}

describe("CourseTag", () => {
  test("shows the short name beside its colour, the colour hidden from screen readers", () => {
    const html = renderHtml(<CourseTag course={course({})} />);

    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*bg-course-teal[^"]*"><\/span>/);
    expect(textOf(html)).toBe("DS");
  });
});

describe("CourseList", () => {
  test("lists each course with its code, name and details, and Edit and Archive for each", () => {
    const html = renderHtml(<CourseList courses={[course({})]} setArchived={noop} />);

    expect(textOf(html)).toContain("DSData Structures CS2233");
    expect(textOf(html)).toContain("3 credits · Prof. Rao · Slot A · Segments 1–6 · Room A-117");
    expect(html.match(/<a[^>]*aria-label="Edit DS"[^>]*>/)?.[0]).toContain('href="/courses?edit=ds"');
    expect(html).toContain('aria-label="Archive DS"');
  });

  test("leaves out the details a course doesn't have", () => {
    const bare = course({ credits: null, professor: null, slot: null, segmentFrom: null, segmentTo: null, room: null });

    expect(textOf(renderHtml(<CourseList courses={[bare]} setArchived={noop} />))).not.toContain("·");
  });

  test("says what to do when there are no courses yet", () => {
    const text = textOf(renderHtml(<CourseList courses={[]} setArchived={noop} />));

    expect(text).toContain("No courses yet.");
    expect(text).toContain("Add course");
  });

  test("names the course's code in mono, as DESIGN.md has ids", () => {
    expect(classesAround(renderHtml(<CourseList courses={[course({})]} setArchived={noop} />), "CS2233")).toContain(
      "font-mono",
    );
  });
});

describe("ArchivedCourses", () => {
  test("lists archived courses with Restore", () => {
    const html = renderHtml(<ArchivedCourses courses={[course({ archivedAt: 1 })]} setArchived={noop} />);

    expect(textOf(html)).toContain("Archived");
    expect(html).toContain('aria-label="Restore DS"');
  });
});
