import { describe, expect, it } from "vitest";
import {
  IDLE,
  OVERTIME_SHOWN_MS,
  formatLeft,
  formatOver,
  loadRest,
  restPhase,
  restReducer,
  saveRest,
  type RestTimer,
} from "./rest-timer";

const NOW = 1_000_000;
const start = (seconds: number, now = NOW) => restReducer(IDLE, { type: "start", now, seconds, label: "Bench press · set 2 of 4" });
const endsAt = (state: RestTimer) => (state.kind === "resting" ? state.endsAt : null);

describe("the rest timer", () => {
  it("starts for the exercise's rest, kept between 15 seconds and 10 minutes", () => {
    expect(endsAt(start(90))).toBe(NOW + 90_000);
    expect(endsAt(start(5))).toBe(NOW + 15_000);
    expect(endsAt(start(900))).toBe(NOW + 600_000);
  });

  it("restarts when the next set is logged", () => {
    expect(endsAt(restReducer(start(90), { type: "start", now: NOW + 30_000, seconds: 120, label: "Next" }))).toBe(NOW + 150_000);
  });

  it("moves by ±15 s, never before now or past 10 minutes from now", () => {
    const resting = start(90);
    expect(endsAt(restReducer(resting, { type: "adjust", now: NOW, seconds: 15 }))).toBe(NOW + 105_000);
    expect(endsAt(restReducer(resting, { type: "adjust", now: NOW + 80_000, seconds: -15 }))).toBe(NOW + 80_000);
    expect(endsAt(restReducer(start(600), { type: "adjust", now: NOW, seconds: 15 }))).toBe(NOW + 600_000);
  });

  it("gives 15 more seconds from now when +15 s is pressed after zero", () => {
    expect(endsAt(restReducer(start(90), { type: "adjust", now: NOW + 100_000, seconds: 15 }))).toBe(NOW + 115_000);
  });

  it("stops on Skip, and ignores adjusting when idle", () => {
    expect(restReducer(start(90), { type: "skip" })).toEqual(IDLE);
    expect(restReducer(IDLE, { type: "adjust", now: NOW, seconds: 15 })).toBe(IDLE);
  });

  it("counts down, then counts the overtime for 10 minutes, then is done", () => {
    const resting = start(90);
    expect(restPhase(resting, NOW + 30_000)).toEqual({ phase: "counting", leftMs: 60_000 });
    expect(restPhase(resting, NOW + 102_000)).toEqual({ phase: "over", overMs: 12_000 });
    expect(restPhase(resting, NOW + 90_000 + OVERTIME_SHOWN_MS + 1)).toEqual({ phase: "idle" });
    expect(restPhase(IDLE, NOW)).toEqual({ phase: "idle" });
  });

  it("writes the time left rounded up and the overtime rounded down", () => {
    expect([formatLeft(90_000), formatLeft(89_001), formatLeft(500), formatLeft(0)]).toEqual(["1:30", "1:30", "0:01", "0:00"]);
    expect([formatOver(12_900), formatOver(61_000)]).toEqual(["+0:12", "+1:01"]);
  });
});

describe("the timer in sessionStorage", () => {
  it("comes back as it was while it runs or is in overtime", () => {
    const resting = start(90);
    expect(loadRest(saveRest(resting), NOW + 10_000)).toEqual(resting);
    expect(loadRest(saveRest(resting), NOW + 200_000)).toEqual(resting);
  });

  it("is idle when missing, malformed, long over, or further ahead than any rest", () => {
    expect(loadRest(null, NOW)).toBe(IDLE);
    expect(loadRest("{not json", NOW)).toBe(IDLE);
    expect(loadRest(JSON.stringify({ kind: "resting", endsAt: "soon", label: "x" }), NOW)).toBe(IDLE);
    expect(loadRest(saveRest(IDLE), NOW)).toBe(IDLE);
    expect(loadRest(saveRest(start(90)), NOW + 90_000 + OVERTIME_SHOWN_MS + 1)).toBe(IDLE);
    expect(loadRest(saveRest(start(90, NOW + 3_600_000)), NOW)).toBe(IDLE);
  });
});
