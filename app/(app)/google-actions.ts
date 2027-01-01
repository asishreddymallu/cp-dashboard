"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOwnerSession } from "@/lib/auth/session";
import { disconnect, runTrial, startStep } from "@/lib/google/connection";
import { PENDING_COOKIE, PENDING_MAX_AGE_MS } from "@/lib/google/oauth";
import { googleDeps, googleRunDeps } from "@/lib/google/server";
import { isGoogleStep } from "@/lib/google/steps";
import { runGoogleSync, type GoogleRun } from "@/lib/google/sync-run";
import { saveCourse as saveCourseWith } from "@/lib/planner/change";
import { plannerChangeDeps } from "@/lib/planner/server";

/*
 * The Google trial's actions, for the settings page (Planner part 3, phase
 * 0). Each checks the owner itself (lib/google/connection.ts); the refresh
 * token never leaves the server.
 */

/** Sends you to Google to allow `step`; it comes back only with what went wrong before leaving. */
export async function connectGoogle(step: unknown): Promise<{ error: string }> {
  if (!isGoogleStep(step)) return { error: "That isn't a step of the Google trial." };
  // The page's own origin, which a server action's POST always carries: Google must know its callback.
  const origin = (await headers()).get("origin");
  const started = await startStep(step, origin, googleDeps());
  if (!started.ok) return { error: started.error };

  (await cookies()).set(PENDING_COOKIE, started.cookie, {
    httpOnly: true,
    secure: started.secure,
    // Lax: sent when Google sends you back to the callback, not with other sites' requests.
    sameSite: "lax",
    path: "/",
    maxAge: PENDING_MAX_AGE_MS / 1000,
  });
  redirect(started.url);
}

export async function runGoogleTrial(): Promise<{ ok: true } | { ok: false; error: string }> {
  return runTrial(googleDeps());
}

export async function disconnectGoogle(): Promise<{ ok: true; note: string | null } | { ok: false; error: string }> {
  return disconnect(googleDeps());
}

/*
 * Planner part 3, round 1: the Classroom import and the calendar sync, by
 * hand. The page shows their last runs; these answer only whether they ran.
 */

type Reply = { ok: true } | { ok: false; error: string };

const NOT_OWNER = "Sign in as the owner first.";
const classroomIdSchema = z.string().min(1).max(64);
const decisionSchema = z.enum(["auto", "include", "skip"]);

function replyOf(run: GoogleRun): Reply {
  if (run.status === "busy") return { ok: false, error: "Another sync is running: try again in a minute." };
  if (run.error) return { ok: false, error: run.error };
  if (run.classroom && "error" in run.classroom) return { ok: false, error: `Classroom: ${run.classroom.error}` };
  if (run.calendar && "error" in run.calendar) return { ok: false, error: `Calendar: ${run.calendar.error}` };
  return { ok: true };
}

const isOwner = async () => (await getOwnerSession()) !== null;

/** Imports Classroom now, then syncs the calendar so what came in is on it. */
export async function importClassroomNow(): Promise<Reply> {
  if (!(await isOwner())) return { ok: false, error: NOT_OWNER };
  return replyOf(await runGoogleSync(googleRunDeps(), { classroom: "now", calendar: true }));
}

export async function syncCalendarNow(): Promise<Reply> {
  if (!(await isOwner())) return { ok: false, error: NOT_OWNER };
  return replyOf(await runGoogleSync(googleRunDeps(), { classroom: "skip", calendar: true }));
}

/** Include or skip a Classroom course whatever the semester filter says, or hand it back to the filter (auto). */
export async function setClassroomDecision(classroomId: unknown, decision: unknown): Promise<Reply> {
  if (!(await isOwner())) return { ok: false, error: NOT_OWNER };
  const id = classroomIdSchema.safeParse(classroomId);
  const choice = decisionSchema.safeParse(decision);
  if (!id.success || !choice.success) return { ok: false, error: "That isn't a Classroom course or a choice." };
  const saved = await googleRunDeps().syncStore.setDecision(id.data, choice.data);
  return saved.ok ? { ok: true } : { ok: false, error: saved.error };
}

/** Links a Classroom course to a Kernel course (or unlinks it), then imports what was waiting for it. */
export async function linkClassroomCourse(classroomId: unknown, courseId: unknown): Promise<Reply> {
  if (!(await isOwner())) return { ok: false, error: NOT_OWNER };
  const id = classroomIdSchema.safeParse(classroomId);
  const course = z.uuid().nullable().safeParse(courseId);
  if (!id.success || !course.success) return { ok: false, error: "That isn't a Classroom course or a Kernel course." };
  const deps = googleRunDeps();
  const linked = await deps.syncStore.linkCourse(id.data, course.data);
  if (!linked.ok) return { ok: false, error: linked.error };
  return course.data === null ? { ok: true } : replyOf(await runGoogleSync(deps, { classroom: "now", calendar: true }));
}

/** "Add as a course": saves the course as the Courses page does, links it, and imports its coursework. */
export async function addClassroomCourse(classroomId: unknown, input: unknown): Promise<Reply> {
  if (!(await isOwner())) return { ok: false, error: NOT_OWNER };
  const id = classroomIdSchema.safeParse(classroomId);
  if (!id.success) return { ok: false, error: "That isn't a Classroom course." };
  const saved = await saveCourseWith(input, plannerChangeDeps());
  if (!saved.ok) return saved;
  return linkClassroomCourse(id.data, saved.id);
}
