import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadCurrentRating } from "./current";

let consoleError: MockInstance<typeof console.error>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe("loadCurrentRating", () => {
  it("is the rating after your latest rated round", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_rating_changes", () => jsonResponse([{ new_rating: 1470 }])));

    await expect(loadCurrentRating(supabase)).resolves.toBe(1470);
    const { params } = sent(fake, 0);
    expect([params.get("order"), params.get("limit")]).toEqual(["rated_at.desc", "1"]);
  });

  it("is null while you're unrated", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_rating_changes", () => jsonResponse([])));

    await expect(loadCurrentRating(supabase)).resolves.toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("is null, and logged, when it can't be read", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_rating_changes", refused("timeout", 500, "XX000")));

    await expect(loadCurrentRating(supabase)).resolves.toBeNull();
    expect(consoleError).toHaveBeenCalled();
  });
});
