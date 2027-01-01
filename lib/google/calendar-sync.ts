import "server-only";
import { DAY_MS } from "@/lib/date";
import type { PlannerWrites } from "@/lib/planner/store";
import type { Api } from "./api";
import { ensureCalendar, listChanges, readEvent, removeEvent, writeEvent, type CalendarEvent } from "./calendar";
import { eventBody, eventTimeOf, resolve, SYNC_WINDOW_DAYS, type GoogleSide, type Mapping, type SyncAction, type SyncTask } from "./calendar-rules";
import { syncContestEvents, type ContestSyncSummary } from "./contest-sync";
import type { ContestSyncStore } from "./contest-sync-store";
import type { KernelCourse, SyncStore } from "./sync-store";

/*
 * The two-way sync with the Kernel calendar (Planner part 3, round 1): what
 * changed in Google since the last bookmark, what changed in Kernel since
 * each task's last sync, and resolve() (calendar-rules.ts) for each task.
 */

export interface SyncSummary {
  /** Events made or written from Kernel. */
  pushed: number;
  /** Tasks moved, deleted or brought back from Google. */
  pulled: number;
  /** Events taken away: their task was done or deleted in Kernel. */
  removed: number;
  /** Tasks changed on both sides since the last sync, settled by the rules. */
  conflicts: number;
  errors: string[];
  /** The Codeforces rounds' events, when the run syncs them. */
  contests?: ContestSyncSummary;
}

interface CalendarDeps {
  api: Api;
  store: SyncStore;
  writes: PlannerWrites;
  calendarId: string | null;
  now: number;
}

interface Context extends CalendarDeps {
  calendarId: string;
  courses: Map<string, KernelCourse>;
}

type Done = { ok: true } | { ok: false; error: string };

export async function syncCalendar(
  deps: CalendarDeps & { syncToken: string | null; contests?: ContestSyncStore },
): Promise<{ ok: true; summary: SyncSummary } | { ok: false; error: string }> {
  const { api, store, now } = deps;
  const calendar = await ensureCalendar(api, deps.calendarId);
  if (!calendar.ok) return { ok: false, error: `Finding the Kernel calendar: ${calendar.sorted.summary}` };
  // A calendar made just now has no events: the old bookmark means nothing there.
  let changes = await listChanges(api, calendar.calendarId, calendar.created ? null : deps.syncToken, now);
  if (!changes.ok && changes.expired) changes = await listChanges(api, calendar.calendarId, null, now);
  if (!changes.ok) return { ok: false, error: `Reading the Kernel calendar: ${changes.expired ? "Google's bookmark ran out twice." : changes.sorted.summary}` };

  const [mappings, courses] = await Promise.all([store.calendarMappings(), store.kernelCourses()]);
  if (!mappings.ok) return { ok: false, error: mappings.error };
  if (!courses.ok) return { ok: false, error: courses.error };
  const byTask = new Map(mappings.value.map((mapping) => [mapping.taskId, mapping]));
  if (calendar.created) {
    // The old calendar is gone (deleted in Google): its events aren't deletes of the tasks, so start afresh.
    for (const taskId of byTask.keys()) await store.deleteMapping(taskId);
    byTask.clear();
  }
  const sides = googleSides(changes.events, byTask, changes.full);
  const tasks = await store.syncTasks([...byTask.keys()], now - SYNC_WINDOW_DAYS * DAY_MS);
  if (!tasks.ok) return { ok: false, error: tasks.error };

  const context: Context = { ...deps, calendarId: calendar.calendarId, courses: new Map(courses.value.map((course) => [course.id, course])) };
  const taskById = new Map(tasks.value.map((task) => [task.id, task]));
  const summary: SyncSummary = { pushed: 0, pulled: 0, removed: 0, conflicts: 0, errors: [] };
  for (const id of new Set([...byTask.keys(), ...taskById.keys()])) {
    const task = taskById.get(id) ?? null;
    const mapping = byTask.get(id) ?? null;
    const google = sides.get(id) ?? { kind: "unchanged" };
    if (mapping && task && task.updatedAt > mapping.taskSyncedAt && google.kind !== "unchanged") summary.conflicts += 1;
    const action = resolve({ task, mapping, google, now });
    const done = await apply(context, id, task, mapping, action);
    if (!done.ok) summary.errors.push(`${task?.title ?? "A task"}: ${done.error}`);
    else count(summary, action);
  }
  if (deps.contests) {
    // The rounds, on the same listing: a round's event is never a task's, and a task's never a round's.
    summary.contests = await syncContestEvents(
      { api, store: deps.contests, calendarId: calendar.calendarId, now },
      changes.events,
      changes.full,
      calendar.created,
    );
  }
  await store.saveCalendarSync(new Date(now), { calendarId: calendar.calendarId, syncToken: changes.nextSyncToken, summary });
  return { ok: true, summary };
}

function count(summary: SyncSummary, action: SyncAction): void {
  if (action.do === "insert" || action.do === "update" || action.do === "recreate") summary.pushed += 1;
  if (action.do === "deleteEvent") summary.removed += 1;
  if (action.do === "moveTask" || action.do === "restoreTask" || action.do === "deleteTask") summary.pulled += 1;
}

/**
 * What Google says of each task's event. An event Kernel made whose mapping
 * was lost is taken back (it'll be repainted); in a full listing, a mapped
 * event that isn't there was deleted.
 */
function googleSides(events: readonly CalendarEvent[], byTask: Map<string, Mapping>, full: boolean): Map<string, GoogleSide> {
  const sides = new Map<string, GoogleSide>();
  const byEvent = new Map([...byTask.values()].map((mapping) => [mapping.eventId, mapping]));
  const seen = new Set<string>();
  for (const event of events) {
    const mapping = byEvent.get(event.id);
    const taskId = mapping?.taskId ?? event.taskId;
    if (!taskId) continue; // An event you made yourself on the Kernel calendar: left alone.
    seen.add(event.id);
    if (!mapping) {
      if (!event.cancelled && event.time && !byTask.has(taskId)) {
        byTask.set(taskId, { taskId, eventId: event.id, etag: event.etag, time: event.time, taskSyncedAt: 0, eventUpdatedAt: event.updated ?? 0 });
      }
      continue;
    }
    if (event.cancelled) sides.set(taskId, { kind: "deleted", at: event.updated });
    else if ((event.updated ?? 0) > mapping.eventUpdatedAt) sides.set(taskId, { kind: "changed", event });
  }
  if (full) {
    for (const mapping of byTask.values()) if (!seen.has(mapping.eventId)) sides.set(mapping.taskId, { kind: "deleted", at: null });
  }
  return sides;
}

async function apply(context: Context, id: string, task: SyncTask | null, mapping: Mapping | null, action: SyncAction): Promise<Done> {
  const { store, writes, now } = context;
  const stamp = new Date(now).toISOString();
  switch (action.do) {
    case "nothing":
      return { ok: true };
    case "insert":
    case "recreate":
      return task ? push(context, task, null) : { ok: true };
    case "update":
      return task ? push(context, task, mapping?.eventId ?? null) : { ok: true };
    case "forget":
      return settled(await store.deleteMapping(id));
    case "deleteEvent": {
      if (!mapping) return { ok: true };
      const removed = await removeEvent(context.api, context.calendarId, mapping.eventId);
      return removed.ok ? settled(await store.deleteMapping(id)) : { ok: false, error: removed.sorted.summary };
    }
    case "deleteTask": {
      const written = await writes.updateTask(id, { deleted_at: stamp, updated_at: stamp });
      return written.ok ? settled(await store.deleteMapping(id)) : { ok: false, error: written.error };
    }
    case "moveTask":
    case "restoreTask": {
      if (!task) return { ok: true };
      const changes = { due_at: new Date(action.dueAt).toISOString(), due_all_day: action.allDay, updated_at: stamp };
      const written = await writes.updateTask(id, action.do === "restoreTask" ? { ...changes, deleted_at: null } : changes);
      if (!written.ok) return { ok: false, error: written.error };
      // Kernel's version of everything else goes back out with the new time.
      return push(context, { ...task, dueAt: action.dueAt, dueAllDay: action.allDay, deletedAt: null, updatedAt: now }, mapping?.eventId ?? null);
    }
  }
}

/** Writes Kernel's version of the task to Google, making the event again if it's gone, and remembers both. */
async function push(context: Context, task: SyncTask, eventId: string | null): Promise<Done> {
  if (task.dueAt === null) return { ok: true };
  const dated = { ...task, dueAt: task.dueAt };
  const course = task.courseId ? (context.courses.get(task.courseId) ?? null) : null;
  const body = eventBody(dated, course ? { shortName: course.shortName, colour: course.colour } : null);
  let written = await writeEvent(context.api, context.calendarId, eventId, body);
  if (!written.ok && written.gone && eventId) written = await writeEvent(context.api, context.calendarId, null, body);
  if (!written.ok) return { ok: false, error: written.sorted.summary };
  return settled(
    await context.store.saveMapping(
      {
        taskId: task.id,
        eventId: written.event.id,
        etag: written.event.etag,
        time: eventTimeOf(dated),
        taskSyncedAt: task.updatedAt,
        eventUpdatedAt: written.event.updated ?? context.now,
      },
      new Date(context.now),
    ),
  );
}

function settled(stored: { ok: true } | { ok: false; error: string }): Done {
  return stored.ok ? { ok: true } : { ok: false, error: stored.error };
}

/**
 * Right after a change in Kernel: the one task, against its event as Google
 * has it now (read first, so a change made in Google since isn't written over).
 * A calendar deleted in Google fails here, and the next scheduled sync makes it again.
 */
export async function syncOneTask(deps: CalendarDeps, taskId: string): Promise<Done> {
  const { api, store, now } = deps;
  // Only the scheduled sync makes the calendar, and saves its id: until then there's nothing to push to.
  if (deps.calendarId === null) return { ok: true };
  const calendar = { calendarId: deps.calendarId };
  const [mappings, tasks, courses] = await Promise.all([
    store.calendarMappings(),
    store.syncTasks([taskId], now - SYNC_WINDOW_DAYS * DAY_MS),
    store.kernelCourses(),
  ]);
  if (!mappings.ok) return { ok: false, error: mappings.error };
  if (!tasks.ok) return { ok: false, error: tasks.error };
  if (!courses.ok) return { ok: false, error: courses.error };
  const mapping = mappings.value.find((each) => each.taskId === taskId) ?? null;
  const task = tasks.value.find((each) => each.id === taskId) ?? null;

  let google: GoogleSide = { kind: "unchanged" };
  if (mapping) {
    const read = await readEvent(api, calendar.calendarId, mapping.eventId);
    if (!read.ok) return { ok: false, error: read.sorted.summary };
    // Deleted at an unknown time since the last sync: Kernel's change, just made, counts as later.
    if (!read.event) google = { kind: "deleted", at: mapping.eventUpdatedAt };
    else if ((read.event.updated ?? 0) > mapping.eventUpdatedAt) google = { kind: "changed", event: read.event };
  }
  const context: Context = { ...deps, calendarId: calendar.calendarId, courses: new Map(courses.value.map((course) => [course.id, course])) };
  return apply(context, taskId, task, mapping, resolve({ task, mapping, google, now }));
}
