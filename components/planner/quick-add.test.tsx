import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { QuickAdd } from "./quick-add";
import { QuickAddButton } from "./quick-add-button";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const save = async () => ({ ok: true as const, id: "x" });
const readCourses = async () => ({ ok: true as const, courses: [] });

describe("QuickAdd", () => {
  test("is a dialog labelled by its heading, with the line field labelled too", () => {
    const html = renderHtml(<QuickAdd save={save} readCourses={readCourses} saveCourse={save} />);

    const labelledBy = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<h2 id="${labelledBy}"[^>]*>Quick add</h2>`));
    const lineId = /<input[^>]*id="([^"]+)"[^>]*placeholder="DS assignment 3 fri 11:59pm"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<label for="${lineId}"[^>]*>One line</label>`));
    expect(textOf(html)).toContain("One linePaste");
  });

  test("loads chrono-node only when it opens: the component imports the parsers lazily", () => {
    const source = readFileSync(path.resolve(import.meta.dirname, "quick-add.tsx"), "utf8");

    // Type-only imports are erased; any other would put chrono-node in every page's first load.
    expect(source).not.toMatch(/^import (?!type )[^;]*from "@\/lib\/planner\/(?:quick-add|paste|dates)";/m);
    expect(source).toContain('import("@/lib/planner/quick-add")');
  });
});

describe("QuickAddButton", () => {
  test("says it answers to q", () => {
    expect(renderHtml(<QuickAddButton className="x">Add</QuickAddButton>)).toContain('aria-keyshortcuts="q"');
  });
});
