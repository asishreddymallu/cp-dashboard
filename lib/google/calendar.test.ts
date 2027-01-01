import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { googleApi } from "./api";
import { ensureCalendar, listChanges, readEvent, writeEvent } from "./calendar";

const NOW = Date.parse("2027-01-05T04:30:00Z");
const notFound = () => jsonResponse({ error: { code: 404, message: "Not Found", status: "NOT_FOUND" } }, 404);

describe("ensureCalendar", () => {
  test("makes the Kernel calendar again when the saved one was deleted", async () => {
    const fetchFn = fakeFetch((url, init) => (init?.method === "POST" ? jsonResponse({ id: "new@group.calendar.google.com" }) : notFound()));

    expect(await ensureCalendar(googleApi("a", fetchFn), "old@group.calendar.google.com")).toEqual({
      ok: true,
      calendarId: "new@group.calendar.google.com",
      created: true,
    });
  });

  test("keeps the saved one when it's there", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ id: "k" }));

    expect(await ensureCalendar(googleApi("a", fetchFn), "k")).toEqual({ ok: true, calendarId: "k", created: false });
  });
});

describe("listChanges", () => {
  test("a full listing reaches back 60 days and follows pages to Google's bookmark", async () => {
    const fetchFn = fakeFetch((url) =>
      new URL(url).searchParams.get("pageToken") === "p2"
        ? jsonResponse({ items: [{ id: "e2", status: "cancelled" }], nextSyncToken: "tok" })
        : jsonResponse({ items: [{ id: "e1", updated: "2027-01-05T04:00:00Z", start: { date: "2027-01-08" }, end: { date: "2027-01-09" }, extendedProperties: { private: { kernelTaskId: "t1" } } }], nextPageToken: "p2" }),
    );

    const changes = await listChanges(googleApi("a", fetchFn), "k", null, NOW);

    expect(changes).toEqual({
      ok: true,
      full: true,
      nextSyncToken: "tok",
      events: [
        { id: "e1", updated: Date.parse("2027-01-05T04:00:00Z"), time: { kind: "allDay", day: "2027-01-08" }, cancelled: false, etag: null, taskId: "t1", contestId: null },
        { id: "e2", updated: null, time: null, cancelled: true, etag: null, taskId: null, contestId: null },
      ],
    });
    expect(new URL(fetchFn.calls[0]?.url ?? "").searchParams.get("timeMin")).toBe("2026-11-06T04:30:00.000Z");
  });

  test("a bookmark Google no longer takes (410) says so", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: { code: 410, message: "Gone", status: "GONE" } }, 410));

    expect(await listChanges(googleApi("a", fetchFn), "k", "old", NOW)).toEqual({ ok: false, expired: true });
    expect(new URL(fetchFn.calls[0]?.url ?? "").searchParams.get("syncToken")).toBe("old");
  });
});

describe("writeEvent and readEvent", () => {
  test("writes over an existing event with a patch: only Kernel's fields, so reminders you add in Google stay", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ id: "e1", updated: "2027-01-05T04:40:00Z" }));

    await writeEvent(googleApi("a", fetchFn), "k", "e1", { summary: "DS · Assignment 3" });

    expect(fetchFn.calls[0]?.init?.method).toBe("PATCH");
    expect(fetchFn.calls[0]?.url).toBe("https://www.googleapis.com/calendar/v3/calendars/k/events/e1");
  });

  test("an event deleted in Google is gone for both", async () => {
    const api = googleApi("a", fakeFetch(notFound));

    expect(await writeEvent(api, "k", "e1", {})).toMatchObject({ ok: false, gone: true });
    expect(await readEvent(api, "k", "e1")).toEqual({ ok: true, event: null });
  });

  test("a cancelled event reads as gone", async () => {
    const api = googleApi("a", fakeFetch(() => jsonResponse({ id: "e1", status: "cancelled" })));

    expect(await readEvent(api, "k", "e1")).toEqual({ ok: true, event: null });
  });
});
