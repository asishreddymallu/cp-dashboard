import { describe, expect, test } from "vitest";
import { plannerRound } from "@/test/fixtures/planner-contest";
import { contestEventBody, contestFingerprint, resolveContest, wantsContestEvent, type ContestMapping } from "./contest-calendar-rules";

const NOW = Date.parse("2027-01-06T12:00:00+05:30");
const ROUND = plannerRound("2091", "2027-01-09T20:05:00");
const MAPPING: ContestMapping = {
  contestId: "2091",
  eventId: "e1",
  etag: null,
  start: ROUND.startAt,
  end: ROUND.endAt,
  fingerprint: contestFingerprint(ROUND),
  eventUpdatedAt: NOW - 3_600_000,
};
const event = (updated: number, start = ROUND.startAt, end = ROUND.endAt) => ({ id: "e1", updated, time: { kind: "timed" as const, start, end } });

describe("contestEventBody", () => {
  test("a round is its name, in India time, Graphite, free until you register, with its id kept privately", () => {
    expect(contestEventBody(ROUND)).toEqual({
      summary: "Codeforces Round 2091 (Div. 2)",
      description:
        "Codeforces round, 20:05–22:05 India time.\nhttps://codeforces.com/contest/2091\n\nKernel keeps this event: skip the round in Kernel, or delete it here, which skips it too. A move here is put back: Codeforces sets the time.",
      start: { dateTime: "2027-01-09T20:05:00+05:30", timeZone: "Asia/Kolkata" },
      end: { dateTime: "2027-01-09T22:05:00+05:30", timeZone: "Asia/Kolkata" },
      colorId: "8",
      transparency: "transparent",
      extendedProperties: { private: { kernelContestId: "2091" } },
    });
  });

  test("registered: says so in the title and the description, and marks you busy", () => {
    const body = contestEventBody({ ...ROUND, registered: true });

    expect(body.summary).toBe("Codeforces Round 2091 (Div. 2) · Registered");
    expect(body.description.startsWith("Codeforces round, 20:05–22:05 India time. You're registered.")).toBe(true);
    expect(body.transparency).toBe("opaque");
  });
});

describe("wantsContestEvent", () => {
  test("a round in the Planner that ended less than 30 days ago; nothing out of it or gone from Codeforces", () => {
    expect(wantsContestEvent(ROUND, NOW)).toBe(true);
    expect(wantsContestEvent({ ...ROUND, inPlanner: false }, NOW)).toBe(false);
    expect(wantsContestEvent(null, NOW)).toBe(false);
    expect(wantsContestEvent(plannerRound("2000", "2026-12-01T20:05:00"), NOW)).toBe(false);
  });
});

describe("contestFingerprint", () => {
  test("changes when Codeforces renames or reschedules the round, or you register", () => {
    const base = contestFingerprint(ROUND);

    expect(contestFingerprint({ ...ROUND, reason: "Included by you", decision: "include" })).toBe(base);
    expect(contestFingerprint({ ...ROUND, name: "Codeforces Round 2091 (Div. 2, rescheduled)" })).not.toBe(base);
    expect(contestFingerprint({ ...ROUND, startAt: ROUND.startAt + 600_000, endAt: ROUND.endAt + 600_000 })).not.toBe(base);
    expect(contestFingerprint({ ...ROUND, registered: true })).not.toBe(base);
  });
});

describe("resolveContest: Kernel owns a round's event", () => {
  test.each([
    ["in the Planner with no event yet: add it", ROUND, null, { kind: "unchanged" }, "insert"],
    ["out of the Planner with no event: nothing", { ...ROUND, inPlanner: false }, null, { kind: "unchanged" }, "nothing"],
    ["unchanged on both sides: nothing", ROUND, MAPPING, { kind: "unchanged" }, "nothing"],
    ["rescheduled by Codeforces: the event follows", { ...ROUND, startAt: ROUND.startAt + 600_000, endAt: ROUND.endAt + 600_000 }, MAPPING, { kind: "unchanged" }, "update"],
    ["registered since: the event says so", { ...ROUND, registered: true }, MAPPING, { kind: "unchanged" }, "update"],
    ["moved in Google: put back", ROUND, MAPPING, { kind: "changed", event: event(NOW - 60_000, ROUND.startAt + 3_600_000, ROUND.endAt + 3_600_000) }, "update"],
    ["retitled in Google: put back", ROUND, MAPPING, { kind: "changed", event: event(NOW - 60_000) }, "update"],
    ["deleted in Google: skipped", ROUND, MAPPING, { kind: "deleted", at: NOW - 60_000 }, "skip"],
    ["deleted in Google at an unknown time: skipped", ROUND, MAPPING, { kind: "deleted", at: null }, "skip"],
    ["deleted in Google, then included in Kernel: the later word wins, and it comes back", { ...ROUND, decision: "include", decidedAt: NOW - 30_000 }, MAPPING, { kind: "deleted", at: NOW - 60_000 }, "recreate"],
    ["included in Kernel, then deleted in Google: skipped", { ...ROUND, decision: "include", decidedAt: NOW - 90_000 }, MAPPING, { kind: "deleted", at: NOW - 60_000 }, "skip"],
    ["skipped in Kernel: the event goes", { ...ROUND, inPlanner: false, decision: "skip" }, MAPPING, { kind: "unchanged" }, "deleteEvent"],
    ["cancelled by Codeforces: the event goes", null, MAPPING, { kind: "unchanged" }, "deleteEvent"],
    ["out of the Planner and deleted in Google too: forgotten", { ...ROUND, inPlanner: false }, MAPPING, { kind: "deleted", at: null }, "forget"],
  ] as const)("%s", (_, contest, mapping, google, action) => {
    expect(resolveContest({ contest, mapping, google, now: NOW })).toBe(action);
  });
});
