import "server-only";
import type { GoogleEnv } from "@/lib/env";
import type { PlannerWrites } from "@/lib/planner/store";
import type { FetchFn } from "@/lib/probe/run";
import { syncCalendar, syncOneTask, type SyncSummary } from "./calendar-sync";
import { pushContestEvents } from "./contest-sync";
import type { ContestSyncStore } from "./contest-sync-store";
import { importClassroom, type ImportSummary } from "./import";
import { openSession, type Session } from "./session";
import { stepGranted } from "./steps";
import type { GoogleStore } from "./store";
import type { SyncState, SyncStore } from "./sync-store";

/*
 * One Google run (Planner part 3, round 1), for the schedule and the Settings
 * buttons: the Classroom import when it's due (every 2 hours) or asked for,
 * then the calendar sync, one run at a time. And the push right after a
 * change in Kernel. The caller has checked who asked.
 */

export interface RunDeps {
  google: GoogleEnv | null;
  problem: string | null;
  store: GoogleStore;
  syncStore: SyncStore;
  /** The Codeforces rounds' events on the Kernel calendar. */
  contestStore: ContestSyncStore;
  writes: PlannerWrites;
  fetchFn: FetchFn;
  now: number;
}

type Part<T> = T | { skipped: string } | { error: string } | null;

export type GoogleRun =
  | { status: "busy" }
  | { status: "done"; ok: boolean; error?: string; classroom: Part<ImportSummary>; calendar: Part<SyncSummary> };

const IMPORT_EVERY_MS = 2 * 60 * 60_000;

interface RunAsk {
  /** due: the schedule's, every 2 hours; now: the button's; skip: calendar only. */
  classroom: "due" | "now" | "skip";
  calendar: boolean;
}

export async function runGoogleSync(deps: RunDeps, ask: RunAsk): Promise<GoogleRun> {
  const failed = (error: string): GoogleRun => ({ status: "done", ok: false, error, classroom: null, calendar: null });
  if (!deps.google) return failed(`Google isn't set up here: ${deps.problem ?? "check the Google settings"}.`);
  if (!(await deps.syncStore.acquireLease(deps.now))) return { status: "busy" };
  try {
    const session = await openSession(deps);
    if (!session.ok) return failed(session.error);
    const state = await deps.syncStore.syncState();
    if (!state.ok) return failed(state.error);
    // Classroom first, so what it imports goes on the calendar in the same run.
    const classroom = ask.classroom === "skip" ? null : await runImport(deps, session, state.value, ask.classroom);
    const calendar = ask.calendar ? await runCalendar(deps, session, state.value) : null;
    const ok = !(classroom && "error" in classroom) && !(calendar && "error" in calendar);
    return { status: "done", ok, classroom, calendar };
  } finally {
    await deps.syncStore.releaseLease();
  }
}

async function runImport(deps: RunDeps, session: Session & { ok: true }, state: SyncState, when: "due" | "now"): Promise<Part<ImportSummary>> {
  if (!stepGranted("classroom", session.scopes)) return { skipped: "Classroom isn't allowed: allow it on Planner settings." };
  if (when === "due" && state.lastImportAt !== null && deps.now - state.lastImportAt < IMPORT_EVERY_MS) {
    return { skipped: "Imported less than 2 hours ago." };
  }
  const run = await importClassroom({ api: session.api, store: deps.syncStore, writes: deps.writes, now: deps.now });
  return run.ok ? run.summary : { error: run.error };
}

async function runCalendar(deps: RunDeps, session: Session & { ok: true }, state: SyncState): Promise<Part<SyncSummary>> {
  if (!stepGranted("calendar", session.scopes)) return { skipped: "The Kernel calendar isn't allowed: allow it on Planner settings." };
  const run = await syncCalendar({
    api: session.api,
    store: deps.syncStore,
    writes: deps.writes,
    // The trial made a Kernel calendar: the sync uses it.
    calendarId: state.calendarId ?? session.connection.calendarId,
    syncToken: state.syncToken,
    contests: deps.contestStore,
    now: deps.now,
  });
  return run.ok ? run.summary : { error: run.error };
}

/**
 * Right after a change in Kernel: the one task to its event. Best-effort: when
 * Google is off, another run holds the lease, or anything fails, the next
 * scheduled run catches up.
 */
export async function pushTask(deps: RunDeps, taskId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!deps.google) return { ok: true };
  if (!(await deps.syncStore.acquireLease(deps.now))) return { ok: true };
  try {
    const session = await openSession(deps);
    if (!session.ok) return { ok: false, error: session.error };
    if (!stepGranted("calendar", session.scopes)) return { ok: true };
    const state = await deps.syncStore.syncState();
    if (!state.ok) return { ok: false, error: state.error };
    return await syncOneTask(
      { api: session.api, store: deps.syncStore, writes: deps.writes, calendarId: state.value.calendarId ?? session.connection.calendarId, now: deps.now },
      taskId,
    );
  } finally {
    await deps.syncStore.releaseLease();
  }
}

/**
 * Right after a change to the Planner's rounds (Skip, Include, a type
 * switched): those rounds' events ("all" for a type). Best-effort, as
 * pushTask is: the next scheduled run catches up.
 */
export async function pushContests(deps: RunDeps, ids: readonly string[] | "all"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!deps.google) return { ok: true };
  if (!(await deps.syncStore.acquireLease(deps.now))) return { ok: true };
  try {
    const session = await openSession(deps);
    if (!session.ok) return { ok: false, error: session.error };
    if (!stepGranted("calendar", session.scopes)) return { ok: true };
    const state = await deps.syncStore.syncState();
    if (!state.ok) return { ok: false, error: state.error };
    return await pushContestEvents(
      { api: session.api, store: deps.contestStore, calendarId: state.value.calendarId ?? session.connection.calendarId, now: deps.now },
      ids,
    );
  } finally {
    await deps.syncStore.releaseLease();
  }
}
