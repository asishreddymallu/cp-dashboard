import { describe, expect, test, vi } from "vitest";
import type { PlannerWrites } from "@/lib/planner/store";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { GOOGLE_SCOPES } from "./steps";
import type { Connection, GoogleStore } from "./store";
import type { ContestSyncStore } from "./contest-sync-store";
import type { SyncStore } from "./sync-store";
import { pushContests, pushTask, runGoogleSync, type RunDeps } from "./sync-run";
import { sealToken } from "./token-crypto";

vi.mock("./import", () => ({ importClassroom: vi.fn(async () => ({ ok: true, summary: { courses: 1, importing: 1, created: 1, updated: 0, waiting: 0, errors: [] } })) }));
vi.mock("./contest-sync", () => ({ pushContestEvents: vi.fn(async () => ({ ok: true })) }));
vi.mock("./calendar-sync", () => ({
  syncCalendar: vi.fn(async () => ({ ok: true, summary: { pushed: 1, pulled: 0, removed: 0, conflicts: 0, errors: [] } })),
  syncOneTask: vi.fn(async () => ({ ok: true })),
}));

const { importClassroom } = await import("./import");
const { syncCalendar, syncOneTask } = await import("./calendar-sync");
const { pushContestEvents } = await import("./contest-sync");
const CONTEST_STORE = {} as ContestSyncStore;

const NOW = Date.parse("2027-01-05T10:00:00+05:30");
// Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
const GOOGLE = { clientId: CLIENT_ID, clientSecret: "test-client-secret-not-a-real-one", tokenKey: Buffer.alloc(32, 7) };
const ALL = ["openid", GOOGLE_SCOPES.calendar, GOOGLE_SCOPES.courses, GOOGLE_SCOPES.coursework].join(" ");

const connection: Connection = {
  sub: "1",
  email: "owner@iith.ac.in",
  hostedDomain: "iith.ac.in",
  scopes: [],
  sealedToken: sealToken("1//0gstored", GOOGLE.tokenKey),
  calendarId: "trial-cal",
  lastTrial: null,
  lastTrialAt: null,
  connectedAt: "2027-01-01T00:00:00Z",
};

function deps(fields: { lease?: boolean; lastImportAt?: number | null; scope?: string; google?: RunDeps["google"] } = {}) {
  const released: boolean[] = [];
  const store: GoogleStore = {
    read: async () => ({ ok: true, value: connection }),
    saveGrant: async () => ({ ok: true, value: null }),
    saveTrial: async () => ({ ok: true, value: null }),
    remove: async () => ({ ok: true, value: null }),
  };
  const syncStore = {
    acquireLease: async () => fields.lease ?? true,
    releaseLease: async () => {
      released.push(true);
    },
    syncState: async () => ({ ok: true, value: { calendarId: null, syncToken: "tok", lastImportAt: fields.lastImportAt ?? null } }),
  } as unknown as SyncStore;
  const given: RunDeps = {
    google: fields.google === undefined ? GOOGLE : fields.google,
    problem: "Google is off on previews: they share the production database",
    store,
    syncStore,
    contestStore: CONTEST_STORE,
    writes: {} as PlannerWrites,
    fetchFn: fakeFetch(() => jsonResponse({ access_token: "ya29.f", scope: fields.scope ?? ALL })),
    now: NOW,
  };
  return { given, released };
}

describe("runGoogleSync", () => {
  test("imports Classroom when it's due, then syncs the calendar (the trial's calendar first), and lets the lease go", async () => {
    vi.mocked(importClassroom).mockClear();
    vi.mocked(syncCalendar).mockClear();
    const { given, released } = deps();

    const run = await runGoogleSync(given, { classroom: "due", calendar: true });

    expect(run).toMatchObject({ status: "done", ok: true, classroom: { created: 1 }, calendar: { pushed: 1 } });
    expect(vi.mocked(syncCalendar).mock.calls[0]?.[0]).toMatchObject({ calendarId: "trial-cal", syncToken: "tok", contests: CONTEST_STORE });
    expect(released).toEqual([true]);
  });

  test("Classroom waits 2 hours between scheduled imports; the button imports now", async () => {
    vi.mocked(importClassroom).mockClear();

    const recent = await runGoogleSync(deps({ lastImportAt: NOW - 30 * 60_000 }).given, { classroom: "due", calendar: false });
    expect(recent).toMatchObject({ ok: true, classroom: { skipped: "Imported less than 2 hours ago." } });
    expect(importClassroom).not.toHaveBeenCalled();

    await runGoogleSync(deps({ lastImportAt: NOW - 30 * 60_000 }).given, { classroom: "now", calendar: false });
    expect(importClassroom).toHaveBeenCalledTimes(1);
  });

  test("a step you haven't allowed is skipped, saying so", async () => {
    const run = await runGoogleSync(deps({ scope: "openid" }).given, { classroom: "now", calendar: true });

    expect(run).toMatchObject({
      ok: true,
      classroom: { skipped: "Classroom isn't allowed: allow it on Planner settings." },
      calendar: { skipped: "The Kernel calendar isn't allowed: allow it on Planner settings." },
    });
  });

  test("another run holding the lease makes this one wait; off on previews, nothing runs", async () => {
    expect(await runGoogleSync(deps({ lease: false }).given, { classroom: "due", calendar: true })).toEqual({ status: "busy" });
    expect(await runGoogleSync(deps({ google: null }).given, { classroom: "due", calendar: true })).toEqual({
      status: "done",
      ok: false,
      error: "Google isn't set up here: Google is off on previews: they share the production database.",
      classroom: null,
      calendar: null,
    });
  });
});

describe("pushTask", () => {
  test("pushes the one task to its event, with the calendar the schedule set up", async () => {
    vi.mocked(syncOneTask).mockClear();
    const { given, released } = deps();

    expect(await pushTask(given, "t1")).toEqual({ ok: true });
    expect(vi.mocked(syncOneTask).mock.calls[0]?.[0]).toMatchObject({ calendarId: "trial-cal" });
    expect(vi.mocked(syncOneTask).mock.calls[0]?.[1]).toBe("t1");
    expect(released).toEqual([true]);
  });

  test("leaves it to the next scheduled run when another run is going, or Google is off", async () => {
    vi.mocked(syncOneTask).mockClear();

    expect(await pushTask(deps({ lease: false }).given, "t1")).toEqual({ ok: true });
    expect(await pushTask(deps({ google: null }).given, "t1")).toEqual({ ok: true });
    expect(syncOneTask).not.toHaveBeenCalled();
  });
});

describe("pushContests", () => {
  test("pushes the rounds to their events, with the calendar the schedule set up", async () => {
    vi.mocked(pushContestEvents).mockClear();
    const { given, released } = deps();

    expect(await pushContests(given, ["2091"])).toEqual({ ok: true });
    expect(vi.mocked(pushContestEvents).mock.calls[0]?.[0]).toMatchObject({ calendarId: "trial-cal", store: CONTEST_STORE });
    expect(vi.mocked(pushContestEvents).mock.calls[0]?.[1]).toEqual(["2091"]);
    expect(released).toEqual([true]);
  });

  test("leaves it to the next scheduled run when another run is going, Google is off, or the calendar isn't allowed", async () => {
    vi.mocked(pushContestEvents).mockClear();

    expect(await pushContests(deps({ lease: false }).given, "all")).toEqual({ ok: true });
    expect(await pushContests(deps({ google: null }).given, "all")).toEqual({ ok: true });
    expect(await pushContests(deps({ scope: "openid" }).given, "all")).toEqual({ ok: true });
    expect(pushContestEvents).not.toHaveBeenCalled();
  });
});
