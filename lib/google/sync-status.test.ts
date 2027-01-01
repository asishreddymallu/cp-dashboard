import { describe, expect, test } from "vitest";
import type { SyncStore } from "./sync-store";
import { importLine, readSyncStatus, syncLine } from "./sync-status";

const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
const store = {
  classroomCourses: () =>
    ok([
      { classroomId: "old", name: "MA 2120 - Sep 2026", section: null, createdAt: Date.parse("2026-08-03T05:00:00Z"), courseId: null, decision: "auto" },
      { classroomId: "ds", name: "CS2233: Data Structures", section: null, createdAt: Date.parse("2026-12-28T05:00:00Z"), courseId: "k-ds", decision: "auto" },
      { classroomId: "ca", name: "CS2323 Computer Architecture", section: "Jan 2027", createdAt: null, courseId: null, decision: "auto" },
      { classroomId: "prob", name: "2027-AI1110-AI5030 (Probability)", section: "Jan-Apr 2027", createdAt: null, courseId: null, decision: "auto" },
    ]),
  kernelCourses: () =>
    ok([
      { id: "k-ds", code: "CS2233", shortName: "DS", name: "Data Structures", colour: "blue", archivedAt: null },
      { id: "k-old", code: "CS1010", shortName: "Old", name: "Intro", colour: "red", archivedAt: 1 },
    ]),
  lastRuns: () =>
    ok({
      lastImportAt: Date.parse("2027-01-05T04:30:00Z"),
      lastImport: { courses: 3, importing: 2, created: 1, updated: 0, waiting: 1, errors: [] },
      lastSyncAt: null,
      lastSync: "garbled",
    }),
} as unknown as SyncStore;

describe("readSyncStatus", () => {
  test("shows each Classroom course with its decision in words, its Kernel course, and a code and name to add it by", async () => {
    const status = await readSyncStatus({ isOwner: async () => true, syncStore: store });

    expect(status.error).toBeNull();
    expect(status.courses).toEqual([
      { classroomId: "old", name: "MA 2120 - Sep 2026", section: null, decision: "auto", importing: false, reason: "An earlier semester: its name says Sep 2026", linked: null, suggestedCode: "MA2120", suggestedName: "MA 2120 - Sep 2026" },
      expect.objectContaining({ classroomId: "ds", importing: true, reason: "This semester: made in Classroom on 28 Dec 2026", linked: expect.objectContaining({ shortName: "DS" }) }),
      expect.objectContaining({ classroomId: "ca", importing: true, reason: "This semester: its name says Jan 2027", linked: null, suggestedCode: "CS2323", suggestedName: "Computer Architecture" }),
      expect.objectContaining({ classroomId: "prob", importing: true, suggestedCode: "AI1110", suggestedName: "Probability" }),
    ]);
    expect(status.kernelCourses.map((course) => course.id)).toEqual(["k-ds"]);
    expect(status.lastImport).toMatchObject({ created: 1 });
    expect(status.lastSync).toBeNull();
  });

  test("shows nothing to someone who isn't the owner", async () => {
    expect(await readSyncStatus({ isOwner: async () => false, syncStore: store })).toMatchObject({ error: "Sign in as the owner first.", courses: [] });
  });
});

describe("importLine and syncLine", () => {
  test("say what the last runs did, in words", () => {
    expect(importLine({ courses: 3, importing: 2, created: 1, updated: 0, waiting: 1, errors: [] })).toBe(
      "3 Classroom courses, 2 this semester: 1 new deadline, 0 updated, 1 waiting for a Kernel course.",
    );
    expect(syncLine({ pushed: 3, pulled: 1, removed: 0, conflicts: 1, errors: [] })).toBe(
      "3 sent to Google, 1 taken from Google, 0 taken off the calendar, 1 change on both sides settled.",
    );
    expect(syncLine({ pushed: 0, pulled: 0, removed: 0, conflicts: 0, errors: [], contests: { pushed: 2, removed: 0, skipped: 1, errors: [] } })).toBe(
      "0 sent to Google, 0 taken from Google, 0 taken off the calendar, 0 changes on both sides settled. Codeforces rounds: 2 sent, 0 taken off, 1 skipped after a delete in Google.",
    );
  });
});
