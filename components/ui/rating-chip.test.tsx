import { describe, expect, test } from "vitest";
import { renderHtml, rootClasses, textOf } from "@/test/render";
import { RatingChip } from "./rating-chip";

describe("RatingChip", () => {
  test("shows the rating in its band's text and border colours", () => {
    const html = renderHtml(<RatingChip rating={1700} />);

    expect(textOf(html)).toBe("1700");
    expect(rootClasses(html)).toEqual(
      expect.arrayContaining(["text-rank-expert", "border-rank-expert-border"]),
    );
  });

  test("names Codeforces' rank in its title, even where two ranks share a band", () => {
    const html = renderHtml(<RatingChip rating={2350} />);

    expect(html).toContain('title="International Master"');
    expect(rootClasses(html)).toContain("text-rank-master");
  });

  test("is a bordered mono chip with no fill", () => {
    const classes = rootClasses(renderHtml(<RatingChip rating={800} />));

    expect(classes).toEqual(
      expect.arrayContaining(["font-mono", "text-xs", "border", "rounded-chip", "text-rank-newbie"]),
    );
    expect(classes.some((name) => name.startsWith("bg-"))).toBe(false);
  });

  test("adds the caller's classes after its own, such as a font for a number in prose", () => {
    expect(rootClasses(renderHtml(<RatingChip rating={1432} variant="plain" className="font-mono" />))).toEqual([
      "text-rank-specialist",
      "font-mono",
    ]);
  });

  test("plain: only the number in its rank colour, sized by its surroundings", () => {
    const html = renderHtml(<RatingChip rating={1432} variant="plain" />);

    expect(textOf(html)).toBe("1432");
    expect(html).toContain('title="Specialist"');
    expect(rootClasses(html)).toEqual(["text-rank-specialist"]);
  });
});
