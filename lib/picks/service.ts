import { DAY_MS, istDay } from "@/lib/date";
import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import { candidateRange, choosePicks, SLOTS, type ChooseInput, type Pick as ChosenPick, type PickKind } from "./choose";
import type { Offer, PicksStore } from "./store";

/** How far back the picks look for what to vary from and what not to offer again. */
export const HISTORY_DAYS = 14;
/** Tags picked in the last 2 days are a little less likely today. */
const RECENT_TAG_DAYS = 2;
/** A problem offered in the last week isn't offered again. */
const RECENT_OFFER_DAYS = 7;
/** A problem you skipped isn't offered for this long. */
const SKIP_COOLDOWN_DAYS = 14;
/** Only problems this many people solved: a tested one. */
export const PICK_MIN_SOLVED = 1_000;
/** The floor drops to this when the first reads leave too few problems to choose from. */
const FALLBACK_MIN_SOLVED = 100;
const ENOUGH_CANDIDATES = 40;

export interface PicksDeps {
  store: PicksStore;
  /** Epoch ms. */
  now: () => number;
}

export interface TodayPick {
  slot: number;
  kind: PickKind;
  attempt: number;
  problemId: string;
  name: string;
  rating: number | null;
  tags: string[];
  /** The tag the pick is aimed at. */
  tag: string;
  reason: string;
  /** shown, or hidden for today with Not today (it can be put back). */
  state: "shown" | "not_today";
  /** You solved it: Today's card marks it done. */
  done: boolean;
}

export interface TodayPicks {
  /** The India-time day these are for. */
  day: string;
  picks: TodayPick[];
}

export type PicksLoad = { ok: true; data: TodayPicks } | { ok: false; error: string };

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The date `days` before `day`, as "YYYY-MM-DD". */
export function dayBefore(day: string, days: number): string {
  return istDay(Date.parse(`${day}T00:00:00Z`) - days * DAY_MS + DAY_MS / 2);
}

/**
 * Where an unrated account stands, for the bands: the 75th-percentile level
 * of the problems it has solved, or 800 with none.
 */
export function standInRating(stats: readonly TagRatingRow[]): number {
  const levels = stats
    .filter((row) => row.solved > 0)
    .flatMap((row) => Array.from({ length: row.solved }, () => row.rating))
    .sort((a, b) => a - b);
  if (levels.length === 0) return 800;
  return levels[Math.min(levels.length - 1, Math.floor(levels.length * 0.75))] ?? 800;
}

/** Each slot's latest offer on `day`. */
export function currentOffers(offers: readonly Offer[], day: string): Map<number, Offer> {
  const current = new Map<number, Offer>();
  for (const offer of offers) {
    if (offer.day !== day) continue;
    const had = current.get(offer.slot);
    if (had === undefined || offer.attempt > had.attempt) current.set(offer.slot, offer);
  }
  return current;
}

/** What the chooser should steer clear of, from the offers so far. */
function historyOf(offers: readonly Offer[], day: string): Pick<ChooseInput, "recentTags" | "avoidProblems"> {
  const recentFrom = dayBefore(day, RECENT_TAG_DAYS);
  const offeredFrom = dayBefore(day, RECENT_OFFER_DAYS);
  const skippedFrom = dayBefore(day, SKIP_COOLDOWN_DAYS);
  const recentTags = new Set<string>();
  const avoidProblems = new Set<string>();
  for (const offer of offers) {
    if (offer.day >= recentFrom && offer.day < day) recentTags.add(offer.tag);
    // Hidden with Not today, a problem may come back the next day; today's own offers still count, so a replacement differs.
    const mayComeBack = offer.state === "not_today" && offer.day < day;
    if (offer.day >= offeredFrom && !mayComeBack) avoidProblems.add(offer.problemId);
    if (offer.state === "skipped" && offer.day >= skippedFrom) avoidProblems.add(offer.problemId);
  }
  return { recentTags, avoidProblems };
}

/** Everything the chooser needs, read from the database and the offers so far. */
export async function gatherInput(
  deps: PicksDeps,
  day: string,
  offers: readonly Offer[],
  avoid: { tags: ReadonlySet<string>; problems: ReadonlySet<string> },
): Promise<ChooseInput> {
  const { store, now } = deps;
  const [rating, stats, lastAttempt] = await Promise.all([store.readRating(), store.readTagStats(), store.readLastAttempts()]);
  const stand = rating ?? standInRating(stats);
  const range = candidateRange(stand);
  let candidates = await store.readCandidates(range, PICK_MIN_SOLVED);
  if (candidates.length < ENOUGH_CANDIDATES) candidates = await store.readCandidates(range, FALLBACK_MIN_SOLVED);
  const history = historyOf(offers, day);
  return {
    rating: stand,
    day,
    now: now(),
    stats,
    lastAttempt,
    candidates,
    recentTags: history.recentTags,
    avoidTags: avoid.tags,
    avoidProblems: new Set([...history.avoidProblems, ...avoid.problems]),
  };
}

const toOffer = (day: string, pick: ChosenPick, attempt: number): Offer => ({ ...pick, day, attempt, state: "shown" });

/** Chooses and stores the day's picks: one insert, which leaves alone any slot another request got to first. */
async function generate(deps: PicksDeps, day: string, offers: readonly Offer[]): Promise<void> {
  const input = await gatherInput(deps, day, offers, { tags: new Set(), problems: new Set() });
  const picks = choosePicks(input, SLOTS);
  await deps.store.insertOffers(picks.map((pick) => toOffer(day, pick, 1)));
}

/**
 * Today's picks, as they stand: made the first time anyone asks on an India-time
 * day and kept for the rest of it, so they don't shuffle as your stats move.
 * Done is whether you've solved it, read now.
 */
export async function loadTodaysPicks(deps: PicksDeps): Promise<PicksLoad> {
  const day = istDay(deps.now());
  try {
    const since = dayBefore(day, HISTORY_DAYS);
    let offers = await deps.store.readOffers(since);
    if (!offers.some((offer) => offer.day === day)) {
      await generate(deps, day, offers);
      offers = await deps.store.readOffers(since);
    }
    const current = [...currentOffers(offers, day).values()].filter((offer) => offer.state !== "skipped");
    const ids = current.map((offer) => offer.problemId);
    const [problems, solved] = await Promise.all([deps.store.readProblems(ids), deps.store.readSolved(ids)]);
    const picks = current
      .sort((a, b) => a.slot - b.slot)
      .map((offer): TodayPick => {
        const problem = problems.get(offer.problemId);
        return {
          slot: offer.slot,
          kind: offer.kind,
          attempt: offer.attempt,
          problemId: offer.problemId,
          name: problem?.name ?? offer.problemId,
          rating: problem?.rating ?? null,
          tags: problem?.tags ?? [],
          tag: offer.tag,
          reason: offer.reason,
          state: offer.state === "not_today" ? "not_today" : "shown",
          done: solved.has(offer.problemId),
        };
      });
    return { ok: true, data: { day, picks } };
  } catch (error: unknown) {
    console.error("[picks] reading today's picks failed:", describe(error));
    return { ok: false, error: `Couldn't read today's picks: ${describe(error)}` };
  }
}

