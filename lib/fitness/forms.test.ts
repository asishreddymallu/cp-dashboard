import { describe, expect, it } from "vitest";
import { parseKg, parseRest, parseSetReps, parseTargetReps, parseTargetSets } from "./forms";

const value = <T>(parsed: { ok: true; value: T } | { ok: false; error: string }) => (parsed.ok ? parsed.value : parsed.error);

describe("parseKg", () => {
  it("takes a dot or a comma, and blank as no weight", () => {
    expect(value(parseKg("62.5"))).toBe(62.5);
    expect(value(parseKg(" 62,5 "))).toBe(62.5);
    expect(value(parseKg("60"))).toBe(60);
    expect(value(parseKg(""))).toBeNull();
  });

  it("refuses 0, over 1000 kg, three decimals and words", () => {
    for (const text of ["0", "1000.5", "62.125", "sixty", "-5"]) expect(parseKg(text).ok).toBe(false);
    expect(value(parseKg("1000"))).toBe(1000);
  });
});

describe("parseSetReps", () => {
  it("takes 1 to 200 whole reps", () => {
    expect(value(parseSetReps("10"))).toBe(10);
    for (const text of ["0", "201", "8.5", ""]) expect(parseSetReps(text).ok).toBe(false);
  });
});

describe("parseTargetReps", () => {
  it("reads a count or a range, written with a hyphen, an en dash or 'to'", () => {
    expect(value(parseTargetReps("8"))).toEqual({ low: 8, high: null });
    expect(value(parseTargetReps("8-12"))).toEqual({ low: 8, high: 12 });
    expect(value(parseTargetReps("8 – 12"))).toEqual({ low: 8, high: 12 });
    expect(value(parseTargetReps("8 to 12"))).toEqual({ low: 8, high: 12 });
  });

  it("refuses a range that doesn't go up, 0, over 100 and words", () => {
    expect(value(parseTargetReps("12-8"))).toBe("A range ends above where it starts, like 8–12.");
    expect(parseTargetReps("8-8").ok).toBe(false);
    for (const text of ["0", "8-101", "lots", ""]) expect(parseTargetReps(text).ok).toBe(false);
  });
});

describe("parseTargetSets", () => {
  it("takes 1 to 10", () => {
    expect(value(parseTargetSets("4"))).toBe(4);
    for (const text of ["0", "11", "3.5"]) expect(parseTargetSets(text).ok).toBe(false);
  });
});

describe("parseRest", () => {
  it("reads seconds, a clock or minutes, and blank as 90 seconds", () => {
    expect(value(parseRest("90"))).toBe(90);
    expect(value(parseRest("90s"))).toBe(90);
    expect(value(parseRest("1:30"))).toBe(90);
    expect(value(parseRest("2 min"))).toBe(120);
    expect(value(parseRest("3m"))).toBe(180);
    expect(value(parseRest(""))).toBe(90);
  });

  it("keeps to 15 seconds to 10 minutes", () => {
    for (const text of ["10", "11 min", "0:05", "soon"]) expect(parseRest(text).ok).toBe(false);
    expect(value(parseRest("10:00"))).toBe(600);
  });
});
