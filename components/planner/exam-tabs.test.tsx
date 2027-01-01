import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { ExamTabs } from "./exam-tabs";

const path = vi.hoisted(() => ({ current: "/exams/marks" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

describe("ExamTabs", () => {
  test("links the three pages and marks the current one", () => {
    const html = renderHtml(<ExamTabs />);

    expect(textOf(html)).toBe("ExamsMarksCGPA");
    expect(html).toMatch(/<a [^>]*href="\/exams\/marks"[^>]*aria-current="page"|<a [^>]*aria-current="page"[^>]*href="\/exams\/marks"/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });
});
