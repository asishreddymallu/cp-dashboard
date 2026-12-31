import { describe, expect, it } from "vitest";
import { NO_FILTERS, type BrowseFilters } from "./filters";
import { describeFilters, describeRange, formatCount, formatSolved, visibleTags } from "./format";

describe("formatCount", () => {
  it.each([[0, "0"], [999, "999"], [1000, "1,000"], [11652, "11,652"], [1234567, "1,234,567"]])("writes %d as %s", (n, text) => {
    expect(formatCount(n)).toBe(text);
  });
});

describe("formatSolved", () => {
  it.each([
    [0, "0"],
    [412, "412"],
    [999, "999"],
    [1000, "1k"],
    [4139, "4.1k"],
    [9999, "9.9k"],
    [25281, "25k"],
    [766002, "766k"],
    [1234567, "1.2M"],
    [2000000, "2M"],
  ])("writes %d as %s", (n, text) => {
    expect(formatSolved(n)).toBe(text);
  });
});

describe("visibleTags", () => {
  it("shows the first few and counts the rest", () => {
    expect(visibleTags(["a", "b", "c", "d", "e", "f"])).toEqual({ shown: ["a", "b", "c", "d"], more: 2 });
    expect(visibleTags(["a", "b"])).toEqual({ shown: ["a", "b"], more: 0 });
    expect(visibleTags([])).toEqual({ shown: [], more: 0 });
  });
});

describe("describeRange", () => {
  it("says a range, one end of it, one level, or nothing", () => {
    expect(describeRange(1400, 1700)).toBe("rated 1400–1700");
    expect(describeRange(1500, 1500)).toBe("rated 1500");
    expect(describeRange(1400, null)).toBe("rated 1400 and up");
    expect(describeRange(null, 1700)).toBe("rated up to 1700");
    expect(describeRange(null, null)).toBeNull();
  });
});

describe("describeFilters", () => {
  it("lists what's filtered, in the words of the form", () => {
    const filters: BrowseFilters = {
      ...NO_FILTERS,
      status: "unsolved",
      min: 1400,
      max: 1700,
      tags: ["dp", "greedy"],
      round: "div2",
      q: "two sum",
    };

    expect(describeFilters(filters)).toBe("Unsolved · rated 1400–1700 · dp or greedy · Div. 2 · “two sum”");
    expect(describeFilters({ ...filters, match: "all" })).toContain("dp + greedy");
  });

  it("says so when nothing is", () => {
    expect(describeFilters(NO_FILTERS)).toBe("No filters");
  });
});
