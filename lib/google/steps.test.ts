import { describe, expect, test } from "vitest";
import { GOOGLE_STEPS, isGoogleStep, requestScopes, scopeGranted, stepGranted } from "./steps";

const CALENDAR = "https://www.googleapis.com/auth/calendar.app.created";
const FREEBUSY = "https://www.googleapis.com/auth/calendar.freebusy";
const COURSES = "https://www.googleapis.com/auth/classroom.courses.readonly";
const COURSEWORK = "https://www.googleapis.com/auth/classroom.coursework.me.readonly";
const EMAIL_LONG = "https://www.googleapis.com/auth/userinfo.email";

describe("the trial's four steps", () => {
  test("go in order: connect, then the calendar, free/busy and Classroom", () => {
    expect(GOOGLE_STEPS).toEqual(["connect", "calendar", "freebusy", "classroom"]);
    expect(isGoogleStep("classroom")).toBe(true);
    expect(isGoogleStep("gmail")).toBe(false);
  });

  test("each asks for openid and email too, so every answer says which account it is", () => {
    expect(requestScopes("connect")).toEqual(["openid", "email"]);
    expect(requestScopes("calendar")).toEqual(["openid", "email", CALENDAR]);
    expect(requestScopes("freebusy")).toEqual(["openid", "email", FREEBUSY]);
    expect(requestScopes("classroom")).toEqual(["openid", "email", COURSES, COURSEWORK]);
  });
});

describe("stepGranted", () => {
  const granted = ["openid", "https://www.googleapis.com/auth/userinfo.email", CALENDAR, COURSES];

  test("reads Google's long name for email as email", () => {
    expect(stepGranted("connect", granted)).toBe(true);
  });

  test("needs every scope the step asks for", () => {
    expect(stepGranted("calendar", granted)).toBe(true);
    expect(stepGranted("freebusy", granted)).toBe(false);
    expect(stepGranted("classroom", granted)).toBe(false);
    expect(stepGranted("classroom", [...granted, COURSEWORK])).toBe(true);
  });
});

describe("scopeGranted: the names Google grants a scope under", () => {
  const SUBMISSIONS = "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly";

  test("Classroom's coursework scope, granted under its older name student-submissions (as production's grant showed)", () => {
    expect(scopeGranted(COURSEWORK, [SUBMISSIONS])).toBe(true);
  });

  test("and the other way round: the older name, granted as coursework", () => {
    expect(scopeGranted(SUBMISSIONS, [COURSEWORK])).toBe(true);
  });

  test("email under its long name, and the long name as email", () => {
    expect(scopeGranted("email", [EMAIL_LONG])).toBe(true);
    expect(scopeGranted(EMAIL_LONG, ["email"])).toBe(true);
  });

  test("a scope by its own name, and never another scope", () => {
    expect(scopeGranted(COURSES, [COURSES])).toBe(true);
    expect(scopeGranted(COURSES, [COURSEWORK, SUBMISSIONS])).toBe(false);
    expect(scopeGranted(COURSEWORK, [COURSES])).toBe(false);
  });

  test("the Classroom step is granted by Google's list as production stored it", () => {
    const stored = [CALENDAR, "openid", SUBMISSIONS, FREEBUSY, COURSES, EMAIL_LONG];

    expect(GOOGLE_STEPS.filter((step) => stepGranted(step, stored))).toEqual(["connect", "calendar", "freebusy", "classroom"]);
  });
});
