import { describe, expect, it } from "vitest";
import { isSettled, needsRead, SETTLE_AFTER_MS } from "./settling";

const END = Date.parse("2026-12-29T17:35:00.000Z");
const at = (ms: number) => new Date(ms).toISOString();
const read = (ms: number, phase = "FINISHED") => ({ phase, fetchedAt: at(ms) });

describe("isSettled", () => {
  it("is a table read with the round finished at least 2 days after its end", () => {
    expect(SETTLE_AFTER_MS).toBe(2 * 24 * 3_600_000);
    expect(isSettled(read(END + SETTLE_AFTER_MS), END)).toBe(true);
    expect(isSettled(read(END + SETTLE_AFTER_MS + 3_600_000), END)).toBe(true);
  });

  it("isn't one read sooner, before the round finished, or never", () => {
    expect(isSettled(read(END + SETTLE_AFTER_MS - 1), END)).toBe(false);
    expect(isSettled(read(END + 3 * SETTLE_AFTER_MS, "SYSTEM_TEST"), END)).toBe(false);
    expect(isSettled({ phase: "FINISHED", fetchedAt: null }, END)).toBe(false);
    expect(isSettled(null, END)).toBe(false);
  });
});

describe("needsRead", () => {
  it("wants a table that hasn't been read since the round finished", () => {
    expect(needsRead(null, END, END + 60_000)).toBe(true);
    expect(needsRead(read(END - 1_000, "CODING"), END, END + 60_000)).toBe(true);
    expect(needsRead(read(END + 60_000, "SYSTEM_TEST"), END, END + 120_000)).toBe(true);
  });

  it("holds a table read after the finish until the 2 days are up, then wants it once more", () => {
    const first = read(END + 3_600_000);

    expect(needsRead(first, END, END + 24 * 3_600_000)).toBe(false);
    expect(needsRead(first, END, END + SETTLE_AFTER_MS - 1)).toBe(false);
    expect(needsRead(first, END, END + SETTLE_AFTER_MS)).toBe(true);
  });

  it("is done with a settled table", () => {
    expect(needsRead(read(END + SETTLE_AFTER_MS + 60_000), END, END + 10 * SETTLE_AFTER_MS)).toBe(false);
  });
});
