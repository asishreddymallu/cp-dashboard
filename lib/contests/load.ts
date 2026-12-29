import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM, CONTEST_KINDS, type ContestKind } from "@/lib/codeforces/rows";
import { DAY_MS } from "@/lib/date";
import { supabaseReason } from "@/lib/supabase/reason";
import { contestEnd, contestState } from "./format";

/** The calendar reaches this far ahead… */
export const CALENDAR_AHEAD_MS = 14 * DAY_MS;
/** …and this far back, so a long round that started yesterday still shows while it runs. */
const CALENDAR_BEHIND_MS = 2 * DAY_MS;
/** Today's banner shows the next round this long before it starts. */
export const BANNER_AHEAD_MS = DAY_MS;
const CALENDAR_LIMIT = 100;

/** A Codeforces round as the calendar shows it. */
export interface ContestSummary {
  contestId: string;
  name: string;
  kind: ContestKind | null;
  /** Epoch ms. */
  startAt: number;
  durationS: number;
  /** Codeforces' phase at the last contest sync: BEFORE, CODING, … FINISHED. */
  phase: string;
  /** What the userscript last saw on Codeforces' contests page; null before it has. */
  registered: boolean | null;
  /** Registered, or submitted to it as a contestant: the round is yours. */
  takingPart: boolean;
}

export type CalendarLoad = { ok: true; contests: ContestSummary[] } | { ok: false; error: string };

/** What Today's banner shows: your running round, another running round, or the next within a day. */
export type BannerChoice =
  | { kind: "yours"; contest: ContestSummary }
  | { kind: "running"; contest: ContestSummary }
  | { kind: "next"; contest: ContestSummary };

const contestRowsSchema = z.array(
  z.object({
    contest_id: z.string(),
    name: z.string(),
    kind: z.enum(CONTEST_KINDS).nullable(),
    start_at: z.string(),
    duration_s: z.number().int(),
    phase: z.string(),
    registered: z.boolean().nullable(),
  }),
);
const myRowsSchema = z.array(z.object({ contest_id: z.string() }));

/**
 * Codeforces rounds from two days ago to two weeks ahead that haven't ended,
 * soonest first, read with the signed-in session so RLS applies.
 */
export async function loadContestCalendar(supabase: SupabaseClient, now: number): Promise<CalendarLoad> {
  const from = new Date(now - CALENDAR_BEHIND_MS).toISOString();
  const [contests, mine] = await Promise.all([
    supabase
      .from("cp_contests")
      .select("contest_id, name, kind, start_at, duration_s, phase, registered")
      .eq("platform", CF_PLATFORM)
      .gte("start_at", from)
      .lte("start_at", new Date(now + CALENDAR_AHEAD_MS).toISOString())
      .order("start_at", { ascending: true })
      .limit(CALENDAR_LIMIT),
    supabase.from("cp_my_contests").select("contest_id").eq("platform", CF_PLATFORM).gte("start_at", from),
  ]);
  const refused = [contests, mine].find((reply) => reply.error);
  if (refused?.error) return failure(supabaseReason(refused.error, refused.status));
  const rows = contestRowsSchema.safeParse(contests.data);
  const myRows = myRowsSchema.safeParse(mine.data);
  if (!rows.success || !myRows.success) return failure("Supabase returned them in an unexpected shape.");

  const yours = new Set(myRows.data.map((row) => row.contest_id));
  return {
    ok: true,
    contests: rows.data
      .map((row) => ({
        contestId: row.contest_id,
        name: row.name,
        kind: row.kind,
        startAt: Date.parse(row.start_at),
        durationS: row.duration_s,
        phase: row.phase,
        registered: row.registered,
        takingPart: yours.has(row.contest_id),
      }))
      .filter((contest) => contestState(contest, now) !== "over"),
  };
}

/** Today's banner: your running round first, then any running round, then the next one within a day. */
export function pickBanner(contests: readonly ContestSummary[], now: number): BannerChoice | null {
  const running = contests.filter((contest) => contestState(contest, now) === "running");
  const yours = running.find((contest) => contest.takingPart);
  if (yours) return { kind: "yours", contest: yours };
  if (running[0]) return { kind: "running", contest: running[0] };
  const next = contests.find(
    (contest) => contestState(contest, now) === "upcoming" && contest.startAt - now <= BANNER_AHEAD_MS,
  );
  return next ? { kind: "next", contest: next } : null;
}

function failure(reason: string): CalendarLoad {
  console.error("[contests] reading the contest calendar failed:", reason);
  return { ok: false, error: `Couldn't read the contests: ${reason}` };
}

/** The round a problem belongs to, while it runs: the workspace shows the time left. */
export interface RunningRound {
  name: string;
  /** Epoch ms. */
  endAt: number;
}

const roundRowsSchema = z.array(z.object({ name: z.string(), start_at: z.string().nullable(), duration_s: z.number().int() }));

/** Round `contestId` if it's running at `now`; null otherwise, or when it can't be read (logged). */
export async function loadRunningRound(supabase: SupabaseClient, contestId: string, now: number): Promise<RunningRound | null> {
  const { data, error, status } = await supabase
    .from("cp_contests")
    .select("name, start_at, duration_s")
    .eq("platform", CF_PLATFORM)
    .eq("contest_id", contestId);
  if (error) {
    console.error(`[contests] reading round ${contestId} failed:`, supabaseReason(error, status));
    return null;
  }
  const [row] = roundRowsSchema.safeParse(data).data ?? [];
  if (!row?.start_at) return null;
  const round = { startAt: Date.parse(row.start_at), durationS: row.duration_s };
  return contestState(round, now) === "running" ? { name: row.name, endAt: contestEnd(round) } : null;
}
