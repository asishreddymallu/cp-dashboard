import { describe, expect, test } from "vitest";
import { classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { Card } from "./card";

describe("Card", () => {
  test("a titled card is a section labelled by its h2", () => {
    const html = renderHtml(
      <Card title="Upsolve queue">
        <p>rows</p>
      </Card>,
    );
    const labelledBy = html.match(/^<section[^>]*\saria-labelledby="([^"]+)"/)?.[1];

    expect(labelledBy).toBeDefined();
    expect(html).toContain(`<h2 id="${labelledBy}"`);
    expect(textOf(html)).toBe("Upsolve queuerows");
  });

  test("shows the meta note in muted text beside the title", () => {
    const html = renderHtml(
      <Card title="Upsolve queue" meta="Tried in a contest, not solved yet">
        <p>rows</p>
      </Card>,
    );

    expect(textOf(html)).toBe("Upsolve queueTried in a contest, not solved yetrows");
    expect(classesAround(html, "Tried in a contest, not solved yet")).toContain("text-text-muted");
  });

  test("has the DESIGN.md border and 12 px radius", () => {
    const html = renderHtml(
      <Card>
        <p>rows</p>
      </Card>,
    );

    expect(rootClasses(html)).toEqual(
      expect.arrayContaining(["border", "border-border", "rounded-card"]),
    );
  });

  test("clips its content to its corners without becoming a scroll container, so sticky content still sticks", () => {
    const html = renderHtml(
      <Card>
        <p>rows</p>
      </Card>,
    );

    expect(rootClasses(html)).toContain("overflow-clip");
    expect(rootClasses(html)).not.toContain("overflow-hidden");
  });

  test("without a title it has no header and no label", () => {
    const html = renderHtml(
      <Card>
        <p>rows</p>
      </Card>,
    );

    expect(html).not.toContain("<h2");
    expect(html).not.toContain("aria-labelledby");
    expect(textOf(html)).toBe("rows");
  });
});
