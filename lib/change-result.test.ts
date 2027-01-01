import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { dayText, invalid, optionalText, settle, timeText } from "./change-result";
import { NOT_THERE, first } from "./supabase/written";

describe("settle", () => {
  it("passes a written row's id through", () => {
    expect(settle({ ok: true, id: "r1" }, "[test]")).toEqual({ ok: true, id: "r1" });
  });

  it("puts a known constraint in words, and logs the raw failure under its tag", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const change = settle({ ok: false, error: "duplicate", constraint: "x_once" }, "[test]", (name) =>
      name === "x_once" ? "That's there already." : null,
    );
    expect(change).toEqual({ ok: false, error: "That's there already." });
    expect(log).toHaveBeenCalledWith("[test] write failed:", "duplicate");
    log.mockRestore();
  });

  it("says why for anything else, and keeps NOT_THERE as it is", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(settle({ ok: false, error: "boom", constraint: null }, "[test]")).toEqual({ ok: false, error: "Couldn't save it: boom" });
    expect(settle({ ok: false, error: NOT_THERE, constraint: null }, "[test]")).toEqual({ ok: false, error: NOT_THERE });
    log.mockRestore();
  });
});

describe("invalid", () => {
  it("shows zod's first message, or the fallback", () => {
    const parsed = z.object({ a: z.string({ error: "Give a." }) }).safeParse({});
    expect(parsed.success ? null : invalid(parsed.error, "Nope.")).toEqual({ ok: false, error: "Give a." });
    expect(invalid(new z.ZodError([]), "Nope.")).toEqual({ ok: false, error: "Nope." });
  });
});

describe("the form fields", () => {
  it("reads optional text trimmed, with empty as none", () => {
    const text = optionalText(5, "Too long.");
    expect(text.parse("  hi  ")).toBe("hi");
    expect(text.parse("   ")).toBeNull();
    expect(text.safeParse("toolong").success).toBe(false);
  });

  it("takes only real days and times", () => {
    const day = dayText("Not a day.");
    expect(day.safeParse("2027-01-04").success).toBe(true);
    expect(day.safeParse("2027-02-30").success).toBe(false);
    expect(day.safeParse("4 Jan").success).toBe(false);
    const time = timeText("Not a time.");
    expect(time.safeParse("07:15").success).toBe(true);
    expect(time.safeParse("24:00").success).toBe(false);
  });
});

describe("first", () => {
  it("answers with an update's first row, or NOT_THERE when it matched none", () => {
    expect(first({ data: [{ id: "r1" }], error: null, status: 200 })).toEqual({ ok: true, id: "r1" });
    expect(first({ data: [], error: null, status: 200 })).toEqual({ ok: false, error: NOT_THERE, constraint: null });
  });
});
