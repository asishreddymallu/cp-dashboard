import { describe, expect, test, vi } from "vitest";
import type { Course } from "@/lib/planner/model";
import { renderHtml } from "@/test/render";
import { CourseForm } from "./course-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

const save = async () => ({ ok: true as const, id: "x" });
const DS: Course = {
  id: "ds",
  code: "CS2233",
  name: "Data Structures",
  shortName: "DS",
  credits: 3,
  professor: null,
  colour: "blue",
  slot: null,
  segmentFrom: 1,
  segmentTo: 3,
  room: null,
  archivedAt: null,
};

/** The opening tag of the input or select named `name`. */
const field = (html: string, name: string) => html.match(new RegExp(`<(?:input|select)[^>]*name="${name}"[^>]*>`))?.[0] ?? "";
/** The opening tag of the colour radio for `colour`, whatever order its attributes come in. */
const radio = (html: string, colour: string) => html.match(new RegExp(`<input[^>]*value="${colour}"[^>]*>`))?.[0] ?? "";

describe("CourseForm", () => {
  test("labels every field, and marks the ones a course needs", () => {
    const html = renderHtml(<CourseForm course={null} courses={[]} save={save} />);

    for (const [name, label] of [
      ["code", "Code"],
      ["name", "Name"],
      ["shortName", "Short name"],
      ["credits", "Credits"],
      ["professor", "Professor"],
      ["slot", "Slot"],
      ["segmentFrom", "First segment"],
      ["segmentTo", "Last segment"],
      ["room", "Room"],
    ]) {
      const id = /id="([^"]+)"/.exec(field(html, name))?.[1];
      expect(html, name).toMatch(new RegExp(`<label[^>]*for="${id}"[^>]*>${label}`));
    }
    for (const name of ["code", "name", "shortName"]) expect(field(html, name)).toContain("required");
  });

  test("a new course starts on the next free colour, each colour named in words", () => {
    const html = renderHtml(<CourseForm course={null} courses={[DS]} save={save} />);

    expect(radio(html, "orange")).toContain('checked=""');
    expect(radio(html, "blue")).not.toContain("checked");
    expect(html).toContain(">Orange<");
  });

  test("editing offers Delete; adding doesn't", () => {
    const remove = async () => ({ ok: false as const, error: "This course has marks: delete them first." });

    expect(renderHtml(<CourseForm course={DS} courses={[DS]} save={save} remove={remove} />)).toMatch(/<button type="button"[^>]*>Delete<\/button>/);
    expect(renderHtml(<CourseForm course={null} courses={[DS]} save={save} remove={remove} />)).not.toContain(">Delete<");
  });

  test("editing fills in the course as it is", () => {
    const html = renderHtml(<CourseForm course={DS} courses={[DS]} save={save} />);

    expect(field(html, "code")).toContain('value="CS2233"');
    expect(field(html, "credits")).toContain('value="3"');
    expect(radio(html, "blue")).toContain('checked=""');
    expect(html).toMatch(/<option value="3" selected="">3<\/option>/);
  });
});
