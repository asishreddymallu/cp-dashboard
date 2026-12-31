import { describe, expect, it } from "vitest";
import {
  ALL_PROBLEMS_HREF,
  defaultFilters,
  filtersNothing,
  hasFilterParams,
  hrefFor,
  idPrefixOf,
  NO_FILTERS,
  PAGE_SIZE,
  parseBrowse,
  practiceHref,
  queryFor,
  sortLinks,
  toArgs,
  type BrowseView,
} from "./filters";

const TAGS = ["dp", "greedy", "math", "graphs"];
const parse = (query: string, rating: number | null = 1470) =>
  parseBrowse(Object.fromEntries(new URLSearchParams(query).entries()), rating, TAGS);
/** Like parse, but with repeated keys kept, as Next hands them over. */
function parseMany(query: string, rating: number | null = 1470) {
  const params: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const had = params[key];
    params[key] = had === undefined ? value : [...(Array.isArray(had) ? had : [had]), value];
  }
  return parseBrowse(params, rating, TAGS);
}

describe("defaultFilters", () => {
  it("is unsolved problems from your rating −100 to +300, in 100s, lowest rated first", () => {
    expect(defaultFilters(1470)).toEqual({ ...NO_FILTERS, min: 1400, max: 1700, status: "unsolved" });
    expect(defaultFilters(1500)).toMatchObject({ min: 1400, max: 1800 });
    expect(defaultFilters(1493)).toMatchObject({ min: 1400, max: 1700 });
  });

  it("stays within the ratings problems have, and has no range while you're unrated", () => {
    expect(defaultFilters(900)).toMatchObject({ min: 800, max: 1200 });
    expect(defaultFilters(3400)).toMatchObject({ min: 3300, max: 3500 });
    expect(defaultFilters(null)).toEqual({ ...NO_FILTERS, status: "unsolved" });
  });
});

describe("parseBrowse", () => {
  it("opens on your level when the URL has no filter, with only a page kept", () => {
    expect(parse("")).toEqual({ filters: defaultFilters(1470), mode: "mine" });
    expect(parse("page=3").filters.page).toBe(3);
    expect(parse("page=3").mode).toBe("mine");
    expect(parse("utm_source=x").mode).toBe("mine");
  });

  it("takes view=all as the whole problemset", () => {
    expect(parse("view=all")).toEqual({ filters: NO_FILTERS, mode: "all" });
    expect(parse("view=all&page=2").filters.page).toBe(2);
  });

  it("makes any filter key explicit, even an empty one, so a form with nothing set shows everything", () => {
    expect(hasFilterParams({ q: "" })).toBe(true);
    expect(hasFilterParams({ page: "2" })).toBe(false);
    expect(parse("q=&min=&max=&status=&round=&sort=rating")).toEqual({ filters: NO_FILTERS, mode: "all" });
  });

  it("reads every filter", () => {
    const view = parseMany("q=%20two%20%20sum&min=1500&max=1700&tag=dp&tag=greedy&match=all&status=tried&round=div2&sort=solved&page=4");

    expect(view).toEqual({
      mode: "custom",
      filters: {
        q: "two sum",
        min: 1500,
        max: 1700,
        tags: ["dp", "greedy"],
        match: "all",
        status: "tried",
        round: "div2",
        sort: "solved",
        page: 4,
      },
    });
  });

  it("makes sense of what it's given: clamps ratings, swaps a reversed range, drops what it doesn't know", () => {
    expect(parse("min=100&max=9000").filters).toMatchObject({ min: 800, max: 3500 });
    expect(parse("min=1700&max=1500").filters).toMatchObject({ min: 1500, max: 1700 });
    expect(parse("min=abc&max=-3&status=bogus&round=nope&sort=up&match=x").filters).toMatchObject({
      min: null,
      max: null,
      status: null,
      round: null,
      sort: "rating",
      match: "any",
    });
    expect(parseMany("tag=dp&tag=nonsense&tag=dp&tag=").filters.tags).toEqual(["dp"]);
    expect(parseMany(`tag=${"dp"}&q=${"x".repeat(200)}`).filters.q).toHaveLength(60);
  });

  it("keeps the page within 1 to 1000, and at most 10 tags", () => {
    expect(parse("q=a&page=0").filters.page).toBe(1);
    expect(parse("q=a&page=-2").filters.page).toBe(1);
    expect(parse("q=a&page=abc").filters.page).toBe(1);
    expect(parse("q=a&page=99999").filters.page).toBe(1000);
    expect(parse("q=a&page=5000").filters.page).toBe(1000);
    expect(parse("q=a&page=123456").filters.page).toBe(1);
    expect(parse("q=a&page=800").filters.page).toBe(800);
    const many = Array.from({ length: 12 }, (_, index) => `t${index}`);
    const tags = parseBrowse({ tag: many }, null, many).filters.tags;
    expect(tags).toHaveLength(10);
  });

  it("takes any tag when it has no list to check against", () => {
    expect(parseBrowse({ tag: "anything" }, null, null).filters.tags).toEqual(["anything"]);
  });
});

describe("queryFor and hrefFor", () => {
  const roundTrip = (view: BrowseView) => parse(queryFor(view));

  it("gives mine no filter keys, and a page after the first", () => {
    const mine = parse("");
    expect(queryFor(mine)).toBe("");
    expect(hrefFor(mine)).toBe("/problems");
    expect(hrefFor(mine, 3)).toBe("/problems?page=3");
    expect(roundTrip(mine)).toEqual(mine);
  });

  it("gives the whole problemset view=all, so it never falls back to your level", () => {
    const all = parse("view=all");
    expect(hrefFor(all)).toBe(ALL_PROBLEMS_HREF);
    expect(hrefFor(all, 2)).toBe("/problems?view=all&page=2");
    expect(roundTrip(all)).toEqual(all);
    expect(roundTrip(parse("sort=solved"))).toMatchObject({ mode: "all", filters: { sort: "solved" } });
  });

  it("carries every filter of a custom view, and reads it back the same", () => {
    const view = parseMany("q=sum&min=1500&max=1700&tag=dp&tag=greedy&match=all&status=tried&round=edu&sort=newest");

    expect(parseMany(queryFor(view))).toEqual(view);
    expect(queryFor(view)).toContain("tag=dp&tag=greedy");
    expect(queryFor(view)).not.toContain("page");
  });

  it("asks for the match only when it matters", () => {
    expect(queryFor(parseMany("tag=dp&match=all"))).not.toContain("match");
    expect(queryFor(parseMany("tag=dp&tag=math&match=all"))).toContain("match=all");
  });
});

describe("practiceHref", () => {
  it("is one tag at one rating, unsolved, most solved first, as a cell of the tag grid links to it", () => {
    const href = practiceHref("dp", 1500);

    expect(href).toBe("/problems?tag=dp&min=1500&max=1500&status=unsolved&sort=solved");
    const view = parseMany(href.split("?")[1] ?? "");
    expect(view.filters).toMatchObject({ tags: ["dp"], min: 1500, max: 1500, status: "unsolved", sort: "solved" });
  });

  it("encodes a tag with spaces", () => {
    expect(practiceHref("data structures", 1700)).toContain("tag=data+structures");
  });
});

describe("idPrefixOf", () => {
  it.each([
    ["1985F", "1985F"],
    ["1985 f", "1985F"],
    ["cf1985F", "1985F"],
    ["CF 1985 f", "1985F"],
    ["1985", "1985"],
    ["4a1", "4A1"],
    ["watermelon", null],
    ["two sum", null],
    ["12345678A", null],
    ["", null],
  ])("reads %j as %j", (typed, id) => {
    expect(idPrefixOf(typed)).toBe(id);
  });
});

describe("toArgs", () => {
  it("passes the filters to cp_browse_problems, null where one is off", () => {
    expect(toArgs(NO_FILTERS)).toEqual({
      p_min: null,
      p_max: null,
      p_tags: null,
      p_match: "any",
      p_status: null,
      p_round: null,
      p_id_prefix: null,
      p_name_part: null,
      p_sort: "rating",
      p_desc: false,
      p_limit: PAGE_SIZE,
      p_offset: 0,
    });
  });

  it("searches an id's start and a name's part with the same text", () => {
    expect(toArgs({ ...NO_FILTERS, q: "1985 f" })).toMatchObject({ p_id_prefix: "1985F", p_name_part: "1985 f" });
    expect(toArgs({ ...NO_FILTERS, q: "two sum" })).toMatchObject({ p_id_prefix: null, p_name_part: "two sum" });
  });

  it.each([
    ["rating", "rating", false],
    ["rating-desc", "rating", true],
    ["newest", "newest", true],
    ["oldest", "newest", false],
    ["solved", "solved", true],
    ["solved-asc", "solved", false],
  ] as const)("turns the %s sort into %s, descending %s", (sort, column, desc) => {
    expect(toArgs({ ...NO_FILTERS, sort })).toMatchObject({ p_sort: column, p_desc: desc });
  });

  it("offsets by page", () => {
    expect(toArgs({ ...NO_FILTERS, page: 3 })).toMatchObject({ p_limit: 50, p_offset: 100 });
    expect(toArgs({ ...NO_FILTERS, page: 1 }, 4)).toMatchObject({ p_offset: 150 });
  });

  it("knows when the filters filter nothing", () => {
    expect(filtersNothing({ ...NO_FILTERS, sort: "solved", page: 4 })).toBe(true);
    expect(filtersNothing({ ...NO_FILTERS, status: "solved" })).toBe(false);
  });
});

describe("sortLinks", () => {
  it("offers each sort in its natural direction, and the one in use turned around", () => {
    expect(sortLinks("rating")).toEqual([
      { label: "Rating", sort: "rating-desc", active: true, direction: "ascending" },
      { label: "Newest", sort: "newest", active: false, direction: null },
      { label: "Most solved", sort: "solved", active: false, direction: null },
    ]);
    expect(sortLinks("newest")[1]).toEqual({ label: "Newest", sort: "oldest", active: true, direction: "descending" });
    expect(sortLinks("solved-asc")[2]).toEqual({ label: "Most solved", sort: "solved", active: true, direction: "ascending" });
    expect(sortLinks("rating-desc")[0]).toMatchObject({ sort: "rating", direction: "descending" });
  });
});
