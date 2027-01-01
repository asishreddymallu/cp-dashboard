import "server-only";
import { z } from "zod";
import { DAY_MS } from "@/lib/date";
import type { Api } from "./api";
import { timeFromEvent, type EventSeen } from "./calendar-rules";
import type { Sorted } from "./errors";

/*
 * The Calendar API on the Kernel calendar only (Planner part 3, round 1),
 * with the scope calendar.app.created: it lists, makes, changes and deletes
 * events on calendars Kernel made, and nothing else.
 */

const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const NAME = "Google Calendar API";
const PAGE_SIZE = "250";
const MAX_PAGES = 20;
/** A full listing reaches back past the 30-day sync window. */
const FULL_SYNC_DAYS = 60;

export interface CalendarEvent extends EventSeen {
  cancelled: boolean;
  etag: string | null;
  /** The Kernel task it shows, from its private property; null for events Kernel didn't make. */
  taskId: string | null;
  /** The Codeforces round it shows, from its private property; null for any other event. */
  contestId: string | null;
}

const endSchema = z.object({ dateTime: z.string().optional(), date: z.string().optional() }).optional();
const eventSchema = z.object({
  id: z.string(),
  status: z.string().optional(),
  updated: z.string().optional(),
  etag: z.string().optional(),
  start: endSchema,
  end: endSchema,
  extendedProperties: z.object({ private: z.record(z.string(), z.string()).optional() }).optional(),
});

function eventOf(raw: z.infer<typeof eventSchema>): CalendarEvent {
  return {
    id: raw.id,
    updated: raw.updated ? Date.parse(raw.updated) : null,
    time: timeFromEvent(raw),
    cancelled: raw.status === "cancelled",
    etag: raw.etag ?? null,
    taskId: raw.extendedProperties?.private?.kernelTaskId ?? null,
    contestId: raw.extendedProperties?.private?.kernelContestId ?? null,
  };
}

const UNREADABLE: Sorted = {
  status: "error",
  summary: "Google's reply wasn't what Kernel expected.",
  google: { httpStatus: 200, status: null, reason: null, message: "The reply didn't have the fields Kernel reads." },
};

const isGone = (sorted: Sorted) => sorted.google.httpStatus === 404 || sorted.google.httpStatus === 410;
const eventsOf = (calendarId: string) => `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`;

export type Changes =
  | { ok: true; events: CalendarEvent[]; nextSyncToken: string | null; full: boolean }
  | { ok: false; expired: true }
  | { ok: false; expired: false; sorted: Sorted };

const pageSchema = z.object({
  items: z.array(eventSchema).optional(),
  nextPageToken: z.string().optional(),
  nextSyncToken: z.string().optional(),
});

/**
 * What changed on the calendar since `syncToken`, deleted events included;
 * with no token, every event from 60 days ago. Google answers 410 when the
 * token has run out: then Kernel lists everything again.
 */
export async function listChanges(api: Api, calendarId: string, syncToken: string | null, now: number): Promise<Changes> {
  const base: Record<string, string> = syncToken
    ? { syncToken, maxResults: PAGE_SIZE }
    : { timeMin: new Date(now - FULL_SYNC_DAYS * DAY_MS).toISOString(), maxResults: PAGE_SIZE };
  const events: CalendarEvent[] = [];
  let pageToken: string | undefined;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const query = new URLSearchParams({ ...base, ...(pageToken ? { pageToken } : {}) });
    const reply = await api(NAME, "GET", `${eventsOf(calendarId)}?${query.toString()}`);
    if (!reply.ok) return reply.sorted.google.httpStatus === 410 ? { ok: false, expired: true } : { ok: false, expired: false, sorted: reply.sorted };
    const page = pageSchema.safeParse(reply.body ?? {});
    if (!page.success) return { ok: false, expired: false, sorted: UNREADABLE };
    events.push(...(page.data.items ?? []).map(eventOf));
    if (page.data.nextSyncToken) return { ok: true, events, nextSyncToken: page.data.nextSyncToken, full: syncToken === null };
    pageToken = page.data.nextPageToken;
    if (!pageToken) break;
  }
  return { ok: true, events, nextSyncToken: null, full: syncToken === null };
}

/** The Kernel calendar: the one saved, or a new one when there's none or it was deleted. */
export async function ensureCalendar(
  api: Api,
  calendarId: string | null,
): Promise<{ ok: true; calendarId: string; created: boolean } | { ok: false; sorted: Sorted }> {
  if (calendarId) {
    const found = await api(NAME, "GET", `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}`);
    if (found.ok) return { ok: true, calendarId, created: false };
    if (!isGone(found.sorted)) return found;
  }
  const made = await api(NAME, "POST", `${CALENDAR_API}/calendars`, {
    summary: "Kernel",
    description: "Made by Kernel, your personal system, for its Planner.",
    timeZone: "Asia/Kolkata",
  });
  if (!made.ok) return made;
  const id = z.object({ id: z.string() }).safeParse(made.body);
  return id.success ? { ok: true, calendarId: id.data.id, created: true } : { ok: false, sorted: UNREADABLE };
}

/**
 * Makes an event (no id), or writes Kernel's fields over one with a patch:
 * what you added in Google (reminders, a location) stays. `gone` when the
 * event no longer exists.
 */
export async function writeEvent(
  api: Api,
  calendarId: string,
  eventId: string | null,
  body: object,
): Promise<{ ok: true; event: CalendarEvent } | { ok: false; gone: boolean; sorted: Sorted }> {
  const reply = eventId
    ? await api(NAME, "PATCH", `${eventsOf(calendarId)}/${encodeURIComponent(eventId)}`, body)
    : await api(NAME, "POST", eventsOf(calendarId), body);
  if (!reply.ok) return { ok: false, gone: isGone(reply.sorted), sorted: reply.sorted };
  const event = eventSchema.safeParse(reply.body);
  return event.success ? { ok: true, event: eventOf(event.data) } : { ok: false, gone: false, sorted: UNREADABLE };
}

/** Deletes an event; one already gone counts as deleted. */
export async function removeEvent(api: Api, calendarId: string, eventId: string): Promise<{ ok: true } | { ok: false; sorted: Sorted }> {
  const reply = await api(NAME, "DELETE", `${eventsOf(calendarId)}/${encodeURIComponent(eventId)}`);
  return reply.ok || isGone(reply.sorted) ? { ok: true } : reply;
}

/** One event as it is now; null when it's gone or cancelled. */
export async function readEvent(
  api: Api,
  calendarId: string,
  eventId: string,
): Promise<{ ok: true; event: CalendarEvent | null } | { ok: false; sorted: Sorted }> {
  const reply = await api(NAME, "GET", `${eventsOf(calendarId)}/${encodeURIComponent(eventId)}`);
  if (!reply.ok) return isGone(reply.sorted) ? { ok: true, event: null } : reply;
  const event = eventSchema.safeParse(reply.body);
  if (!event.success) return { ok: false, sorted: UNREADABLE };
  const read = eventOf(event.data);
  return { ok: true, event: read.cancelled ? null : read };
}
