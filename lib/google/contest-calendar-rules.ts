import { contestUrl } from "@/lib/contests/format";
import { DAY_MS, OWNER_TIME_ZONE } from "@/lib/date";
import type { PlannerContest } from "@/lib/planner/contests";
import { timeOfDay } from "@/lib/planner/format";
import { istDateTime, SYNC_WINDOW_DAYS, type EventSeen } from "./calendar-rules";

/*
 * Codeforces rounds on the Kernel calendar (docs/PLANNER.md), free of
 * Google's API. Kernel owns a round's event, read-only in Google: the time is
 * Codeforces', so a move in Google is put back; deleting it in Google skips
 * the round, unless you included it in Kernel after the delete.
 */

/** Google's Graphite: no course colour uses it. */
const CONTEST_COLOR_ID = "8";

/** A round's event, and what Kernel last wrote to it. */
export interface ContestMapping {
  contestId: string;
  eventId: string;
  etag: string | null;
  /** Epoch ms. */
  start: number;
  end: number;
  fingerprint: string;
  /** The event's updated time at the last sync. */
  eventUpdatedAt: number;
}

/** What Google says of a round's event since the last sync. */
export type ContestGoogleSide = { kind: "unchanged" } | { kind: "deleted"; at: number | null } | { kind: "changed"; event: EventSeen };

export type ContestAction = "nothing" | "insert" | "recreate" | "update" | "deleteEvent" | "forget" | "skip";

/** A round in the Planner that ended less than 30 days ago, as tasks due then still show. */
export function wantsContestEvent(contest: PlannerContest | null, now: number): contest is PlannerContest {
  return contest !== null && contest.inPlanner && contest.endAt >= now - SYNC_WINDOW_DAYS * DAY_MS;
}

/** What Kernel writes that Codeforces (or your registration) can change: a new one means the event needs writing. */
export function contestFingerprint(contest: PlannerContest): string {
  return [contest.name, contest.startAt, contest.endAt, contest.registered === true ? "registered" : "not registered"].join("|");
}

/** The event Kernel writes for a round: its name, India time, Graphite, busy once you're registered, its id kept privately. */
export function contestEventBody(contest: PlannerContest) {
  const registered = contest.registered === true;
  return {
    summary: registered ? `${contest.name} · Registered` : contest.name,
    description: [
      `Codeforces round, ${timeOfDay(contest.startAt)}–${timeOfDay(contest.endAt)} India time.${registered ? " You're registered." : ""}`,
      contestUrl(contest.contestId),
      "",
      "Kernel keeps this event: skip the round in Kernel, or delete it here, which skips it too. A move here is put back: Codeforces sets the time.",
    ].join("\n"),
    start: { dateTime: istDateTime(contest.startAt), timeZone: OWNER_TIME_ZONE },
    end: { dateTime: istDateTime(contest.endAt), timeZone: OWNER_TIME_ZONE },
    colorId: CONTEST_COLOR_ID,
    transparency: registered ? "opaque" : "transparent",
    extendedProperties: { private: { kernelContestId: contest.contestId } },
  };
}

interface ResolveInput {
  /** The round as Kernel has it now; null once it's gone from Codeforces (cancelled). */
  contest: PlannerContest | null;
  mapping: ContestMapping | null;
  google: ContestGoogleSide;
  now: number;
}

/** What one round and its event need. Kernel's version always goes out; a delete in Google is a Skip. */
export function resolveContest({ contest, mapping, google, now }: ResolveInput): ContestAction {
  const want = wantsContestEvent(contest, now);
  if (!mapping) return want ? "insert" : "nothing";
  if (google.kind === "deleted") {
    if (!want) return "forget";
    // Your include in Kernel after the delete is the later word; otherwise the delete skips the round.
    const deletedAt = google.at ?? mapping.eventUpdatedAt;
    return contest.decision === "include" && contest.decidedAt !== null && contest.decidedAt > deletedAt ? "recreate" : "skip";
  }
  if (!want) return "deleteEvent";
  // Anything changed in Google (a move, a title) is put back; so is anything Codeforces changed.
  if (google.kind === "changed" || contestFingerprint(contest) !== mapping.fingerprint) return "update";
  return "nothing";
}
