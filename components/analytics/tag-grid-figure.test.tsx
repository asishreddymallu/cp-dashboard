import { describe, expect, test } from "vitest";
import { buildTagGrid, type TagGrid, type TagRatingRow } from "@/lib/analytics/tag-grid";
import { classesAround, renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { tableBreakpoint, TagGridFigure } from "./tag-grid-figure";

function row(tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow {
  return { tag, rating, attempted, solved, wrong_before_solve: wrong };
}

// The weak cells: math at 1200 (none of 3 solved), greedy at 1000 (25%) and math at 800 (40%).
const ROWS = [
  row("math", 1200, 3, 0),
  row("dp", 1200, 2, 0),
  row("greedy", 800, 10, 9, 3),
  row("implementation", 900, 3, 3, 4),
  row("math", 800, 5, 2, 1),
  row("greedy", 1000, 4, 1, 2),
];

function figure(
  rows: TagRatingRow[] = ROWS,
  leftOut: Pick<TagGrid, "unrated" | "untagged"> = { unrated: 0, untagged: 0 },
): string {
  return renderHtml(<TagGridFigure grid={buildTagGrid(rows, leftOut)} />);
}

function part(html: string, pattern: RegExp): string {
  return html.match(pattern)?.[0] ?? "";
}

function items(list: string): string[] {
  return [...list.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(([, item]) => item ?? "");
}

/** The wide table's rows, each cell's visible text followed by "|". */
function tableRows(html: string): string[] {
  const table = part(html, /<table[\s\S]*?<\/table>/);
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, cells]) =>
    visibleTextOf((cells ?? "").replace(/<\/t[dh]>/g, "|")),
  );
}

/** The wide table's first cell whose visible text is `visible`: its classes and markup. */
function cell(html: string, visible: string): { classes: string[]; inner: string } {
  const found = [...html.matchAll(/<td class="([^"]*)">([\s\S]*?)<\/td>/g)].find(
    ([, , inner]) => visibleTextOf(inner ?? "") === visible,
  );
  return { classes: found?.[1]?.split(/\s+/) ?? [], inner: found?.[2] ?? "" };
}

describe("TagGridFigure", () => {
  test("sums the grid up: the tags tried and the problem ratings they span", () => {
    const html = figure();

    expect(visibleTextOf(part(html, /<p[^>]*>[\s\S]*?<\/p>/))).toBe(
      "4 tags tried, at problem ratings 800 to 1200",
    );
    expect(classesAround(html, "800")).toContain("text-rank-newbie");
    expect(classesAround(html, "1200")).toContain("text-rank-pupil");
  });

  test("speaks of one tag and one rating in the singular", () => {
    const html = figure([row("dp", 1500, 3, 1, 2)]);

    expect(visibleTextOf(part(html, /<p[^>]*>[\s\S]*?<\/p>/))).toBe("1 tag tried, at problem rating 1500");
  });

  test("lists the weakest cells above the grid, weakest first", () => {
    const html = figure();

    expect(textOf(part(html, /<h3[\s\S]*?<\/h3>/))).toBe("Weakest");
    expect(items(part(html, /<ol[\s\S]*?<\/ol>/)).map(textOf)).toEqual([
      "math at 1200: 0 of 3 solved (0%) Practise math at 1200",
      "greedy at 1000: 1 of 4 solved (25%), 2.0 wrong attempts per solve Practise greedy at 1000",
      "math at 800: 2 of 5 solved (40%), 0.5 wrong attempts per solve Practise math at 800",
    ]);
    expect(visibleTextOf(part(html, /<ol[\s\S]*?<\/ol>/))).toContain("0%) Practise");
    expect(part(html, /<ol[\s\S]*?<\/ol>/)).toContain(
      'href="/problems?tag=math&amp;min=1200&amp;max=1200&amp;status=unsolved&amp;sort=solved"',
    );
    expect(html.indexOf("<ol")).toBeLessThan(html.indexOf("<table"));
  });

  test("has no weakest list when no cell is weak", () => {
    const html = figure([row("greedy", 800, 10, 9, 3)]);

    expect(html).not.toContain("<ol");
    expect(textOf(html)).not.toContain("Weakest");
  });

  test("explains what each cell shows, and what its tint means", () => {
    const text = textOf(figure());

    expect(text).toContain("Each cell: solve rate, then wrong attempts per solve.");
    expect(text).toContain("under 40%40–60%over 60%");
  });

  test("draws a row per tag, most tried first, and a column per problem rating", () => {
    expect(tableRows(figure())).toEqual([
      "|800|900|1000|1100|1200|",
      "greedy14 tried|90%0.3||25%2.0weak|||",
      "math8 tried|40%0.5weak||||0%–weak|",
      "implementation3 tried||100%1.3||||",
      "dp2 tried|||||0%–|",
    ]);
  });

  test("keeps the rating headers in view while a long grid scrolls under them", () => {
    const head = part(figure(), /<thead>[\s\S]*?<\/thead>/);
    const headers = [...head.matchAll(/<th [^>]*class="([^"]*)"/g)].map(([, classes]) =>
      (classes ?? "").split(/\s+/),
    );

    expect(headers).toHaveLength(6);
    for (const classes of headers) {
      expect(classes).toEqual(expect.arrayContaining(["sticky", "top-0", "bg-bg"]));
    }
  });

  test("tints each cell by its solve rate: bad under 40%, warn up to 60%, ok above", () => {
    const html = figure();

    expect(cell(html, "90%0.3").classes).toContain("bg-ok/15");
    expect(cell(html, "40%0.5weak").classes).toContain("bg-warn/15");
    expect(cell(html, "25%2.0weak").classes).toContain("bg-bad/15");
  });

  test("marks a weak cell with the bad border, an icon and the word weak, never colour alone", () => {
    const html = figure();

    for (const visible of ["0%–weak", "25%2.0weak", "40%0.5weak"]) {
      const weak = cell(html, visible);
      expect(weak.classes).toEqual(expect.arrayContaining(["inset-ring", "inset-ring-bad-border"]));
      expect(weak.inner).toContain('data-icon="warn"');
    }
    expect(cell(html, "90%0.3").classes).not.toContain("inset-ring");
  });

  test("gives screen readers a caption and words around each number", () => {
    const html = figure();

    expect(part(html, /<table[\s\S]*?<\/table>/)).toContain(
      '<caption class="sr-only">Solve rate and wrong attempts per solve, by tag and problem rating</caption>',
    );
    expect(spokenTextOf(cell(html, "90%0.3").inner)).toBe(
      "Practise greedy at 800: 90% solved, 0.3 wrong attempts per solve",
    );
    expect(spokenTextOf(cell(html, "25%2.0weak").inner)).toBe(
      "Practise greedy at 1000: 25% solved, 2.0 wrong attempts per solve, weak",
    );
    expect(spokenTextOf(cell(html, "0%–weak").inner)).toBe("Practise math at 1200: 0% solved, weak");
    expect(spokenTextOf(cell(html, "0%–").inner)).toBe("Practise dp at 1200: 0% solved");
  });

  test("makes each cell a link to that tag's unsolved problems at that rating, most solved first, in the table and the blocks", () => {
    const html = figure();
    const href = 'href="/problems?tag=greedy&amp;min=1000&amp;max=1000&amp;status=unsolved&amp;sort=solved"';

    expect(part(html, /<table[\s\S]*?<\/table>/)).toContain(href);
    expect(part(html, /<ul class="flex flex-col divide-y[\s\S]*$/)).toContain(href);
    expect(cell(html, "25%2.0weak").inner).toMatch(/^<a [^>]*href="\/problems\?tag=greedy/);
  });

  test("links a tag with spaces in its name properly", () => {
    const html = figure([row("data structures", 1200, 4, 1)]);

    expect(html).toContain("tag=data+structures&amp;min=1200&amp;max=1200");
  });

  test("shows the table on wide cards and, on narrow ones, a block per tag with only the ratings it tried", () => {
    const html = figure();
    const blocks = part(html, /<ul class="[^"]*@3xl:hidden[\s\S]*<\/ul>/);
    const bands = (tag: string) =>
      items(part(blocks, new RegExp(`<ul aria-label="${tag} by problem rating"[\\s\\S]*?</ul>`))).map(
        spokenTextOf,
      );

    expect(part(html, /<table[^>]*>/)).toMatch(/class="hidden [^"]*@3xl:table/);
    expect([...blocks.matchAll(/<ul aria-label="([^"]+) by problem rating"/g)].map(([, tag]) => tag)).toEqual([
      "greedy",
      "math",
      "implementation",
      "dp",
    ]);
    expect(bands("greedy")).toEqual([
      "800: Practise greedy at 800: 90% solved, 0.3 wrong attempts per solve",
      "1000: Practise greedy at 1000: 25% solved, 2.0 wrong attempts per solve, weak",
    ]);
    expect(bands("dp")).toEqual(["1200: Practise dp at 1200: 0% solved"]);
  });

  test("lines the table's first column up with the text above it, despite the cell spacing", () => {
    const classes = part(figure(), /<table[^>]*>/).match(/class="([^"]*)"/)?.[1]?.split(" ") ?? [];

    expect(classes).toEqual(expect.arrayContaining(["-mx-0.5", "w-[calc(100%+4px)]"]));
  });

  test("keeps to the blocks when the ratings span more columns than any card can hold", () => {
    const html = figure([row("dp", 800, 1, 1), row("dp", 3100, 1, 1)]);

    expect(html).not.toContain("<table");
    expect(part(html, /<ul class="[^"]*"/)).not.toContain("hidden");
  });

  test("says how many tried problems it leaves out: unrated ones, and rated ones with no topic tag", () => {
    expect(textOf(figure(ROWS, { unrated: 3, untagged: 0 }))).toContain(
      "Not shown: 3 tried problems without a Codeforces rating.",
    );
    expect(textOf(figure(ROWS, { unrated: 1, untagged: 2 }))).toContain(
      "Not shown: 1 tried problem without a Codeforces rating, and 2 with no topic tag.",
    );
    expect(textOf(figure(ROWS))).not.toContain("Not shown");
  });
});

describe("tableBreakpoint", () => {
  test.each([
    [5, 0, "@3xl:table"],
    [14, 1, "@3xl:table"],
    [16, 1, "@4xl:table"],
    [19, 1, "@5xl:table"],
    [22, 1, "@6xl:table"],
  ] as const)("shows %s rating columns, %s with a weak cell, as a table from %s", (columns, weak, table) => {
    expect(tableBreakpoint(columns, weak)?.table).toBe(table);
  });

  test("hides the blocks from the same card width the table shows at", () => {
    expect(tableBreakpoint(16, 1)?.blocks).toBe("@4xl:hidden");
  });

  test("keeps to the blocks when no card is wide enough for every column", () => {
    expect(tableBreakpoint(24, 1)).toBeNull();
  });
});
