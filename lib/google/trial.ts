import "server-only";
import { z } from "zod";
import { DAY_MS, MINUTE_MS, OWNER_TIME_ZONE, istDay, istDayAt, shiftDay } from "@/lib/date";
import { formatDue, timeOfDay } from "@/lib/planner/format";
import { fetchWithTimeout, parseJson, type FetchFn } from "@/lib/probe/run";
import { sortApiError, sortTokenFailure, type CheckStatus, type GoogleError, type Sorted } from "./errors";
import { unreachable, type GoogleFailure } from "./oauth";
import { stepGranted } from "./steps";

/*
 * The Google trial's checks (Planner part 3, phase 0): what IITH's Google
 * account lets Kernel do, each tried once and reported in Google's own words.
 * Nothing here syncs anything; the only thing it leaves behind is the empty
 * "Kernel" calendar, which part 3 will use.
 */

export const TRIAL_CHECKS = ["calendar", "freebusy", "classroom"] as const;
export type TrialCheck = (typeof TRIAL_CHECKS)[number];

export interface CheckResult {
  check: TrialCheck;
  status: CheckStatus;
  /** One sentence, in Kernel's words. */
  summary: string;
  /** Google's own error, exactly, when it gave one. */
  google: GoogleError | null;
  /** What it found: the test event, busy times, courses and due dates. */
  details: string[];
}

export interface TrialOutcome {
  checks: CheckResult[];
  /** The Kernel calendar's id, to reuse next time; null when there's none. */
  calendarId: string | null;
}

interface TrialInput {
  accessToken: string;
  /** The scopes Google granted. */
  granted: readonly string[];
  /** The Kernel calendar a past run made, if any. */
  calendarId: string | null;
  now: number;
}

const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const CLASSROOM_API = "https://classroom.googleapis.com/v1";
const TEST_EVENT = "Kernel trial event";
const TEST_EVENT_HOUR = 10;
const TEST_EVENT_MINUTES = 15;
const FREE_BUSY_DAYS = 7;
const BUSY_SHOWN = 5;
const COURSES_READ = 3;
const COURSEWORK_PER_COURSE = 5;

const NOT_ALLOWED: Omit<CheckResult, "check"> = {
  status: "not_allowed",
  summary: "Not allowed yet: press Allow for this step.",
  google: null,
  details: [],
};

/** Runs each allowed check at once; a check you haven't allowed sends Google nothing. */
export async function runTrialChecks(input: TrialInput, fetchFn: FetchFn = fetch): Promise<TrialOutcome> {
  const api = apiCaller(input.accessToken, fetchFn);
  const allowed = (check: TrialCheck) => stepGranted(check, input.granted);
  const [calendar, freebusy, classroom] = await Promise.all([
    allowed("calendar") ? tryCalendar(api, input) : { result: { check: "calendar" as const, ...NOT_ALLOWED }, calendarId: input.calendarId },
    allowed("freebusy") ? tryFreeBusy(api, input.now) : { check: "freebusy" as const, ...NOT_ALLOWED },
    allowed("classroom") ? tryClassroom(api, input.now) : { check: "classroom" as const, ...NOT_ALLOWED },
  ]);
  return { checks: [calendar.result, freebusy, classroom], calendarId: calendar.calendarId };
}

/** When Google won't refresh the connection, every allowed check shares that answer. */
export function failedTrial(failure: GoogleFailure, granted: readonly string[], calendarId: string | null): TrialOutcome {
  const sorted = sortTokenFailure(failure);
  return {
    checks: TRIAL_CHECKS.map((check) =>
      stepGranted(check, granted) ? { check, ...sorted, details: [] } : { check, ...NOT_ALLOWED },
    ),
    calendarId,
  };
}

type Reply = { ok: true; body: unknown } | { ok: false; sorted: Sorted };
type Api = (name: string, method: "GET" | "POST" | "DELETE", url: string, body?: unknown) => Promise<Reply>;

/** Calls a Google API with the access token; a refusal comes back sorted, with Google's words. */
function apiCaller(accessToken: string, fetchFn: FetchFn): Api {
  return async (name, method, url, body) => {
    try {
      const response = await fetchWithTimeout(fetchFn, url, {
        method,
        headers: { authorization: `Bearer ${accessToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      const parsed = text === "" ? null : parseJson(text);
      return response.ok ? { ok: true, body: parsed } : { ok: false, sorted: sortApiError(response.status, parsed, name) };
    } catch (error: unknown) {
      const failure = unreachable(error);
      return {
        ok: false,
        sorted: {
          status: "error",
          summary: "Couldn't reach Google.",
          google: { httpStatus: null, status: null, reason: failure.error, message: failure.description ?? "" },
        },
      };
    }
  };
}

/** A check that stopped at `doing`: "Making the Kernel calendar: Google refused: …". */
function failed(check: TrialCheck, doing: string, sorted: Sorted, after = ""): CheckResult {
  return { check, status: sorted.status, summary: `${doing}: ${sorted.summary}${after}`, google: sorted.google, details: [] };
}

/** A reply Kernel can't read, as an error that says so. */
function unreadable(check: TrialCheck, doing: string): CheckResult {
  return failed(check, doing, {
    status: "error",
    summary: "Google's reply wasn't what Kernel expected.",
    google: { httpStatus: 200, status: null, reason: null, message: "The reply didn't have the fields Kernel reads." },
  });
}

const CALENDAR_NAME = "Google Calendar API";
const idSchema = z.object({ id: z.string().min(1) });

/** "2027-01-03T10:00:00+05:30": `at` in India time, as Google Calendar takes it. */
function istDateTime(at: number): string {
  return `${istDay(at)}T${timeOfDay(at)}:00+05:30`;
}

/**
 * The Kernel calendar: found by the id a past run saved, or made; then a
 * 15-minute test event tomorrow at 10:00, deleted straight away.
 */
async function tryCalendar(api: Api, { calendarId, now }: TrialInput): Promise<{ result: CheckResult; calendarId: string | null }> {
  let id = calendarId;
  let found = false;
  if (id !== null) {
    const existing = await api(CALENDAR_NAME, "GET", calendarUrl(id));
    if (existing.ok) found = true;
    else if (existing.sorted.google.httpStatus === 404) id = null;
    else return { result: failed("calendar", "Finding the Kernel calendar", existing.sorted), calendarId: id };
  }
  if (id === null) {
    const made = await api(CALENDAR_NAME, "POST", `${CALENDAR_API}/calendars`, {
      summary: "Kernel",
      description: "Made by Kernel, your personal system, for its Planner.",
      timeZone: OWNER_TIME_ZONE,
    });
    if (!made.ok) return { result: failed("calendar", "Making the Kernel calendar", made.sorted), calendarId: null };
    const parsed = idSchema.safeParse(made.body);
    if (!parsed.success) return { result: unreadable("calendar", "Making the Kernel calendar"), calendarId: null };
    id = parsed.data.id;
  }

  const start = istDayAt(shiftDay(istDay(now), 1), TEST_EVENT_HOUR, 0);
  const end = start + TEST_EVENT_MINUTES * MINUTE_MS;
  const added = await api(CALENDAR_NAME, "POST", `${calendarUrl(id)}/events`, {
    summary: TEST_EVENT,
    description: "Kernel's Google trial added this, and deletes it straight away.",
    start: { dateTime: istDateTime(start), timeZone: OWNER_TIME_ZONE },
    end: { dateTime: istDateTime(end), timeZone: OWNER_TIME_ZONE },
  });
  if (!added.ok) return { result: failed("calendar", "Adding a test event", added.sorted), calendarId: id };
  const event = idSchema.safeParse(added.body);
  if (!event.success) return { result: unreadable("calendar", "Adding a test event"), calendarId: id };

  const deleted = await api(CALENDAR_NAME, "DELETE", `${calendarUrl(id)}/events/${encodeURIComponent(event.data.id)}`);
  if (!deleted.ok) {
    const byHand = ` Delete "${TEST_EVENT}" (tomorrow, ${timeOfDay(start)}) by hand.`;
    return { result: failed("calendar", "Deleting the test event", deleted.sorted, byHand), calendarId: id };
  }
  return {
    result: {
      check: "calendar",
      status: "works",
      summary: `${found ? "Found" : "Made"} the Kernel calendar, then added and deleted a test event.`,
      google: null,
      details: [`Test event: ${formatDue(start, false, now)}–${timeOfDay(end)}, deleted`],
    },
    calendarId: id,
  };
}

function calendarUrl(id: string): string {
  return `${CALENDAR_API}/calendars/${encodeURIComponent(id)}`;
}

const freeBusySchema = z.object({
  calendars: z.record(
    z.string(),
    z.object({
      busy: z.array(z.object({ start: z.string(), end: z.string() })).default([]),
      errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    }),
  ),
});

const NOT_YOUR_CALENDAR = "Google answered, but not for your calendar.";

/** Your main calendar's busy times for the next 7 days: only when, never what. */
async function tryFreeBusy(api: Api, now: number): Promise<CheckResult> {
  const reply = await api(CALENDAR_NAME, "POST", `${CALENDAR_API}/freeBusy`, {
    timeMin: new Date(now).toISOString(),
    timeMax: new Date(now + FREE_BUSY_DAYS * DAY_MS).toISOString(),
    timeZone: OWNER_TIME_ZONE,
    items: [{ id: "primary" }],
  });
  if (!reply.ok) return failed("freebusy", "Reading free/busy", reply.sorted);
  const parsed = freeBusySchema.safeParse(reply.body);
  const primary = parsed.success ? parsed.data.calendars.primary : undefined;
  if (!primary) return unreadable("freebusy", "Reading free/busy");

  const [refusal] = primary.errors ?? [];
  if (refusal) {
    return {
      check: "freebusy",
      status: "blocked",
      summary: NOT_YOUR_CALENDAR,
      google: { httpStatus: 200, status: null, reason: refusal.reason ?? null, message: NOT_YOUR_CALENDAR },
      details: [],
    };
  }
  const count = primary.busy.length;
  const blocks = count === 0 ? "no busy blocks" : count === 1 ? "1 busy block" : `${count} busy blocks`;
  return {
    check: "freebusy",
    status: "works",
    summary: `Read your busy times for the next ${FREE_BUSY_DAYS} days: ${blocks}.`,
    google: null,
    details: primary.busy.slice(0, BUSY_SHOWN).map(({ start, end }) => {
      const from = Date.parse(start);
      return `${formatDue(from, false, now)}–${timeOfDay(Date.parse(end))}`;
    }),
  };
}

const CLASSROOM_NAME = "Google Classroom API";
const coursesSchema = z.object({ courses: z.array(z.object({ id: z.string(), name: z.string() })).default([]) });
const courseWorkSchema = z.object({
  courseWork: z
    .array(
      z.object({
        title: z.string(),
        dueDate: z.object({ year: z.number(), month: z.number(), day: z.number() }).optional(),
        dueTime: z.object({ hours: z.number().optional(), minutes: z.number().optional() }).optional(),
      }),
    )
    .default([]),
});
type CourseWork = z.infer<typeof courseWorkSchema>["courseWork"][number];

/** Classroom's due date and time are UTC; shown in India time. */
function dueOf({ dueDate, dueTime }: CourseWork, now: number): string {
  if (!dueDate) return "no due date";
  const { year, month, day } = dueDate;
  if (!dueTime) return `due ${formatDue(Date.UTC(year, month - 1, day), true, now)}`;
  return `due ${formatDue(Date.UTC(year, month - 1, day, dueTime.hours ?? 0, dueTime.minutes ?? 0), false, now)}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Your active Classroom courses, and a few pieces of coursework from the first three. */
async function tryClassroom(api: Api, now: number): Promise<CheckResult> {
  const query = new URLSearchParams({ studentId: "me", courseStates: "ACTIVE", pageSize: "20" });
  const listed = await api(CLASSROOM_NAME, "GET", `${CLASSROOM_API}/courses?${query.toString()}`);
  if (!listed.ok) return failed("classroom", "Listing your courses", listed.sorted);
  const courses = coursesSchema.safeParse(listed.body ?? {});
  if (!courses.success) return unreadable("classroom", "Listing your courses");
  if (courses.data.courses.length === 0) {
    return { check: "classroom", status: "works", summary: "Google answered: you're in no active Classroom courses.", google: null, details: [] };
  }

  const read = courses.data.courses.slice(0, COURSES_READ);
  const workQuery = new URLSearchParams({ courseWorkStates: "PUBLISHED", orderBy: "dueDate desc", pageSize: String(COURSEWORK_PER_COURSE) });
  const replies = await Promise.all(
    read.map((course) => api(CLASSROOM_NAME, "GET", `${CLASSROOM_API}/courses/${encodeURIComponent(course.id)}/courseWork?${workQuery.toString()}`)),
  );
  const details: string[] = [];
  for (const [index, reply] of replies.entries()) {
    if (!reply.ok) return failed("classroom", "Listing coursework", reply.sorted);
    const work = courseWorkSchema.safeParse(reply.body ?? {});
    if (!work.success) return unreadable("classroom", "Listing coursework");
    const name = read[index]?.name ?? "";
    details.push(...work.data.courseWork.map((item) => `${name}: ${item.title}, ${dueOf(item, now)}`));
  }
  const total = courses.data.courses.length;
  return {
    check: "classroom",
    status: "works",
    summary: `Read ${plural(total, "active course", "active courses")}, and ${details.length === 0 ? "no coursework" : plural(details.length, "piece of coursework", "pieces of coursework")}.`,
    google: null,
    details,
  };
}
