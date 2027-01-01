import { describe, expect, test } from "vitest";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { googleApi } from "./api";
import { listCourses, listCoursework } from "./classroom";

const API = "https://classroom.googleapis.com/v1";

/** Answers GET requests whose path is `path`, by their pageToken. */
const pages = (path: string, byToken: Record<string, unknown>) => (url: string) => {
  const parsed = new URL(url);
  if (parsed.origin + parsed.pathname !== `${API}${path}`) return undefined;
  const body = byToken[parsed.searchParams.get("pageToken") ?? ""];
  return body === undefined ? undefined : jsonResponse(body);
};

describe("listCourses", () => {
  test("lists your active courses across pages, with when Classroom made each", async () => {
    const fetchFn = fakeFetch(
      pages("/courses", {
        "": { courses: [{ id: "c1", name: "MA 2120 - Sep 2026", creationTime: "2026-08-03T05:00:00Z" }], nextPageToken: "p2" },
        p2: { courses: [{ id: "c2", name: "CS2233", section: "Jan 2027", descriptionHeading: "Data Structures" }] },
      }),
    );

    const listed = await listCourses(googleApi("ya29.a", fetchFn));

    expect(listed).toEqual({
      ok: true,
      value: [
        { id: "c1", name: "MA 2120 - Sep 2026", section: null, heading: null, createdAt: Date.parse("2026-08-03T05:00:00Z") },
        { id: "c2", name: "CS2233", section: "Jan 2027", heading: "Data Structures", createdAt: null },
      ],
    });
    const first = new URL(fetchFn.calls[0]?.url ?? "");
    expect(Object.fromEntries(first.searchParams)).toEqual({ studentId: "me", courseStates: "ACTIVE", pageSize: "100" });
  });

  test("gives Google's refusal, sorted", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ error: { code: 403, message: "No", status: "PERMISSION_DENIED" } }, 403));

    expect(await listCourses(googleApi("a", fetchFn))).toMatchObject({ ok: false, sorted: { status: "blocked" } });
  });
});

describe("listCoursework", () => {
  test("reads each piece of published coursework with your submission's state", async () => {
    const fetchFn = fakeFetch(
      pages("/courses/c2/courseWork", {
        "": {
          courseWork: [
            { id: "w1", title: "Assignment 1", dueDate: { year: 2027, month: 1, day: 8 }, dueTime: { hours: 18, minutes: 29 }, alternateLink: "https://classroom.google.com/w1" },
            { id: "w2", title: "Reading" },
          ],
        },
      }),
      pages("/courses/c2/courseWork/-/studentSubmissions", {
        "": { studentSubmissions: [{ courseWorkId: "w1", state: "TURNED_IN", updateTime: "2027-01-06T10:00:00Z" }] },
      }),
    );

    const listed = await listCoursework(googleApi("a", fetchFn), "c2");

    expect(listed).toEqual({
      ok: true,
      value: [
        {
          id: "w1",
          title: "Assignment 1",
          due: { at: Date.parse("2027-01-08T23:59:00+05:30"), allDay: true },
          link: "https://classroom.google.com/w1",
          submissionState: "TURNED_IN",
          submittedAt: Date.parse("2027-01-06T10:00:00Z"),
        },
        { id: "w2", title: "Reading", due: null, link: null, submissionState: null, submittedAt: null },
      ],
    });
    const submissions = fetchFn.calls.find((call) => call.url.includes("studentSubmissions"));
    expect(new URL(submissions?.url ?? "").searchParams.get("userId")).toBe("me");
  });

  test("stops at Google's refusal of either list", async () => {
    const fetchFn = fakeFetch(
      pages("/courses/c2/courseWork", { "": { courseWork: [] } }),
      () => jsonResponse({ error: { code: 403, message: "@ClassroomApiDisabled", status: "PERMISSION_DENIED" } }, 403),
    );

    expect(await listCoursework(googleApi("a", fetchFn), "c2")).toMatchObject({ ok: false, sorted: { status: "blocked" } });
  });
});
