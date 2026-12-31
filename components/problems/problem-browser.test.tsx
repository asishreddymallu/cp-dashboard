import { describe, expect, test } from "vitest";
import { defaultFilters, NO_FILTERS, parseBrowse, type BrowseView } from "@/lib/problems/filters";
import type { BrowseLoad, ProblemRow, TagOption } from "@/lib/problems/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { Pagination } from "./pagination";
import { BrowserSkeleton, ProblemBrowser } from "./problem-browser";
import { ProblemRows } from "./problem-rows";

const TAGS: TagOption[] = [
  { tag: "dp", problems: 2593 },
  { tag: "greedy", problems: 3664 },
  { tag: "math", problems: 3588 },
];

function row(overrides: Partial<ProblemRow> = {}): ProblemRow {
  return {
    problemId: "1985F",
    name: "Final Boss",
    rating: 1500,
    tags: ["binary search", "greedy"],
    solvedCount: 20_345,
    status: "untried",
    wrongBeforeSolve: null,
    roundType: "div3",
    ...overrides,
  };
}

const page = (rows: ProblemRow[], overrides: Partial<{ total: number; page: number; pages: number }> = {}): BrowseLoad => ({
  ok: true,
  data: { rows, total: 1163, page: 1, pages: 24, ...overrides },
});

const mine: BrowseView = { filters: defaultFilters(1470), mode: "mine" };
const all: BrowseView = { filters: NO_FILTERS, mode: "all" };
/** A view for a query string, repeated keys kept as arrays, as Next hands them over. */
function custom(query: string): BrowseView {
  const params: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const had = params[key];
    params[key] = had === undefined ? value : [...(Array.isArray(had) ? had : [had]), value];
  }
  return parseBrowse(params, 1470, ["dp", "greedy", "math"]);
}

describe("ProblemRows", () => {
  test("lists a problem's id, name, first tags and solve count, rating chip and status, as one link into the workspace", () => {
    const html = renderHtml(<ProblemRows rows={[row()]} />);

    expect(html).toContain('href="/problems/1985F"');
    expect(visibleTextOf(html)).toBe("1985FFinal Bossbinary search · greedy · 20k solved1500Not tried");
    expect(html).toContain('title="Specialist"');
  });

  test("says your status in words: solved, or tried and not solved", () => {
    const solved = renderHtml(<ProblemRows rows={[row({ status: "solved" })]} />);
    const tried = renderHtml(<ProblemRows rows={[row({ status: "tried" })]} />);

    expect(textOf(solved)).toContain("Solved");
    expect(textOf(tried)).toContain("Tried");
    expect(textOf(tried)).not.toContain("Not tried");
  });

  test("shows four tags and counts the rest, and says so when there are none", () => {
    const many = renderHtml(<ProblemRows rows={[row({ tags: ["a", "b", "c", "d", "e", "f"] })]} />);
    const none = renderHtml(<ProblemRows rows={[row({ tags: [] })]} />);

    expect(textOf(many)).toContain("a · b · c · d · +2 · 20k solved");
    expect(textOf(none)).toContain("no tags · 20k solved");
  });

  test("calls an unrated problem unrated, and leaves out a solve count it doesn't have", () => {
    const html = renderHtml(<ProblemRows rows={[row({ rating: null, solvedCount: null })]} />);

    expect(textOf(html)).toContain("unrated");
    expect(textOf(html)).not.toContain("solved");
    expect(html).not.toContain("Specialist");
  });

  test("lets a long name wrap", () => {
    const html = renderHtml(<ProblemRows rows={[row({ name: "A".repeat(80) })]} />);

    expect(html).toMatch(/<span class="[^"]*break-words[^"]*">A{80}/);
    expect(html).not.toMatch(/class="[^"]*\btruncate\b/);
  });
});

describe("Pagination", () => {
  test("gives Previous and Next as links that keep the filters, and the page you're on", () => {
    const html = renderHtml(<Pagination view={custom("tag=dp&status=tried")} page={3} pages={24} />);

    expect(textOf(html)).toBe("PreviousPage 3 of 24Next");
    expect(html).toContain('href="/problems?tag=dp&amp;status=tried&amp;page=2"');
    expect(html).toContain('href="/problems?tag=dp&amp;status=tried&amp;page=4"');
  });

  test("keeps your level's defaults out of the page links, and the first page's link bare", () => {
    const html = renderHtml(<Pagination view={mine} page={2} pages={5} />);

    expect(html).toContain('href="/problems"');
    expect(html).toContain('href="/problems?page=3"');
  });

  test("turns off Previous on the first page and Next on the last, and is absent for one page", () => {
    const first = renderHtml(<Pagination view={all} page={1} pages={2} />);
    const last = renderHtml(<Pagination view={all} page={2} pages={2} />);

    expect(first).toMatch(/aria-disabled="true"[^>]*>Previous/);
    expect(last).toMatch(/aria-disabled="true"[^>]*>Next/);
    expect(renderHtml(<Pagination view={all} page={1} pages={1} />)).toBe("");
  });
});

describe("ProblemBrowser", () => {
  const render = (view: BrowseView, load: BrowseLoad, tags: TagOption[] | null = TAGS) =>
    renderHtml(<ProblemBrowser view={view} load={load} tags={tags} />);

  test("opens on your level, saying so and how to see everything", () => {
    const html = render(mine, page([row()]));

    expect(textOf(html)).toContain("Showing unsolved problems near your level (rated 1400–1700).");
    expect(html).toMatch(/<a[^>]*href="\/problems\?view=all"[^>]*>Clear filters<\/a>/);
    expect(textOf(html)).toContain("1,163 problems");
  });

  test("shows your level's defaults in the form, so submitting it changes only what you change", () => {
    const html = render(mine, page([row()]));

    expect(html).toMatch(/<option value="unsolved" selected="">Unsolved<\/option>/);
    expect(html).toMatch(/<option value="1400" selected="">1400<\/option>/);
    expect(html).toMatch(/<option value="1700" selected="">1700<\/option>/);
    expect(html).toMatch(/<form[^>]*action="\/problems"[^>]*method="get"/);
    expect(html).toContain('<input type="hidden" name="sort" value="rating"/>');
  });

  test("describes custom filters, with the same way out", () => {
    const html = render(custom("tag=dp&tag=greedy&match=all&min=1500&max=1700&status=tried"), page([row()]));

    expect(textOf(html)).toContain("Tried, not solved · rated 1500–1700 · dp + greedy");
    expect(html).toMatch(/<a[^>]*href="\/problems\?view=all"[^>]*>Clear filters<\/a>/);
    expect(html).toMatch(/<input[^>]*name="tag" checked="" value="dp"/);
    expect(html).toMatch(/<input[^>]*name="tag" value="math"\/>/);
    expect(html).toContain("<details open");
  });

  test("on the whole problemset, says so and offers the way back to your level", () => {
    const html = render(all, page([row()], { total: 11652 }));

    expect(textOf(html)).toContain("Showing the whole problemset.");
    expect(textOf(html)).toContain("11,652 problems");
    expect(html).toMatch(/<a[^>]*href="\/problems"[^>]*>Back to my level<\/a>/);
  });

  test("sorts with links that keep the filters, and turns the sort in use around", () => {
    const html = render(custom("tag=dp&sort=rating"), page([row()]));
    const sort = html.match(/<nav aria-label="Sort"[\s\S]*?<\/nav>/)?.[0] ?? "";

    expect(sort).toMatch(/aria-current="true"[^>]*>Rating/);
    expect(sort).toContain('href="/problems?tag=dp&amp;sort=rating-desc"');
    expect(sort).toContain('href="/problems?tag=dp&amp;sort=newest"');
    expect(spokenTextOf(sort)).toContain("Rating (ascending)");
  });

  test("keeps your level when sorting it, by making the defaults explicit", () => {
    const html = render(mine, page([row()]));

    expect(html).toContain('href="/problems?min=1400&amp;max=1700&amp;status=unsolved&amp;sort=newest"');
  });

  test("says when nothing matches, with Clear filters", () => {
    const html = render(custom("q=zzzz"), page([], { total: 0 }));

    expect(textOf(html)).toContain("No problems match these filters.");
    expect(html).toMatch(/<a[^>]*href="\/problems\?view=all"[^>]*>Clear filters<\/a>/);
    expect(html).not.toContain('aria-label="Pages"');
  });

  test("says why it couldn't read them", () => {
    const html = render(mine, { ok: false, error: "Couldn't read the problems: timeout" });

    expect(html).toContain('role="alert"');
    expect(textOf(html)).toContain("Couldn't read the problems: timeout");
  });

  test("keeps chosen tags in the form even when the tag list couldn't be read", () => {
    const html = render(custom("tag=dp&tag=math"), page([row()]), null);

    expect(html).toContain('<input type="hidden" name="tag" value="dp"/>');
    expect(html).toContain('<input type="hidden" name="tag" value="math"/>');
    expect(html).not.toContain("<details");
  });

  test("labels every control for a screen reader", () => {
    const html = render(mine, page([row()]));

    for (const id of ["browse-q", "browse-status", "browse-round", "browse-min", "browse-max", "browse-match"]) {
      expect(html).toContain(`<label for="${id}"`);
    }
  });

  test("holds its place with a skeleton the screen reader skips", () => {
    const html = renderHtml(<BrowserSkeleton />);

    expect(html).toContain('aria-hidden="true"');
    expect(textOf(html)).toBe("All problems");
  });
});
