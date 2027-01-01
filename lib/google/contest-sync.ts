import "server-only";
import { DAY_MS } from "@/lib/date";
import type { PlannerContest } from "@/lib/planner/contests";
import type { Api } from "./api";
import { readEvent, removeEvent, writeEvent, type CalendarEvent } from "./calendar";
import { SYNC_WINDOW_DAYS } from "./calendar-rules";
import {
  contestEventBody,
  contestFingerprint,
  resolveContest,
  type ContestAction,
  type ContestGoogleSide,
  type ContestMapping,
} from "./contest-calendar-rules";
import type { ContestSyncStore } from "./contest-sync-store";

/*
 * Codeforces rounds on the Kernel calendar (docs/PLANNER.md): part of the
 * calendar sync, on the same listing of what changed in Google, so it keeps
 * to the same bookmark and lease. Kernel owns these events: see
 * contest-calendar-rules.ts.
 */

export interface ContestSyncSummary {
  /** Events made or written from Kernel (a move in Google put back counts here). */
  pushed: number;
  /** Events taken away: skipped in Kernel, out of the Planner, or cancelled by Codeforces. */
  removed: number;
  /** Rounds skipped because their event was deleted in Google. */
  skipped: number;
  errors: string[];
}

export interface ContestSyncDeps {
  api: Api;
  store: ContestSyncStore;
  calendarId: string;
  now: number;
}

type Done = { ok: true } | { ok: false; error: string };

const UNCHANGED: ContestGoogleSide = { kind: "unchanged" };

/**
 * Every round's event against what changed in Google (`events`, from the
 * calendar sync's listing; `full` when it listed everything). A calendar
 * made afresh (`fresh`) starts with no mappings, so no round is skipped.
 */
export async function syncContestEvents(
  deps: ContestSyncDeps,
  events: readonly CalendarEvent[],
  full: boolean,
  fresh: boolean,
): Promise<ContestSyncSummary> {
  const summary: ContestSyncSummary = { pushed: 0, removed: 0, skipped: 0, errors: [] };
  const mappings = await deps.store.contestMappings();
  if (!mappings.ok) return { ...summary, errors: [`Reading the rounds' events: ${mappings.error}`] };
  const byContest = new Map(mappings.value.map((mapping) => [mapping.contestId, mapping]));
  if (fresh) {
    for (const contestId of byContest.keys()) await deps.store.deleteContestMapping(contestId);
    byContest.clear();
  }
  const sides = contestSides(events, byContest, full);
  const contests = await deps.store.plannerContests([...byContest.keys()], deps.now - SYNC_WINDOW_DAYS * DAY_MS);
  if (!contests.ok) return { ...summary, errors: [`Reading the rounds: ${contests.error}`] };

  const byId = new Map(contests.value.map((contest) => [contest.contestId, contest]));
  for (const contestId of new Set([...byContest.keys(), ...byId.keys()])) {
    const contest = byId.get(contestId) ?? null;
    const mapping = byContest.get(contestId) ?? null;
    const action = resolveContest({ contest, mapping, google: sides.get(contestId) ?? UNCHANGED, now: deps.now });
    const done = await apply(deps, contestId, contest, mapping, action);
    if (!done.ok) summary.errors.push(`${contest?.name ?? `Round ${contestId}`}: ${done.error}`);
    else count(summary, action);
  }
  return summary;
}

/**
 * Right after a change in Kernel (Skip, Include, a type switched): these
 * rounds ("all": every round with an event or in the window), each against
 * its event as Google has it now.
 */
export async function pushContestEvents(deps: Omit<ContestSyncDeps, "calendarId"> & { calendarId: string | null }, ids: readonly string[] | "all"): Promise<Done> {
  // Only the scheduled sync makes the calendar: until then there's nothing to push to.
  if (deps.calendarId === null) return { ok: true };
  const context = { ...deps, calendarId: deps.calendarId };
  const [mappings, contests] = await Promise.all([
    deps.store.contestMappings(),
    deps.store.plannerContests(ids === "all" ? [] : ids, deps.now - SYNC_WINDOW_DAYS * DAY_MS),
  ]);
  if (!mappings.ok) return mappings;
  if (!contests.ok) return contests;
  const byContest = new Map(mappings.value.map((mapping) => [mapping.contestId, mapping]));
  const byId = new Map(contests.value.map((contest) => [contest.contestId, contest]));
  const targets = ids === "all" ? new Set([...byContest.keys(), ...byId.keys()]) : new Set(ids);

  const errors: string[] = [];
  for (const contestId of targets) {
    const mapping = byContest.get(contestId) ?? null;
    let google: ContestGoogleSide = UNCHANGED;
    if (mapping) {
      const read = await readEvent(deps.api, context.calendarId, mapping.eventId);
      if (!read.ok) {
        errors.push(read.sorted.summary);
        continue;
      }
      // Deleted at an unknown time since the last sync.
      if (!read.event) google = { kind: "deleted", at: null };
      else if ((read.event.updated ?? 0) > mapping.eventUpdatedAt) google = { kind: "changed", event: read.event };
    }
    const contest = byId.get(contestId) ?? null;
    const done = await apply(context, contestId, contest, mapping, resolveContest({ contest, mapping, google, now: deps.now }));
    if (!done.ok) errors.push(done.error);
  }
  return errors.length === 0 ? { ok: true } : { ok: false, error: errors.join(" ") };
}

/**
 * What Google says of each round's event. An event Kernel made whose mapping
 * was lost is taken back (it'll be written again); in a full listing, a
 * mapped event that isn't there was deleted.
 */
function contestSides(events: readonly CalendarEvent[], byContest: Map<string, ContestMapping>, full: boolean): Map<string, ContestGoogleSide> {
  const sides = new Map<string, ContestGoogleSide>();
  const byEvent = new Map([...byContest.values()].map((mapping) => [mapping.eventId, mapping]));
  const seen = new Set<string>();
  for (const event of events) {
    const mapping = byEvent.get(event.id);
    const contestId = mapping?.contestId ?? event.contestId;
    if (!contestId) continue; // A task's event, or one you made yourself.
    seen.add(event.id);
    if (!mapping) {
      if (!event.cancelled && event.time?.kind === "timed" && !byContest.has(contestId)) {
        byContest.set(contestId, {
          contestId,
          eventId: event.id,
          etag: event.etag,
          start: event.time.start,
          end: event.time.end,
          fingerprint: "",
          eventUpdatedAt: event.updated ?? 0,
        });
      }
      continue;
    }
    if (event.cancelled) sides.set(contestId, { kind: "deleted", at: event.updated });
    else if ((event.updated ?? 0) > mapping.eventUpdatedAt) sides.set(contestId, { kind: "changed", event });
  }
  if (full) {
    for (const mapping of byContest.values()) if (!seen.has(mapping.eventId)) sides.set(mapping.contestId, { kind: "deleted", at: null });
  }
  return sides;
}

function count(summary: ContestSyncSummary, action: ContestAction): void {
  if (action === "insert" || action === "recreate" || action === "update") summary.pushed += 1;
  if (action === "deleteEvent") summary.removed += 1;
  if (action === "skip") summary.skipped += 1;
}

async function apply(deps: ContestSyncDeps, contestId: string, contest: PlannerContest | null, mapping: ContestMapping | null, action: ContestAction): Promise<Done> {
  const { store } = deps;
  switch (action) {
    case "nothing":
      return { ok: true };
    case "insert":
    case "recreate":
      return contest ? push(deps, contest, null) : { ok: true };
    case "update":
      return contest ? push(deps, contest, mapping?.eventId ?? null) : { ok: true };
    case "forget":
      return settled(await store.deleteContestMapping(contestId));
    case "deleteEvent": {
      if (!mapping) return { ok: true };
      const removed = await removeEvent(deps.api, deps.calendarId, mapping.eventId);
      return removed.ok ? settled(await store.deleteContestMapping(contestId)) : { ok: false, error: removed.sorted.summary };
    }
    case "skip": {
      const skipped = await store.skipContest(contestId, new Date(deps.now));
      return skipped.ok ? settled(await store.deleteContestMapping(contestId)) : { ok: false, error: skipped.error };
    }
  }
}

/** Writes Kernel's version of the round, making the event again if it's gone, and remembers it. */
async function push(deps: ContestSyncDeps, contest: PlannerContest, eventId: string | null): Promise<Done> {
  const body = contestEventBody(contest);
  let written = await writeEvent(deps.api, deps.calendarId, eventId, body);
  if (!written.ok && written.gone && eventId) written = await writeEvent(deps.api, deps.calendarId, null, body);
  if (!written.ok) return { ok: false, error: written.sorted.summary };
  return settled(
    await deps.store.saveContestMapping(
      {
        contestId: contest.contestId,
        eventId: written.event.id,
        etag: written.event.etag,
        start: contest.startAt,
        end: contest.endAt,
        fingerprint: contestFingerprint(contest),
        eventUpdatedAt: written.event.updated ?? deps.now,
      },
      new Date(deps.now),
    ),
  );
}

function settled(stored: { ok: true } | { ok: false; error: string }): Done {
  return stored.ok ? { ok: true } : { ok: false, error: stored.error };
}
