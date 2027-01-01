import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse, textResponse } from "@/test/fake-fetch";
import { GOOGLE_SCOPES } from "./steps";
import { failedTrial, runTrialChecks } from "./trial";

const NOW = Date.parse("2027-01-02T10:00:00+05:30");
const ALL = ["openid", "https://www.googleapis.com/auth/userinfo.email", ...Object.values(GOOGLE_SCOPES)];
const CAL = "https://www.googleapis.com/calendar/v3";
const CLASSROOM = "https://classroom.googleapis.com/v1";
const KERNEL_ID = "kernel123@group.calendar.google.com";
const KERNEL_PATH = `${CAL}/calendars/${encodeURIComponent(KERNEL_ID)}`;
const DENIED = { error: { code: 403, message: "The caller does not have permission", status: "PERMISSION_DENIED" } };

type Route = Parameters<typeof fakeFetch>[0];
/** Answers `method url` with `reply`. */
const on = (method: string, url: string, reply: () => Response): Route => (requested, init) =>
  requested === url && (init?.method ?? "GET") === method ? reply() : undefined;

const calendarWorks = [
  on("POST", `${CAL}/calendars`, () => jsonResponse({ id: KERNEL_ID, summary: "Kernel" })),
  on("POST", `${KERNEL_PATH}/events`, () => jsonResponse({ id: "evt1" })),
  on("DELETE", `${KERNEL_PATH}/events/evt1`, () => new Response(null, { status: 204 })),
];
const freeBusyWorks = on("POST", `${CAL}/freeBusy`, () =>
  jsonResponse({
    calendars: {
      primary: {
        busy: [
          { start: "2027-01-04T03:30:00Z", end: "2027-01-04T04:30:00Z" },
          { start: "2027-01-05T08:30:00Z", end: "2027-01-05T10:00:00Z" },
        ],
      },
    },
  }),
);
const COURSES_URL = `${CLASSROOM}/courses?studentId=me&courseStates=ACTIVE&pageSize=20`;
const courseWorkUrl = (id: string) => `${CLASSROOM}/courses/${id}/courseWork?courseWorkStates=PUBLISHED&orderBy=dueDate+desc&pageSize=5`;
const classroomWorks = [
  on("GET", COURSES_URL, () =>
    jsonResponse({ courses: [{ id: "c1", name: "Data Structures" }, { id: "c2", name: "Computer Architecture" }] }),
  ),
  on("GET", courseWorkUrl("c1"), () =>
    jsonResponse({
      courseWork: [
        { title: "Assignment 3", dueDate: { year: 2027, month: 1, day: 8 }, dueTime: { hours: 18, minutes: 29 } },
        { title: "Reading" },
      ],
    }),
  ),
  on("GET", courseWorkUrl("c2"), () => jsonResponse({})),
];

/** The JSON body of the request to `url`. */
function bodyOf(fetchFn: ReturnType<typeof fakeFetch>, url: string): unknown {
  const call = fetchFn.calls.find((each) => each.url === url);
  return JSON.parse(String(call?.init?.body));
}

describe("runTrialChecks: everything allowed and working", () => {
  test("makes the Kernel calendar, adds and deletes a test event, reads free/busy and Classroom", async () => {
    const fetchFn = fakeFetch(...calendarWorks, freeBusyWorks, ...classroomWorks);

    const outcome = await runTrialChecks({ accessToken: "ya29.a", granted: ALL, calendarId: null, now: NOW }, fetchFn);

    expect(outcome.calendarId).toBe(KERNEL_ID);
    expect(outcome.checks).toEqual([
      {
        check: "calendar",
        status: "works",
        summary: "Made the Kernel calendar, then added and deleted a test event.",
        google: null,
        details: ["Test event: Tomorrow, 10:00–10:15, deleted"],
      },
      {
        check: "freebusy",
        status: "works",
        summary: "Read your busy times for the next 7 days: 2 busy blocks.",
        google: null,
        details: ["Mon 4 Jan, 09:00–10:00", "Tue 5 Jan, 14:00–15:30"],
      },
      {
        check: "classroom",
        status: "works",
        summary: "Read 2 active courses, and 2 pieces of coursework.",
        google: null,
        details: ["Data Structures: Assignment 3, due Fri 8 Jan, 23:59", "Data Structures: Reading, no due date"],
      },
    ]);
  });

  test("sends the access token, India time, and the next 7 days", async () => {
    const fetchFn = fakeFetch(...calendarWorks, freeBusyWorks, ...classroomWorks);

    await runTrialChecks({ accessToken: "ya29.a", granted: ALL, calendarId: null, now: NOW }, fetchFn);

    for (const call of fetchFn.calls) {
      expect((call.init?.headers as Record<string, string>).authorization).toBe("Bearer ya29.a");
    }
    expect(bodyOf(fetchFn, `${CAL}/calendars`)).toMatchObject({ summary: "Kernel", timeZone: "Asia/Kolkata" });
    expect(bodyOf(fetchFn, `${KERNEL_PATH}/events`)).toMatchObject({
      summary: "Kernel trial event",
      start: { dateTime: "2027-01-03T10:00:00+05:30", timeZone: "Asia/Kolkata" },
      end: { dateTime: "2027-01-03T10:15:00+05:30", timeZone: "Asia/Kolkata" },
    });
    expect(bodyOf(fetchFn, `${CAL}/freeBusy`)).toEqual({
      timeMin: "2027-01-02T04:30:00.000Z",
      timeMax: "2027-01-09T04:30:00.000Z",
      timeZone: "Asia/Kolkata",
      items: [{ id: "primary" }],
    });
  });
});

describe("runTrialChecks: the Kernel calendar", () => {
  test("reuses the calendar it made before", async () => {
    const fetchFn = fakeFetch(on("GET", KERNEL_PATH, () => jsonResponse({ id: KERNEL_ID })), ...calendarWorks.slice(1));

    const { checks, calendarId } = await runTrialChecks(
      { accessToken: "a", granted: [GOOGLE_SCOPES.calendar, "openid", "email"], calendarId: KERNEL_ID, now: NOW },
      fetchFn,
    );

    expect(calendarId).toBe(KERNEL_ID);
    expect(checks[0]).toMatchObject({ status: "works", summary: "Found the Kernel calendar, then added and deleted a test event." });
    expect(fetchFn.calls.some((call) => call.url === `${CAL}/calendars` && call.init?.method === "POST")).toBe(false);
  });

  test("makes it again when you deleted it", async () => {
    const fetchFn = fakeFetch(on("GET", KERNEL_PATH, () => jsonResponse({ error: { code: 404, message: "Not Found", status: "NOT_FOUND" } }, 404)), ...calendarWorks);

    const { checks } = await runTrialChecks({ accessToken: "a", granted: ALL, calendarId: KERNEL_ID, now: NOW }, fetchFn);

    expect(checks[0]).toMatchObject({ status: "works", summary: "Made the Kernel calendar, then added and deleted a test event." });
  });

  test("blocked when Google refuses to make it, in Google's words", async () => {
    const fetchFn = fakeFetch(on("POST", `${CAL}/calendars`, () => jsonResponse(DENIED, 403)));

    const { checks, calendarId } = await runTrialChecks(
      { accessToken: "a", granted: [GOOGLE_SCOPES.calendar], calendarId: null, now: NOW },
      fetchFn,
    );

    expect(calendarId).toBeNull();
    expect(checks[0]).toEqual({
      check: "calendar",
      status: "blocked",
      summary: "Making the Kernel calendar: Google refused: IITH's settings may not allow this.",
      google: { httpStatus: 403, status: "PERMISSION_DENIED", reason: null, message: "The caller does not have permission" },
      details: [],
    });
  });

  test("keeps the calendar it made when the event fails, and says to delete a test event it couldn't", async () => {
    const eventRefused = fakeFetch(calendarWorks[0] as Route, on("POST", `${KERNEL_PATH}/events`, () => jsonResponse(DENIED, 403)));
    const deleteFails = fakeFetch(...calendarWorks.slice(0, 2), on("DELETE", `${KERNEL_PATH}/events/evt1`, () => textResponse("", 503)));

    const refused = await runTrialChecks({ accessToken: "a", granted: ALL.slice(0, 3), calendarId: null, now: NOW }, eventRefused);
    const stuck = await runTrialChecks({ accessToken: "a", granted: ALL.slice(0, 3), calendarId: null, now: NOW }, deleteFails);

    expect(refused.calendarId).toBe(KERNEL_ID);
    expect(refused.checks[0]).toMatchObject({ status: "blocked", summary: "Adding a test event: Google refused: IITH's settings may not allow this." });
    expect(stuck.checks[0]).toMatchObject({
      status: "error",
      summary: 'Deleting the test event: Google answered HTTP 503. Delete "Kernel trial event" (tomorrow, 10:00) by hand.',
    });
  });
});

describe("runTrialChecks: free/busy and Classroom", () => {
  test("free/busy is blocked when Google answers but not for your calendar", async () => {
    const fetchFn = fakeFetch(
      on("POST", `${CAL}/freeBusy`, () =>
        jsonResponse({ calendars: { primary: { busy: [], errors: [{ domain: "global", reason: "notFound" }] } } }),
      ),
    );

    const { checks } = await runTrialChecks({ accessToken: "a", granted: [GOOGLE_SCOPES.freebusy], calendarId: null, now: NOW }, fetchFn);

    expect(checks[1]).toEqual({
      check: "freebusy",
      status: "blocked",
      summary: "Google answered, but not for your calendar.",
      google: { httpStatus: 200, status: null, reason: "notFound", message: "Google answered, but not for your calendar." },
      details: [],
    });
  });

  test("Classroom with no active courses still works", async () => {
    const fetchFn = fakeFetch(on("GET", COURSES_URL, () => jsonResponse({})));

    const { checks } = await runTrialChecks(
      { accessToken: "a", granted: [GOOGLE_SCOPES.courses, GOOGLE_SCOPES.coursework], calendarId: null, now: NOW },
      fetchFn,
    );

    expect(checks[2]).toMatchObject({ status: "works", summary: "Google answered: you're in no active Classroom courses." });
  });

  test("Classroom is blocked when listing courses is refused", async () => {
    const fetchFn = fakeFetch(on("GET", COURSES_URL, () => jsonResponse(DENIED, 403)));

    const { checks } = await runTrialChecks(
      { accessToken: "a", granted: [GOOGLE_SCOPES.courses, GOOGLE_SCOPES.coursework], calendarId: null, now: NOW },
      fetchFn,
    );

    expect(checks[2]).toMatchObject({ status: "blocked", summary: "Listing your courses: Google refused: IITH's settings may not allow this." });
  });

  test("a check Google never answered is an error with the network's words", async () => {
    const fetchFn = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });

    const { checks } = await runTrialChecks({ accessToken: "a", granted: [GOOGLE_SCOPES.freebusy], calendarId: null, now: NOW }, fetchFn);

    expect(checks[1]).toMatchObject({
      status: "error",
      summary: "Reading free/busy: Couldn't reach Google.",
      google: { httpStatus: null, reason: "network_error", message: "fetch failed" },
    });
  });
});

describe("what isn't allowed", () => {
  test("isn't tried: no request goes to Google for it", async () => {
    const fetchFn = fakeFetch(freeBusyWorks);

    const { checks } = await runTrialChecks({ accessToken: "a", granted: [GOOGLE_SCOPES.freebusy], calendarId: null, now: NOW }, fetchFn);

    expect(checks.map((check) => check.status)).toEqual(["not_allowed", "works", "not_allowed"]);
    expect(checks[0]?.summary).toBe("Not allowed yet: press Allow for this step.");
    expect(fetchFn.calls).toHaveLength(1);
  });

  test("Classroom needs both of its scopes", async () => {
    const { checks } = await runTrialChecks({ accessToken: "a", granted: [GOOGLE_SCOPES.courses], calendarId: null, now: NOW }, fakeFetch());

    expect(checks[2]?.status).toBe("not_allowed");
  });

  test("Classroom runs when Google grants its coursework scope under the older name, as it did on production", async () => {
    const submissions = "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly";
    const fetchFn = fakeFetch(on("GET", COURSES_URL, () => jsonResponse({})));

    const { checks } = await runTrialChecks(
      { accessToken: "a", granted: [GOOGLE_SCOPES.courses, submissions], calendarId: null, now: NOW },
      fetchFn,
    );

    expect(checks[2]).toMatchObject({ status: "works", summary: "Google answered: you're in no active Classroom courses." });
  });
});

describe("failedTrial", () => {
  test("gives every allowed check the refresh's failure, and leaves the rest not allowed", () => {
    const { checks, calendarId } = failedTrial(
      { ok: false, status: 400, error: "admin_policy_enforced", description: "Blocked" },
      [GOOGLE_SCOPES.calendar],
      KERNEL_ID,
    );

    expect(calendarId).toBe(KERNEL_ID);
    expect(checks.map((check) => [check.check, check.status])).toEqual([
      ["calendar", "blocked"],
      ["freebusy", "not_allowed"],
      ["classroom", "not_allowed"],
    ]);
    expect(checks[0]?.google?.reason).toBe("admin_policy_enforced");
  });
});
