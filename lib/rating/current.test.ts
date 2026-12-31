import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadCurrentRating, readCurrentRating } from "./current";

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

describe("readCurrentRating", () => {
  it("is the rating after your latest rated round, or null while you're unrated", async () => {
    const rated = supabaseWith(on("GET", "cp_rating_changes", () => jsonResponse([{ new_rating: 1470 }])));
    const unrated = supabaseWith(on("GET", "cp_rating_changes", () => jsonResponse([])));

    await expect(readCurrentRating(rated.supabase)).resolves.toBe(1470);
    await expect(readCurrentRating(unrated.supabase)).resolves.toBeNull();
  });

  it("throws, rather than reading as unrated, when it can't be read", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_rating_changes", refused("timeout", 500, "XX000")));

    await expect(readCurrentRating(supabase)).rejects.toThrow("Supabase couldn't read your rating: timeout");
  });

  it("throws when Supabase returns it in a shape it can't use", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_rating_changes", () => jsonResponse([{ new_rating: "high" }])));

    await expect(readCurrentRating(supabase)).rejects.toThrow("Supabase returned your rating in an unexpected shape.");
  });
});
