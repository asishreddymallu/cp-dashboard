import { describe, expect, it } from "vitest";
import { AFTER_END_MS } from "./live";
import {
  AFTER_END_MS_CLIENT,
  firstPollIn,
  nextPollIn,
  POLL_AFTER_MS,
  POLL_RUNNING_MS,
  POLL_UPCOMING_MAX_MS,
  START_GRACE_MS,
} from "./polling";

const START = Date.parse("2026-12-29T14:35:00.000Z");
const VIEW = { startAt: START, durationS: 7200, phase: "CODING", takingPart: true };
const END = START + 7_200_000;

describe("nextPollIn", () => {
  it("polls every 30 s during the round, every 60 s after it until it's finished", () => {
    expect(nextPollIn(VIEW, START)).toBe(POLL_RUNNING_MS);
    expect(nextPollIn({ ...VIEW, phase: "SYSTEM_TEST" }, END)).toBe(POLL_AFTER_MS);
    expect(nextPollIn({ ...VIEW, phase: "FINISHED" }, END + 1)).toBeNull();
  });

  it("polls just after the start for a view opened before it, so the round's problems come without a reload", () => {
    expect(nextPollIn(VIEW, START - 10 * 60_000)).toBe(10 * 60_000 + START_GRACE_MS);
    expect(nextPollIn(VIEW, START - 1)).toBe(1 + START_GRACE_MS);
  });

  it("looks again within the hour for a round further off, as a timer can't wait weeks", () => {
    expect(nextPollIn(VIEW, START - 30 * 24 * 3_600_000)).toBe(POLL_UPCOMING_MAX_MS);
  });

  it("gives up when the server would", () => {
    expect(AFTER_END_MS_CLIENT).toBe(AFTER_END_MS);
    expect(nextPollIn({ ...VIEW, phase: "SYSTEM_TEST" }, END + AFTER_END_MS_CLIENT)).toBeNull();
  });
});

describe("firstPollIn", () => {
  it("polls at once when you open a running round you aren't in yet, so opening its view makes it yours", () => {
    expect(firstPollIn({ ...VIEW, takingPart: false }, START + 60_000)).toBe(0);
  });

  it("otherwise waits as nextPollIn does", () => {
    expect(firstPollIn(VIEW, START + 60_000)).toBe(POLL_RUNNING_MS);
    expect(firstPollIn({ ...VIEW, takingPart: false }, START - 1)).toBe(1 + START_GRACE_MS);
    expect(firstPollIn({ ...VIEW, takingPart: false, phase: "FINISHED" }, END + 1)).toBeNull();
  });
});
