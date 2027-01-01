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

/** Google grants "email" under its long name. */
const LONG_NAMES: Readonly<Record<string, string>> = {
  email: "https://www.googleapis.com/auth/userinfo.email",
};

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
  const have = new Set(granted);
  const needed = step === "connect" ? IDENTITY : STEP_SCOPES[step];
  return needed.every((scope) => have.has(scope) || have.has(LONG_NAMES[scope] ?? scope));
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
