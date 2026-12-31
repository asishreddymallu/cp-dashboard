import { describe, expect, test } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { NewCourseForm, QuickCourse } from "./quick-course";

const saveCourse = async () => ({ ok: true as const, id: "x" });
const onAdded = async () => {};
const onCancel = () => {};

/** The opening tag of the input labelled `label`. */
function inputLabelled(html: string, label: string): string {
  const id = new RegExp(`<label for="([^"]+)"[^>]*>${label}</label>`).exec(html)?.[1];
  return html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] ?? "";
}

describe("QuickCourse", () => {
  test("offers to add the course the line named, as a button that doesn't submit quick add", () => {
    const html = renderHtml(<QuickCourse idPrefix="q" word="CA" courses={[]} saveCourse={saveCourse} onAdded={onAdded} />);

    expect(textOf(html)).toBe("Add CA as a course");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>/);
  });
});

describe("NewCourseForm", () => {
  test("asks for the code and the name, with the short name filled in from the line", () => {
    const html = renderHtml(
      <NewCourseForm idPrefix="q" word="CA" courses={[]} saveCourse={saveCourse} onAdded={onAdded} onCancel={onCancel} />,
    );

    expect(inputLabelled(html, "Code")).toContain('value=""');
    expect(inputLabelled(html, "Name")).toContain('value=""');
    expect(inputLabelled(html, "Short name")).toContain('value="CA"');
    expect(textOf(html)).toContain("Credits, professor and colour can be changed on Courses.");
  });

  test("fills in the code instead when the line named a course by its code", () => {
    const html = renderHtml(
      <NewCourseForm idPrefix="q" word="ma1110" courses={[]} saveCourse={saveCourse} onAdded={onAdded} onCancel={onCancel} />,
    );

    expect(inputLabelled(html, "Code")).toContain('value="MA1110"');
    expect(inputLabelled(html, "Short name")).toContain('value=""');
  });

  test("its buttons don't submit quick add's own form", () => {
    const html = renderHtml(
      <NewCourseForm idPrefix="q" word="CA" courses={[]} saveCourse={saveCourse} onAdded={onAdded} onCancel={onCancel} />,
    );

    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toContain('type="button"');
    expect(textOf(html)).toContain("Add courseCancel");
  });
});
