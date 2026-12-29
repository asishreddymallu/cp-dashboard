import { describe, expect, it } from "vitest";
import { cellLabel, cellView, solveTime } from "./cells";

const cell = (points: number, rejected: number, time: number | null = null, preliminary = false) => ({ points, rejected, time, preliminary });

describe("cellView", () => {
  it("shows points and the solve time under CF rules", () => {
    expect(cellView(cell(496, 0, 240, true), "CF")).toEqual({ text: "496", time: "0:04", tone: "solved", preliminary: true });
    expect(cellView(cell(1424.6, 1, 3900), "CF")).toMatchObject({ text: "1425", time: "1:05" });
  });

  it("shows + and the failed tries under ICPC rules", () => {
    expect(cellView(cell(1, 0, 600), "ICPC")).toMatchObject({ text: "+", time: "0:10", tone: "solved" });
    expect(cellView(cell(1, 2, 600), "ICPC")).toMatchObject({ text: "+2" });
  });

  it("shows −n for a problem tried and not solved, and nothing for one not tried", () => {
    expect(cellView(cell(0, 3), "ICPC")).toEqual({ text: "\u22123", time: null, tone: "failed", preliminary: false });
    expect(cellView(cell(0, 0), "CF")).toEqual({ text: "", time: null, tone: "empty", preliminary: false });
  });
});

describe("cellLabel", () => {
  it.each([
    [cell(496, 0, 240, true), "CF", "A: 496 points at 0:04, on pretests"],
    [cell(1, 2, 600), "ICPC", "A: solved after 2 failed at 0:10"],
    [cell(1, 0, 600), "ICPC", "A: solved at 0:10"],
    [cell(0, 1), "ICPC", "A: 1 failed try"],
    [cell(0, 3), "CF", "A: 3 failed tries"],
    [cell(0, 0), "CF", "A: not tried"],
  ] as const)("says %j as %s", (value, kind, words) => {
    expect(cellLabel("A", cellView(value, kind), kind)).toBe(words);
  });
});

describe("solveTime", () => {
  it("reads hours and minutes from the start", () => {
    expect(solveTime(59)).toBe("0:00");
    expect(solveTime(7_260)).toBe("2:01");
  });
});
