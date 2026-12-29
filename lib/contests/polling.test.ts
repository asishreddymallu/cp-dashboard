import { describe, expect, it } from "vitest";
import { AFTER_END_MS } from "./live";
import { AFTER_END_MS_CLIENT, nextPollIn, POLL_AFTER_MS, POLL_RUNNING_MS } from "./polling";

const START = Date.parse("2026-12-29T14:35:00.000Z");
const VIEW = { startAt: START, durationS: 7200, phase: "CODING" };
const END = START + 7_200_000;

describe("nextPollIn", () => {
  it("doesn't poll before the round, every 30 s during it, every 60 s after it until it's finished", () => {
    expect(nextPollIn(VIEW, START - 1)).toBeNull();
    expect(nextPollIn(VIEW, START)).toBe(POLL_RUNNING_MS);
    expect(nextPollIn({ ...VIEW, phase: "SYSTEM_TEST" }, END)).toBe(POLL_AFTER_MS);
    expect(nextPollIn({ ...VIEW, phase: "FINISHED" }, END + 1)).toBeNull();
  });

  it("gives up when the server would", () => {
    expect(AFTER_END_MS_CLIENT).toBe(AFTER_END_MS);
    expect(nextPollIn({ ...VIEW, phase: "SYSTEM_TEST" }, END + AFTER_END_MS_CLIENT)).toBeNull();
  });
});
