import { describe, expect, test } from "vitest";
import { classesAround, renderHtml, textOf } from "@/test/render";
import { PageHeader } from "./page-header";

describe("PageHeader", () => {
  test("the title is the page's h1, at the DESIGN.md page-title style", () => {
    const html = renderHtml(<PageHeader title="Problems" />);

    expect(html).toMatch(/<h1[^>]*>Problems<\/h1>/);
    expect(classesAround(html, "Problems")).toEqual(
      expect.arrayContaining(["text-3xl", "font-semibold", "tracking-[-0.01em]"]),
    );
  });

  test("shows the meta line above the title in muted text", () => {
    const html = renderHtml(<PageHeader title="Today" meta="Thursday, 24 December" />);

    expect(textOf(html)).toBe("Thursday, 24 DecemberToday");
    expect(classesAround(html, "Thursday, 24 December")).toContain("text-text-muted");
  });

  test("puts the aside, such as stat tiles, after the title", () => {
    const html = renderHtml(<PageHeader title="Today" aside={<span>tiles</span>} />);

    expect(textOf(html)).toBe("Todaytiles");
  });

  test("without meta or aside it renders only the title, with no empty wrappers", () => {
    const html = renderHtml(<PageHeader title="Contests" />);

    expect(html).not.toContain("<p");
    expect(html.match(/<div/g)).toHaveLength(1);
    expect(textOf(html)).toBe("Contests");
  });
});
