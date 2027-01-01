/*
 * The Google trial's four steps (Planner part 3, phase 0), each asked of
 * Google separately: if IITH's admins restrict one Google service, asking for
 * everything at once could hide whether the others work. Each step's grant
 * adds to the earlier ones (include_granted_scopes).
 */

export const GOOGLE_STEPS = ["connect", "calendar", "freebusy", "classroom"] as const;
export type GoogleStep = (typeof GOOGLE_STEPS)[number];

export const GOOGLE_SCOPES = {
  calendar: "https://www.googleapis.com/auth/calendar.app.created",
  freebusy: "https://www.googleapis.com/auth/calendar.freebusy",
  courses: "https://www.googleapis.com/auth/classroom.courses.readonly",
  coursework: "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
} as const;

/** Every step asks for these too, so each answer's ID token says which account it is. */
const IDENTITY = ["openid", "email"] as const;

const STEP_SCOPES: Readonly<Record<GoogleStep, readonly string[]>> = {
  connect: [],
  calendar: [GOOGLE_SCOPES.calendar],
  freebusy: [GOOGLE_SCOPES.freebusy],
  classroom: [GOOGLE_SCOPES.courses, GOOGLE_SCOPES.coursework],
};

/**
 * Names Google grants the same permission under, each group one permission:
 * "email" comes back under its long name, and Classroom's coursework scope
 * under its older name, student-submissions (as the IITH account's grant
 * showed on 1 Jan 2027).
 */
const SCOPE_ALIASES: readonly (readonly string[])[] = [
  ["email", "https://www.googleapis.com/auth/userinfo.email"],
  [GOOGLE_SCOPES.coursework, "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly"],
];

export function isGoogleStep(value: unknown): value is GoogleStep {
  return typeof value === "string" && (GOOGLE_STEPS as readonly string[]).includes(value);
}

/** The scopes a step asks Google for: who you are, and what the step tries. */
export function requestScopes(step: GoogleStep): string[] {
  return [...IDENTITY, ...STEP_SCOPES[step]];
}

/**
 * Whether Google granted what `step` adds: who you are for Connect, the
 * step's own scopes for the rest. You can untick a scope on its consent screen.
 */
export function stepGranted(step: GoogleStep, granted: readonly string[]): boolean {
  const needed = step === "connect" ? IDENTITY : STEP_SCOPES[step];
  return needed.every((scope) => scopeGranted(scope, granted));
}

/** Whether Google's list of granted scopes holds `scope`, under any name Google gives that permission. */
export function scopeGranted(scope: string, granted: readonly string[]): boolean {
  const names = SCOPE_ALIASES.find((group) => group.includes(scope)) ?? [scope];
  return names.some((name) => granted.includes(name));
}

export const STEP_LABELS: Readonly<Record<GoogleStep, string>> = {
  connect: "Connect",
  calendar: "Kernel calendar",
  freebusy: "Free/busy",
  classroom: "Classroom",
};

/** What each step lets Kernel do, in plain words, as the settings page lists it. */
export const STEP_ASKS: Readonly<Record<GoogleStep, string>> = {
  connect: "Your email address, to see which account connects: only basic sign-in info.",
  calendar: "Make and manage one calendar called Kernel. Your other calendars stay unseen.",
  freebusy: "See when you're busy on your main calendar, never what.",
  classroom: "Read your Classroom classes, and your own coursework and due dates.",
};
