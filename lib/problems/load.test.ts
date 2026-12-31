import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { NO_FILTERS, PAGE_SIZE } from "./filters";
import { loadBrowse, loadTagOptions } from "./load";

const row = (id: string, total: number, overrides: Record<string, unknown> = {}) => ({
  problem_id: id,
  contest_id: "1985",
  problem_index: "F",
  name: `Problem ${id}`,
  rating: 1500,
  tags: ["dp"],
  solved_count: 20000,
  status: "untried",
  wrong_before_solve: null,
  round_type: "div2",
  total,
  ...overrides,
});

let consoleError: MockInstance<typeof console.error>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe("loadBrowse", () => {
  it("reads one page through cp_browse_problems, and says how many pages there are", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "rpc/cp_browse_problems", () => jsonResponse([row("1985F", 120, { status: "solved", wrong_before_solve: 2 })])),
    );

    const load = await loadBrowse(supabase, { ...NO_FILTERS, tags: ["dp"], page: 2 });

    expect(load).toEqual({
      ok: true,
      data: {
        rows: [
          {
            problemId: "1985F",
            name: "Problem 1985F",
            rating: 1500,
            tags: ["dp"],
            solvedCount: 20000,
            status: "solved",
            wrongBeforeSolve: 2,
            roundType: "div2",
          },
        ],
        total: 120,
        page: 2,
        pages: 3,
      },
    });
    expect(sent(fake, 0).body).toMatchObject({ p_tags: ["dp"], p_limit: PAGE_SIZE, p_offset: PAGE_SIZE });
  });

  it("falls back to the last page when the page asked for is past it", async () => {
    let calls = 0;
    const { supabase, fake } = supabaseWith(
      on("POST", "rpc/cp_browse_problems", () => {
        calls += 1;
        // The page asked for (9) is empty; page 1 holds the total (120 → 3 pages); then page 3.
        return jsonResponse(calls === 1 ? [] : calls === 2 ? [row("1A", 120)] : [row("3C", 120)]);
      }),
    );

    const load = await loadBrowse(supabase, { ...NO_FILTERS, page: 9 });

    expect(load).toMatchObject({ ok: true, data: { page: 3, pages: 3, total: 120, rows: [{ problemId: "3C" }] } });
    expect(fake.calls).toHaveLength(3);
    expect(sent(fake, 2).body).toMatchObject({ p_offset: 100 });
  });

  it("is one empty page when nothing matches, however far the page asked for", async () => {
    const { supabase } = supabaseWith(on("POST", "rpc/cp_browse_problems", () => jsonResponse([])));

    await expect(loadBrowse(supabase, { ...NO_FILTERS, page: 4 })).resolves.toEqual({
      ok: true,
      data: { rows: [], total: 0, page: 1, pages: 1 },
    });
  });

  it("says why when it can't read them, and logs it", async () => {
    const { supabase } = supabaseWith(on("POST", "rpc/cp_browse_problems", refused("function does not exist", 404, "42883")));

    await expect(loadBrowse(supabase, NO_FILTERS)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the problems: function does not exist",
    });
    expect(consoleError).toHaveBeenCalled();
  });

  it("says when the rows come back in a shape it can't use", async () => {
    const { supabase } = supabaseWith(on("POST", "rpc/cp_browse_problems", () => jsonResponse([row("1A", 1, { status: "maybe" })])));

    await expect(loadBrowse(supabase, NO_FILTERS)).resolves.toMatchObject({ ok: false });
  });
});

describe("loadTagOptions", () => {
  it("lists the tags with their problem counts, A to Z", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_problem_tag_counts", () => jsonResponse([{ tag: "dp", problems: 2593 }, { tag: "greedy", problems: 3664 }])),
    );

    await expect(loadTagOptions(supabase)).resolves.toEqual({
      ok: true,
      tags: [{ tag: "dp", problems: 2593 }, { tag: "greedy", problems: 3664 }],
    });
    expect(sent(fake, 0).params.get("order")).toBe("tag.asc");
  });

  it("says why when it can't", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_problem_tag_counts", refused("permission denied")));

    await expect(loadTagOptions(supabase)).resolves.toEqual({ ok: false, error: "Couldn't read the tags: permission denied" });
  });
});
