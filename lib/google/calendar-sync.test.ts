import { describe, expect, test } from "vitest";
import type { PlannerWrites, TaskChanges } from "@/lib/planner/store";
import type { PlannerContest } from "@/lib/planner/contests";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { plannerRound } from "@/test/fixtures/planner-contest";
import { googleApi } from "./api";
import type { Mapping, SyncTask } from "./calendar-rules";
import { syncCalendar, syncOneTask } from "./calendar-sync";
import type { ContestMapping } from "./contest-calendar-rules";
import { pushContestEvents } from "./contest-sync";
import type { ContestSyncStore } from "./contest-sync-store";
import type { SyncStore } from "./sync-store";

const NOW = Date.parse("2027-01-05T10:00:00+05:30");
const DUE = Date.parse("2027-01-08T23:59:00+05:30");
const EVENTS = "/calendar/v3/calendars/kcal/events";

interface FakeEvent {
  id: string;
  status: string;
  updated: string;
  start: Record<string, string>;
  end: Record<string, string>;
  extendedProperties?: { private: Record<string, string> };
  summary?: string;
}

/** Google Calendar in memory: the Kernel calendar's events, a change log for sync tokens, and a switch to expire them. */
function fakeGoogle() {
  const google = { events: new Map<string, FakeEvent>(), log: [] as string[], expired: false, clock: NOW, next: 0 };
  const touch = (event: FakeEvent) => {
    google.clock += 60_000;
    event.updated = new Date(google.clock).toISOString();
    google.events.set(event.id, event);
    google.log.push(event.id);
  };
  const fetchFn = fakeFetch((url, init) => {
    const parsed = new URL(url);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as FakeEvent) : null;
    if (parsed.pathname === "/calendar/v3/calendars/kcal" && method === "GET") return jsonResponse({ id: "kcal" });
    // Made again after a delete in Google: the fake hands back the same id.
    if (parsed.pathname === "/calendar/v3/calendars" && method === "POST") return jsonResponse({ id: "kcal" });
    if (parsed.pathname === EVENTS && method === "GET") {
      const token = parsed.searchParams.get("syncToken");
      if (token && google.expired) return jsonResponse({ error: { code: 410, message: "Sync token is no longer valid", status: "GONE" } }, 410);
      const since = token ? Number(token) : 0;
      const ids = token ? [...new Set(google.log.slice(since))] : [...google.events.keys()];
      const items = ids.map((id) => google.events.get(id)).filter((event) => event && (token || event.status !== "cancelled"));
      return jsonResponse({ items, nextSyncToken: String(google.log.length) });
    }
    if (parsed.pathname === EVENTS && method === "POST" && body) {
      google.next += 1;
      const event = { ...body, id: `e${google.next}`, status: "confirmed", updated: "" };
      touch(event);
      return jsonResponse(event);
    }
    const id = parsed.pathname.startsWith(`${EVENTS}/`) ? decodeURIComponent(parsed.pathname.slice(EVENTS.length + 1)) : null;
    const existing = id ? google.events.get(id) : undefined;
    if (!existing || existing.status === "cancelled") return jsonResponse({ error: { code: 404, message: "Not Found", status: "NOT_FOUND" } }, 404);
    if (method === "GET") return jsonResponse(existing);
    if (method === "PATCH" && body) {
      const event = { ...existing, ...body, id: existing.id, status: "confirmed" };
      touch(event);
      return jsonResponse(event);
    }
    if (method === "DELETE") {
      touch({ ...existing, status: "cancelled" });
      return new Response(null, { status: 204 });
    }
    return undefined;
  });
  /** You, in Google Calendar: move an event, or delete it. */
  const move = (id: string, end: string) => {
    const event = google.events.get(id);
    if (event) touch({ ...event, start: { dateTime: new Date(Date.parse(end) - 15 * 60_000).toISOString() }, end: { dateTime: new Date(end).toISOString() } });
  };
  const remove = (id: string) => {
    const event = google.events.get(id);
    if (event) touch({ ...event, status: "cancelled" });
  };
  return { google, fetchFn, move, remove };
}

/** Kernel in memory: one assignment, its mapping, and the connection's bookmark. */
function kernel(fields: Partial<SyncTask> = {}) {
  const state = {
    tasks: new Map<string, SyncTask>([
      ["t1", { id: "t1", courseId: "ds", kind: "assignment", title: "Assignment 3", dueAt: DUE, dueAllDay: false, estimateMinutes: null, status: "todo", deletedAt: null, updatedAt: NOW - 3_600_000, notes: null, room: null, ...fields }],
    ]),
    mappings: new Map<string, Mapping>(),
    syncToken: null as string | null,
    runs: [] as unknown[],
  };
  const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
  const store = {
    calendarMappings: () => ok([...state.mappings.values()]),
    saveMapping: (mapping: Mapping) => {
      state.mappings.set(mapping.taskId, mapping);
      return ok(null);
    },
    deleteMapping: (taskId: string) => {
      state.mappings.delete(taskId);
      return ok(null);
    },
    syncTasks: () => ok([...state.tasks.values()]),
    kernelCourses: () => ok([{ id: "ds", code: "CS2233", shortName: "DS", name: "Data Structures", colour: "green" as const, archivedAt: null }]),
    saveCalendarSync: (_: Date, run: { syncToken: string | null; summary: unknown }) => {
      if (run.syncToken) state.syncToken = run.syncToken;
      state.runs.push(run.summary);
      return ok(null);
    },
  } as unknown as SyncStore;
  const writes = {
    updateTask: async (id: string, changes: TaskChanges) => {
      const task = state.tasks.get(id);
      if (!task) return { ok: false, error: "gone", constraint: null };
      state.tasks.set(id, {
        ...task,
        ...(changes.due_at !== undefined ? { dueAt: changes.due_at === null ? null : Date.parse(changes.due_at) } : {}),
        ...(changes.due_all_day !== undefined ? { dueAllDay: changes.due_all_day } : {}),
        ...(changes.deleted_at !== undefined ? { deletedAt: changes.deleted_at === null ? null : Date.parse(changes.deleted_at) } : {}),
        updatedAt: changes.updated_at ? Date.parse(changes.updated_at) : task.updatedAt,
      });
      return { ok: true, id };
    },
  } as unknown as PlannerWrites;
  return { state, store, writes };
}

const run = (g: ReturnType<typeof fakeGoogle>, k: ReturnType<typeof kernel>, now = NOW) =>
  syncCalendar({ api: googleApi("a", g.fetchFn), store: k.store, writes: k.writes, calendarId: "kcal", syncToken: k.state.syncToken, now });

describe("syncCalendar", () => {
  test("puts an open deadline on the Kernel calendar, and remembers it and Google's bookmark", async () => {
    const g = fakeGoogle();
    const k = kernel();

    const first = await run(g, k);

    expect(first).toEqual({ ok: true, summary: { pushed: 1, pulled: 0, removed: 0, conflicts: 0, errors: [] } });
    expect([...g.google.events.values()]).toEqual([expect.objectContaining({ summary: "DS · Assignment 3", extendedProperties: { private: { kernelTaskId: "t1" } } })]);
    expect(k.state.mappings.get("t1")).toMatchObject({ eventId: "e1" });
    expect(k.state.syncToken).not.toBeNull();
    expect(await run(g, k)).toMatchObject({ ok: true, summary: { pushed: 0, pulled: 0 } });
  });

  test("a move in Google moves the task; a delete in Google deletes it", async () => {
    const g = fakeGoogle();
    const k = kernel();
    await run(g, k);

    g.move("e1", "2027-01-10T18:00:00+05:30");
    expect(await run(g, k, NOW + 600_000)).toMatchObject({ ok: true, summary: { pulled: 1 } });
    expect(k.state.tasks.get("t1")?.dueAt).toBe(Date.parse("2027-01-10T18:00:00+05:30"));

    g.remove("e1");
    expect(await run(g, k, NOW + 1_200_000)).toMatchObject({ ok: true, summary: { pulled: 1 } });
    expect(k.state.tasks.get("t1")?.deletedAt).toBe(NOW + 1_200_000);
    expect(k.state.mappings.has("t1")).toBe(false);
  });

  test("done in Kernel takes the event away", async () => {
    const g = fakeGoogle();
    const k = kernel();
    await run(g, k);

    const task = k.state.tasks.get("t1");
    if (task) k.state.tasks.set("t1", { ...task, status: "done", updatedAt: NOW + 60_000 });
    expect(await run(g, k, NOW + 600_000)).toMatchObject({ ok: true, summary: { removed: 1 } });
    expect(g.google.events.get("e1")?.status).toBe("cancelled");
  });

  test("when Google's bookmark has run out, it lists everything again and carries on", async () => {
    const g = fakeGoogle();
    const k = kernel();
    await run(g, k);

    g.google.expired = true;
    const again = await run(g, k, NOW + 600_000);

    expect(again).toMatchObject({ ok: true, summary: { pushed: 0, pulled: 0, errors: [] } });
    expect(g.google.events.size).toBe(1);
  });
});

describe("syncCalendar and what you add in Google", () => {
  test("a reminder you add to a Kernel event survives its repaint", async () => {
    const g = fakeGoogle();
    const k = kernel();
    await run(g, k);

    const event = g.google.events.get("e1");
    if (event) {
      g.google.clock += 60_000;
      g.google.events.set("e1", { ...event, updated: new Date(g.google.clock).toISOString(), reminders: { useDefault: false } } as typeof event);
      g.google.log.push("e1");
    }
    await run(g, k, NOW + 600_000);

    expect(g.google.events.get("e1")).toMatchObject({ reminders: { useDefault: false }, summary: "DS · Assignment 3" });
  });
});

describe("syncOneTask: right after a change in Kernel", () => {
  test("writes the task's new time to its event, reading the event first", async () => {
    const g = fakeGoogle();
    const k = kernel();
    await run(g, k);
    const task = k.state.tasks.get("t1");
    if (task) k.state.tasks.set("t1", { ...task, dueAt: Date.parse("2027-01-09T12:00:00+05:30"), updatedAt: NOW + 60_000 });

    expect(await syncOneTask({ api: googleApi("a", g.fetchFn), store: k.store, writes: k.writes, calendarId: "kcal", now: NOW + 120_000 }, "t1")).toEqual({ ok: true });
    expect(g.google.events.get("e1")?.end).toEqual({ dateTime: "2027-01-09T12:00:00+05:30", timeZone: "Asia/Kolkata" });
  });
});

/** The Planner's rounds in memory: what the Codeforces sync and your word make of them, and their events. */
function rounds(list: PlannerContest[] = [plannerRound("2091", "2027-01-09T20:05:00")]) {
  const state = {
    contests: new Map(list.map((contest) => [contest.contestId, contest])),
    mappings: new Map<string, ContestMapping>(),
    skipped: [] as string[],
  };
  const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
  const store: ContestSyncStore = {
    contestMappings: () => ok([...state.mappings.values()]),
    saveContestMapping: (mapping) => {
      state.mappings.set(mapping.contestId, mapping);
      return ok(null);
    },
    deleteContestMapping: (contestId) => {
      state.mappings.delete(contestId);
      return ok(null);
    },
    plannerContests: () => ok([...state.contests.values()]),
    skipContest: (contestId) => {
      state.skipped.push(contestId);
      const contest = state.contests.get(contestId);
      if (contest) state.contests.set(contestId, { ...contest, decision: "skip", inPlanner: false, reason: "Skipped by you" });
      return ok(null);
    },
  };
  return { state, store };
}

const runWith = (g: ReturnType<typeof fakeGoogle>, k: ReturnType<typeof kernel>, r: ReturnType<typeof rounds>, now = NOW) =>
  syncCalendar({ api: googleApi("a", g.fetchFn), store: k.store, writes: k.writes, calendarId: "kcal", syncToken: k.state.syncToken, contests: r.store, now });

/** You, in Google Calendar, on a round's event: move it by an hour. */
function moveByAnHour(g: ReturnType<typeof fakeGoogle>, id: string) {
  const event = g.google.events.get(id);
  if (!event) return;
  const shift = (when: Record<string, string>) => ({ ...when, dateTime: new Date(Date.parse(String(when.dateTime)) + 3_600_000).toISOString() });
  g.google.clock += 60_000;
  g.google.events.set(id, { ...event, start: shift(event.start), end: shift(event.end), updated: new Date(g.google.clock).toISOString() });
  g.google.log.push(id);
}

const roundEvent = (g: ReturnType<typeof fakeGoogle>) =>
  [...g.google.events.values()].find((event) => event.extendedProperties?.private.kernelContestId === "2091");

describe("syncCalendar with Codeforces rounds", () => {
  test("puts a round in the Planner on the calendar beside the tasks, and remembers it", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();

    const first = await runWith(g, k, r);

    expect(first).toEqual({
      ok: true,
      summary: { pushed: 1, pulled: 0, removed: 0, conflicts: 0, errors: [], contests: { pushed: 1, removed: 0, skipped: 0, errors: [] } },
    });
    expect(roundEvent(g)).toMatchObject({ summary: "Codeforces Round 2091 (Div. 2)", start: { dateTime: "2027-01-09T20:05:00+05:30" }, colorId: "8" });
    expect(r.state.mappings.get("2091")).toMatchObject({ eventId: roundEvent(g)?.id });
    expect(await runWith(g, k, r)).toMatchObject({ summary: { pushed: 0, contests: { pushed: 0 } } });
  });

  test("a round moved in Google is put back, and the task beside it is left alone", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();
    await runWith(g, k, r);
    const id = roundEvent(g)?.id ?? "";

    moveByAnHour(g, id);
    const again = await runWith(g, k, r, NOW + 600_000);

    expect(again).toMatchObject({ ok: true, summary: { pulled: 0, contests: { pushed: 1, skipped: 0 } } });
    expect(g.google.events.get(id)?.start).toMatchObject({ dateTime: "2027-01-09T20:05:00+05:30" });
    expect(k.state.tasks.get("t1")?.dueAt).toBe(DUE);
  });

  test("a round deleted in Google is skipped, and stays off the calendar", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();
    await runWith(g, k, r);

    g.remove(roundEvent(g)?.id ?? "");
    expect(await runWith(g, k, r, NOW + 600_000)).toMatchObject({ summary: { contests: { skipped: 1 } } });
    expect(r.state.skipped).toEqual(["2091"]);
    expect(r.state.mappings.has("2091")).toBe(false);

    expect(await runWith(g, k, r, NOW + 1_200_000)).toMatchObject({ summary: { contests: { pushed: 0, skipped: 0 } } });
    expect(roundEvent(g)?.status).toBe("cancelled");
  });

  test("a round Codeforces reschedules moves; one it cancels leaves the calendar", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();
    await runWith(g, k, r);
    const id = roundEvent(g)?.id ?? "";

    r.state.contests.set("2091", plannerRound("2091", "2027-01-09T20:35:00"));
    expect(await runWith(g, k, r, NOW + 600_000)).toMatchObject({ summary: { contests: { pushed: 1 } } });
    expect(g.google.events.get(id)?.start).toMatchObject({ dateTime: "2027-01-09T20:35:00+05:30" });

    r.state.contests.delete("2091");
    expect(await runWith(g, k, r, NOW + 1_200_000)).toMatchObject({ summary: { contests: { removed: 1 } } });
    expect(g.google.events.get(id)?.status).toBe("cancelled");
    expect(r.state.skipped).toEqual([]);
  });

  test("a Kernel calendar made again starts afresh: rounds come back, none is skipped", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();
    r.state.mappings.set("2091", { contestId: "2091", eventId: "old", etag: null, start: 0, end: 1, fingerprint: "x", eventUpdatedAt: 0 });

    const made = await syncCalendar({
      api: googleApi("a", g.fetchFn),
      store: k.store,
      writes: k.writes,
      calendarId: null,
      syncToken: null,
      contests: r.store,
      now: NOW,
    });

    expect(made).toMatchObject({ ok: true, summary: { contests: { pushed: 1, skipped: 0 } } });
    expect(r.state.skipped).toEqual([]);
  });
});

describe("pushContestEvents: right after a change to the Planner's rounds", () => {
  test("a Skip takes the event away; an Include after a delete in Google brings it back", async () => {
    const g = fakeGoogle();
    const k = kernel();
    const r = rounds();
    await runWith(g, k, r);
    const push = (now: number, ids: readonly string[] | "all") => pushContestEvents({ api: googleApi("a", g.fetchFn), store: r.store, calendarId: "kcal", now }, ids);

    const round = r.state.contests.get("2091");
    if (round) r.state.contests.set("2091", { ...round, decision: "skip", decidedAt: NOW + 60_000, inPlanner: false });
    expect(await push(NOW + 60_000, ["2091"])).toEqual({ ok: true });
    expect(roundEvent(g)?.status).toBe("cancelled");
    expect(r.state.mappings.has("2091")).toBe(false);

    if (round) r.state.contests.set("2091", { ...round, decision: "include", decidedAt: NOW + 120_000, inPlanner: true });
    expect(await push(NOW + 120_000, "all")).toEqual({ ok: true });
    expect([...g.google.events.values()].filter((event) => event.status === "confirmed" && event.extendedProperties?.private.kernelContestId === "2091")).toHaveLength(1);
  });

  test("does nothing until the schedule has made the calendar", async () => {
    const r = rounds();
    expect(await pushContestEvents({ api: googleApi("a", fakeFetch()), store: r.store, calendarId: null, now: NOW }, "all")).toEqual({ ok: true });
  });
});
