import { describe, expect, test } from "vitest";
import { EMPTY_TASK_VALUES } from "@/lib/planner/task-form";
import { renderHtml, textOf } from "@/test/render";
import { TaskFields } from "./task-fields";

const values = { ...EMPTY_TASK_VALUES, kind: "quiz" as const, title: "Quiz 2" };
const onChange = () => {};

/** The opening tag of the element with this id. */
const tagWithId = (html: string, id: string) => html.match(new RegExp(`<[a-z]+[^>]*id="${id}"[^>]*>`))?.[0] ?? "";

describe("TaskFields", () => {
  test("a deadline with no course says so under the course field, which points screen readers at it", () => {
    const html = renderHtml(<TaskFields idPrefix="t" values={values} onChange={onChange} courses={[]} missing={["course"]} />);

    expect(textOf(html)).toContain("A deadline needs a course");
    expect(tagWithId(html, "t-course")).toContain('aria-describedby="t-course-note"');
    expect(tagWithId(html, "t-course-note")).toMatch(/^<p/);
  });

  test("names the course the line meant, with a way to add it, the field then spanning the row", () => {
    const html = renderHtml(
      <TaskFields
        idPrefix="t"
        values={values}
        onChange={onChange}
        courses={[]}
        missing={["course"]}
        courseNeed="No course called CA"
        courseExtra={<button type="button">Add CA as a course</button>}
      />,
    );

    const text = textOf(html);
    expect(text).toContain("No course called CA");
    expect(text).not.toContain("A deadline needs a course");
    expect(text).toContain("Add CA as a course");
    expect(html).toMatch(/<div class="[^"]*sm:col-span-2[^"]*"><label for="t-course"/);
  });

  test("a field with nothing to say has no description", () => {
    const html = renderHtml(<TaskFields idPrefix="t" values={values} onChange={onChange} courses={[]} missing={[]} />);

    expect(tagWithId(html, "t-course")).not.toContain("aria-describedby");
  });
});

describe("TaskFields for quizzes and exams", () => {
  test("an exam in the edit form has Part, Room and Syllabus, and its estimate is its Length", () => {
    const exam = { ...EMPTY_TASK_VALUES, kind: "exam" as const, title: "Midsem", examPart: "midsem" as const, room: "LHC 1" };
    const html = renderHtml(<TaskFields idPrefix="t" values={exam} onChange={onChange} courses={[]} missing={[]} showExam />);
    const text = textOf(html);

    expect(text).toContain("Length");
    expect(text).toContain("How long it lasts, like 1h 30m");
    expect(html).toMatch(/<option value="midsem" selected="">Mid-sem<\/option>/);
    expect(tagWithId(html, "t-room")).toContain('value="LHC 1"');
    expect(tagWithId(html, "t-syllabus")).toMatch(/^<textarea/);
  });

  test("a quiz has a room and syllabus but no part; an assignment has none of them", () => {
    const quiz = renderHtml(<TaskFields idPrefix="t" values={values} onChange={onChange} courses={[]} missing={[]} showExam />);
    expect(tagWithId(quiz, "t-room")).not.toBe("");
    expect(tagWithId(quiz, "t-part")).toBe("");

    const assignment = renderHtml(
      <TaskFields idPrefix="t" values={{ ...values, kind: "assignment" }} onChange={onChange} courses={[]} missing={[]} showExam />,
    );
    expect(tagWithId(assignment, "t-room")).toBe("");
    expect(textOf(assignment)).toContain("Estimate");
  });

  test("quick add's preview leaves them out", () => {
    const html = renderHtml(<TaskFields idPrefix="t" values={{ ...values, kind: "exam" }} onChange={onChange} courses={[]} missing={[]} />);

    expect(tagWithId(html, "t-room")).toBe("");
  });
});
