import { describe, expect, test } from "vitest";
import { renderHtml, rootClasses, textOf } from "@/test/render";
import { RatingChange } from "./rating-change";

describe("RatingChange", () => {
  test.each([
    [38, "+38", "text-ok"],
    [-86, "\u221286", "text-bad"],
    [0, "±0", "text-text-muted"],
  ])("shows %i as %s, coloured %s: the sign says it without the colour", (change, text, tone) => {
    const html = renderHtml(<RatingChange change={change} />);

    expect(textOf(html)).toBe(text);
    expect(rootClasses(html)).toEqual([tone]);
  });

  test("puts the caller's classes first, and words for screen readers before the number", () => {
    const html = renderHtml(<RatingChange change={-86} className="text-meta" label=", last contest " />);

    expect(html).toBe('<span class="text-meta text-bad"><span class="sr-only">, last contest </span>\u221286</span>');
  });
});
