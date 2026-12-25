import { describe, expect, test } from "vitest";
import { classesAround, renderHtml, textOf } from "@/test/render";
import { StatTile } from "./stat-tile";

describe("StatTile", () => {
  test("pairs the label with its value in a description list", () => {
    const html = renderHtml(<StatTile label="Streak" value="6 days" />);

    expect(html).toMatch(/^<dl[\s>]/);
    expect(html).toMatch(/<dt[^>]*>Streak<\/dt>/);
    expect(html).toMatch(/<dd[^>]*>6 days<\/dd>/);
  });

  test("sets the label in 12 px muted and the value in 20 px semibold mono", () => {
    const html = renderHtml(<StatTile label="Solved this week" value={14} />);

    expect(classesAround(html, "Solved this week")).toEqual(
      expect.arrayContaining(["text-xs", "text-text-muted"]),
    );
    expect(classesAround(html, "14")).toEqual(
      expect.arrayContaining(["font-mono", "text-xl", "font-semibold"]),
    );
    expect(textOf(html)).toBe("Solved this week14");
  });

  test("takes an element as the value, such as a rank-coloured rating", () => {
    const html = renderHtml(
      <StatTile
        label="Codeforces rating"
        value={<span className="text-rank-specialist">1432</span>}
      />,
    );

    expect(html).toContain('<span class="text-rank-specialist">1432</span>');
  });
});
