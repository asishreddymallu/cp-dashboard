import { describe, expect, it } from "vitest";
import { AFTER_END_MS } from "./live";
import type { StandingsTable } from "./live-protocol";
import { SETTLE_AFTER_MS } from "./settling";
import {
  AFTER_END_MS_CLIENT,
  firstPollIn,
  nextPollIn,
  pollWait,
  POLL_AFTER_MS,
  POLL_RUNNING_MS,
  POLL_UPCOMING_MAX_MS,
  START_GRACE_MS,
  type PollView,
} from "./polling";

const START = Date.parse("2026-12-29T14:35:00.000Z");
const END = START + 7_200_000;
const PROBLEM = {
  problemId: "2301A",
  index: "A",
  name: "First",
  points: 500,
  status: "none",
  wrongAttempts: 0,
  failedTest1: 0,
} as const;
const TABLE: StandingsTable = {
  problems: ["A"],
  lines: [],
  fetchedAt: new Date(END).toISOString(),
  final: true,
  settled: true,
  error: null,
  friendsFrom: "none",
};
const VIEW: PollView = {
  startAt: START,
  durationS: 7200,
  phase: "CODING",
  takingPart: true,
  problems: [PROBLEM],
  standings: null,
};
/** A finished round, as the view holds it once everything is read. */
const READ: PollView = { ...VIEW, phase: "FINISHED", standings: TABLE };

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
    expect(firstPollIn({ ...READ, takingPart: false }, END + 1)).toBeNull();
  });

  it("reads a finished round you were in at once when its problems or final table aren't here yet", () => {
    const finished = { ...VIEW, phase: "FINISHED" };

    expect(firstPollIn({ ...finished, problems: [] }, END + 60_000)).toBe(0);
    expect(firstPollIn({ ...finished, standings: null }, END + 60_000)).toBe(0);
    expect(firstPollIn({ ...finished, standings: { ...TABLE, final: false } }, END + 60_000)).toBe(0);
    expect(firstPollIn({ ...VIEW, phase: "SYSTEM_TEST", standings: null }, END + 60_000)).toBe(0);
  });

  it("reads a finished round once more when it's opened 2 days or more after its end and the table isn't settled yet", () => {
    const unsettled = { ...READ, standings: { ...TABLE, settled: false } };

    expect(firstPollIn(unsettled, END + SETTLE_AFTER_MS - 1)).toBeNull();
    expect(firstPollIn(unsettled, END + SETTLE_AFTER_MS)).toBe(0);
  });

  it("leaves a finished round alone once its problems and final table are here", () => {
    expect(firstPollIn(READ, END + 60_000)).toBeNull();
  });

  it("reads nothing for a finished round you weren't in, as the server reads no standings for it", () => {
    expect(firstPollIn({ ...VIEW, phase: "FINISHED", takingPart: false, problems: [] }, END + 60_000)).toBeNull();
  });
});

describe("pollWait", () => {
  it("is nextPollIn's wait while there is one", () => {
    expect(pollWait(VIEW, START + 1, false)).toBe(POLL_RUNNING_MS);
    expect(pollWait(VIEW, START + 1, true)).toBe(POLL_RUNNING_MS);
  });

  it("keeps trying every 30 s while a read is owed that a hidden tab or a verdict watch held back", () => {
    expect(pollWait(READ, END + 60_000, false)).toBeNull();
    expect(pollWait({ ...READ, standings: null }, END + 60_000, true)).toBe(POLL_RUNNING_MS);
  });
});
