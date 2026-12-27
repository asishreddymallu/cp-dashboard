import { describe, expect, test } from "vitest";
import { classesAround, renderHtml, textOf } from "@/test/render";
import { LeftOutNote } from "./left-out-note";

describe("LeftOutNote", () => {
  test("counts the problems without a Codeforces rating, some of which never get one", () => {
    expect(textOf(renderHtml(<LeftOutNote done="tried" unrated={3} />))).toBe(
      "Not shown: 3 tried problems without a Codeforces rating.",
    );
    expect(textOf(renderHtml(<LeftOutNote done="solved" unrated={1} />))).toBe(
      "Not shown: 1 solved problem without a Codeforces rating.",
    );
  });

  test("counts rated problems with no topic tag, alone or after the unrated ones", () => {
    expect(textOf(renderHtml(<LeftOutNote done="tried" unrated={0} untagged={1} />))).toBe(
      "Not shown: 1 tried problem with no topic tag.",
    );
    expect(textOf(renderHtml(<LeftOutNote done="tried" unrated={3} untagged={2} />))).toBe(
      "Not shown: 3 tried problems without a Codeforces rating, and 2 with no topic tag.",
    );
  });

  test("sets each count in the code font", () => {
    const html = renderHtml(<LeftOutNote done="tried" unrated={3} untagged={2} />);

    expect(classesAround(html, "3")).toContain("font-mono");
    expect(classesAround(html, "2")).toContain("font-mono");
  });

  test("says nothing when nothing is left out", () => {
    expect(renderHtml(<LeftOutNote done="tried" unrated={0} untagged={0} />)).toBe("");
    expect(renderHtml(<LeftOutNote done="solved" unrated={0} />)).toBe("");
  });
});
