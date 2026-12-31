import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { readCurrentRating } from "@/lib/rating/current";
import { supabaseReason } from "@/lib/supabase/reason";
import type { PickCandidate, PickKind } from "./choose";

export type OfferState = "shown" | "skipped" | "not_today";

/** One row of cp_daily_picks: a problem offered in a slot on a day. A slot's latest attempt is its current offer. */
export interface Offer {
  /** The India-time day, "YYYY-MM-DD". */
  day: string;
  slot: number;
  attempt: number;
  problemId: string;
  kind: PickKind;
  tag: string;
  reason: string;
  state: OfferState;
}

export interface ProblemInfo {
  name: string;
  rating: number | null;
  tags: string[];
}

/**
 * What Today's picks read and write. Reads work with the signed-in session
 * (RLS lets the owner read); writes need the secret key.
 */
export interface PicksStore {
  /** Every offer from `sinceDay` on, today's included. */
  readOffers(sinceDay: string): Promise<Offer[]>;
  /** Adds offers, leaving alone any whose slot and attempt are taken: two requests making the same day can't both win. */
  insertOffers(offers: readonly Offer[]): Promise<void>;
  /** Moves an offer from one state to another; false when it wasn't in `from`. */
  setState(offer: Pick<Offer, "day" | "slot" | "attempt">, from: OfferState, to: OfferState): Promise<boolean>;
  readRating(): Promise<number | null>;
  readTagStats(): Promise<TagRatingRow[]>;
  /** When you last attempted a problem with each tag (epoch ms). */
  readLastAttempts(): Promise<Map<string, number>>;
  readCandidates(range: readonly [number, number], minSolved: number): Promise<PickCandidate[]>;
  readProblems(ids: readonly string[]): Promise<Map<string, ProblemInfo>>;
  /** Of these, the problems you've solved. */
  readSolved(ids: readonly string[]): Promise<Set<string>>;
}

/** Candidates are asked for in the rating bands: a request returns at most this many rows, so more are read a page at a time. */
const PAGE = 1_000;
/** More pages than the problemset has problems to offer in a band; a guard against a loop. */
const MAX_PAGES = 10;
/** A stand-in for the recent-round rule: the picks leave out problems from rounds that ended less than this long ago. */
export const RECENT_CONTEST_DAYS = 30;

const offerRowsSchema = z.array(
  z.object({
    day: z.string(),
    slot: z.number().int(),
    attempt: z.number().int(),
    problem_id: z.string(),
    kind: z.enum(["weak", "stretch"]),
    tag: z.string(),
    reason: z.string(),
    state: z.enum(["shown", "skipped", "not_today"]),
  }),
);
const statRowsSchema = z.array(
  z.object({
    tag: z.string(),
    rating: z.number().int(),
    attempted: z.number().int(),
    solved: z.number().int(),
    wrong_before_solve: z.number().int(),
  }),
);
const practiceRowsSchema = z.array(z.object({ tag: z.string(), last_attempted_at: z.string() }));
const candidateRowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    name: z.string(),
    rating: z.number().int(),
    tags: z.array(z.string()),
    solved_count: z.number().int().nullable(),
  }),
);
const problemRowsSchema = z.array(
  z.object({ problem_id: z.string(), name: z.string(), rating: z.number().int().nullable(), tags: z.array(z.string()) }),
);
const idRowsSchema = z.array(z.object({ problem_id: z.string() }));

type Reply = { data: unknown; error: { message: string } | null; status: number };

export interface PicksClients {
  /** The signed-in session: reads. */
  read: SupabaseClient;
  /** The secret key: writes; null when the server has none. */
  write: SupabaseClient | null;
}

export function createSupabasePicksStore({ read, write }: PicksClients): PicksStore {
  async function rows<T>(what: string, schema: z.ZodType<T>, query: PromiseLike<Reply>): Promise<T> {
    const { data, error, status } = await query;
    if (error) throw new Error(`Supabase couldn't read ${what}: ${supabaseReason(error, status)}`);
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new Error(`Supabase returned ${what} in an unexpected shape.`);
    return parsed.data;
  }

  /** Every page of a query that returns at most PAGE rows a request. */
  async function allPages<T>(what: string, schema: z.ZodType<T[]>, page: (from: number, to: number) => PromiseLike<Reply>): Promise<T[]> {
    const all: T[] = [];
    for (let index = 0; index < MAX_PAGES; index += 1) {
      const found = await rows(what, schema, page(index * PAGE, (index + 1) * PAGE - 1));
      all.push(...found);
      if (found.length < PAGE) break;
    }
    return all;
  }

  const writer = () => {
    if (write === null) throw new Error("The server can't write: SUPABASE_SECRET_KEY isn't set.");
    return write;
  };

  return {
    async readOffers(sinceDay) {
      const found = await rows(
        "your picks",
        offerRowsSchema,
        read
          .from("cp_daily_picks")
          .select("day, slot, attempt, problem_id, kind, tag, reason, state")
          .eq("platform", CF_PLATFORM)
          .gte("day", sinceDay)
          .order("day", { ascending: false })
          .order("slot")
          .order("attempt")
          // Read again after a write in the same render: Next.js would hand back its first answer for an
          // identical GET (fetch memoization), the picks just stored missing from it. A signal opts out.
          .abortSignal(new AbortController().signal),
      );
      return found.map((row) => ({
        day: row.day,
        slot: row.slot,
        attempt: row.attempt,
        problemId: row.problem_id,
        kind: row.kind,
        tag: row.tag,
        reason: row.reason,
        state: row.state,
      }));
    },

    async insertOffers(offers) {
      if (offers.length === 0) return;
      const { error, status } = await writer()
        .from("cp_daily_picks")
        .upsert(
          offers.map((offer) => ({
            platform: CF_PLATFORM,
            day: offer.day,
            slot: offer.slot,
            attempt: offer.attempt,
            problem_id: offer.problemId,
            kind: offer.kind,
            tag: offer.tag,
            reason: offer.reason,
            state: offer.state,
          })),
          { onConflict: "platform,day,slot,attempt", ignoreDuplicates: true },
        );
      if (error) throw new Error(`Supabase couldn't save the picks: ${supabaseReason(error, status)}`);
    },

    async setState(offer, from, to) {
      const { data, error, status } = await writer()
        .from("cp_daily_picks")
        .update({ state: to, updated_at: new Date().toISOString() })
        .eq("platform", CF_PLATFORM)
        .eq("day", offer.day)
        .eq("slot", offer.slot)
        .eq("attempt", offer.attempt)
        .eq("state", from)
        .select("slot");
      if (error) throw new Error(`Supabase couldn't update the pick: ${supabaseReason(error, status)}`);
      return Array.isArray(data) && data.length > 0;
    },

    readRating: () => readCurrentRating(read),

    readTagStats: () =>
      allPages("your tag stats", statRowsSchema, (from, to) =>
        read
          .from("cp_tag_rating_stats")
          .select("tag, rating, attempted, solved, wrong_before_solve")
          .eq("platform", CF_PLATFORM)
          .order("tag")
          .order("rating")
          .range(from, to),
      ),

    async readLastAttempts() {
      const found = await rows(
        "when you last practised each tag",
        practiceRowsSchema,
        read.from("cp_tag_practice").select("tag, last_attempted_at").eq("platform", CF_PLATFORM),
      );
      return new Map(found.map((row) => [row.tag, Date.parse(row.last_attempted_at)]));
    },

    async readCandidates([min, max], minSolved) {
      const found = await allPages("the problems to pick from", candidateRowsSchema, (from, to) =>
        read
          .rpc("cp_pick_candidates", { p_min: min, p_max: max, p_min_solved: minSolved, p_recent_days: RECENT_CONTEST_DAYS })
          .range(from, to),
      );
      return found.map((row) => ({
        problemId: row.problem_id,
        name: row.name,
        rating: row.rating,
        tags: row.tags,
        solvedCount: row.solved_count ?? 0,
      }));
    },

    async readProblems(ids) {
      if (ids.length === 0) return new Map();
      const found = await rows(
        "the picked problems",
        problemRowsSchema,
        read.from("cp_problems").select("problem_id, name, rating, tags").eq("platform", CF_PLATFORM).in("problem_id", [...ids]),
      );
      return new Map(found.map((row) => [row.problem_id, { name: row.name, rating: row.rating, tags: row.tags }]));
    },

    async readSolved(ids) {
      if (ids.length === 0) return new Set();
      const found = await rows(
        "which picks you've solved",
        idRowsSchema,
        read.from("cp_solved_problems").select("problem_id").eq("platform", CF_PLATFORM).in("problem_id", [...ids]),
      );
      return new Set(found.map((row) => row.problem_id));
    },
  };
}
