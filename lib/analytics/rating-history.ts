import { DAY_MS, formatDay, IST_OFFSET_MS, istDay } from "@/lib/date";
import { RATING_BANDS, rankForRating, type RatingBand } from "@/lib/rating";

/** A row of cp_rating_changes: one rated contest. */
export interface RatingChangeRow {
  contest_id: string;
  contest_name: string;
  /** The place in the contest's standings. */
  rank: number;
  old_rating: number;
  new_rating: number;
  /** When Codeforces applied the change (ISO). */
  rated_at: string;
}

export interface RatingPoint {
  /** When the change was applied, epoch ms. */
  at: number;
  /** "Tue 12 May 2026", in India. */
  day: string;
  /** The rating after the contest. */
  rating: number;
  change: number;
  /** The place in the contest's standings. */
  place: number;
  contestId: string;
  contestName: string;
  band: RatingBand;
  /** Codeforces' rank at the new rating, e.g. "Specialist". */
  rankTitle: string;
}

/** A colour band's stretch of the rating axis. */
export interface RatingArea {
  band: RatingBand;
  from: number;
  to: number;
}

export interface RatingHistory {
  /** One per rated contest, oldest first. */
  points: RatingPoint[];
  /** The rating axis: 100 beyond the lowest and highest ratings, on 100s. */
  domain: [number, number];
  /** The colour bands behind the line, cut to the domain. */
  areas: RatingArea[];
  /** The rating axis's ticks. */
  ticks: number[];
  /** The time axis, epoch ms. */
  timeDomain: [number, number];
  current: RatingPoint;
  /** The first contest that reached the highest rating. */
  peak: RatingPoint;
}

const RATING_STEP = 100;
/** A lone contest gets half a month of time axis either side. */
const LONE_POINT_PADDING_MS = 15 * DAY_MS;
/** Month steps for the time axis's ticks, smallest first. */
const TICK_STEPS_IN_MONTHS = [1, 2, 3, 6, 12, 24, 60, 120] as const;

/** The history for the rating chart, or null before the first rated contest. */
export function buildRatingHistory(rows: readonly RatingChangeRow[]): RatingHistory | null {
  // sort is stable: contests rated at the same moment keep the loader's order.
  const points = rows.map(toPoint).sort((a, b) => a.at - b.at);
  const first = points[0];
  const current = points.at(-1);
  if (!first || !current) return null;

  const ratings = points.map(({ rating }) => rating);
  const domain = ratingDomain(Math.min(...ratings), Math.max(...ratings));
  return {
    points,
    domain,
    areas: bandAreas(domain),
    ticks: ratingTicks(domain),
    timeDomain:
      first.at === current.at
        ? [first.at - LONE_POINT_PADDING_MS, first.at + LONE_POINT_PADDING_MS]
        : [first.at, current.at],
    current,
    peak: points.reduce((best, point) => (point.rating > best.rating ? point : best)),
  };
}

/**
 * Ticks for the time axis: the 1st of every month, every 2nd, 3rd, 6th and so
 * on (in India time), the closest spacing that keeps to `maxTicks`. With no
 * month starting inside the span, the middle of it.
 */
export function monthTicks(from: number, to: number, maxTicks: number): number[] {
  const starts = monthStarts(from, to);
  for (const step of TICK_STEPS_IN_MONTHS) {
    const ticks = starts.filter(({ month }) => month % step === 0).map(({ at }) => at);
    if (ticks.length > 0 && ticks.length <= maxTicks) return ticks;
  }
  return [starts[0]?.at ?? (from + to) / 2];
}

function toPoint(row: RatingChangeRow): RatingPoint {
  const at = Date.parse(row.rated_at);
  const rank = rankForRating(row.new_rating);
  return {
    at,
    day: formatDay(istDay(at)),
    rating: row.new_rating,
    change: row.new_rating - row.old_rating,
    place: row.rank,
    contestId: row.contest_id,
    contestName: row.contest_name,
    band: rank.band,
    rankTitle: rank.title,
  };
}

function ratingDomain(lowest: number, highest: number): [number, number] {
  return [
    Math.max(0, Math.floor((lowest - RATING_STEP) / RATING_STEP) * RATING_STEP),
    Math.ceil((highest + RATING_STEP) / RATING_STEP) * RATING_STEP,
  ];
}

function bandAreas([lo, hi]: [number, number]): RatingArea[] {
  return RATING_BANDS.map(({ band, min, max }) => ({
    band,
    from: Math.max(min, lo),
    to: Math.min(max, hi),
  })).filter(({ from, to }) => from < to);
}

/**
 * Where the bands change, as on Codeforces' own rating graph. With fewer than
 * two of those inside the axis, its ends too, so there's always a scale.
 */
function ratingTicks([lo, hi]: [number, number]): number[] {
  const changes = RATING_BANDS.slice(1)
    .map(({ min }) => min)
    .filter((min) => min > lo && min < hi);
  return changes.length >= 2 ? changes : [lo, ...changes, hi];
}

/** The 1st of each month from `from` to `to`, in India: `month` counts months since year 0. */
function monthStarts(from: number, to: number): { month: number; at: number }[] {
  const firstMonth = monthCount(from);
  return Array.from({ length: monthCount(to) - firstMonth + 1 }, (_, index) => {
    const month = firstMonth + index;
    return { month, at: Date.UTC(Math.floor(month / 12), month % 12, 1) - IST_OFFSET_MS };
  }).filter(({ at }) => at >= from && at <= to);
}

function monthCount(at: number): number {
  const ist = new Date(at + IST_OFFSET_MS);
  return ist.getUTCFullYear() * 12 + ist.getUTCMonth();
}
