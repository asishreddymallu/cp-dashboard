import { describe, expect, test } from "vitest";
import { GOOGLE_STEPS, isGoogleStep, requestScopes, stepGranted } from "./steps";

const CALENDAR = "https://www.googleapis.com/auth/calendar.app.created";
const FREEBUSY = "https://www.googleapis.com/auth/calendar.freebusy";
const COURSES = "https://www.googleapis.com/auth/classroom.courses.readonly";
const COURSEWORK = "https://www.googleapis.com/auth/classroom.coursework.me.readonly";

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
