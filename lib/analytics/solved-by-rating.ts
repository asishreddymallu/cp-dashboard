import { rankForRating, type RatingBand } from "@/lib/rating";

/** A row of cp_solved_by_rating: rating is null for problems Codeforces hasn't rated yet. */
export interface SolvedByRatingRow {
  rating: number | null;
  attempted: number;
  solved: number;
}

export interface SolvedBar {
  /** A multiple of 100. */
  rating: number;
  solved: number;
  band: RatingBand;
  /** Codeforces' rank at that rating, e.g. "Pupil". */
  rankTitle: string;
}

export interface SolvedByRating {
  /** Every 100 from the lowest rating solved to the highest, 0 where nothing was. */
  bars: SolvedBar[];
  /** Rated problems solved. */
  rated: number;
  /** Solved problems without a rating yet, which the bars leave out. */
  unrated: number;
  /** The bar with the most solves, the higher rating if two tie; null with no bars. */
  most: SolvedBar | null;
}

const RATING_STEP = 100;
/** Spacings for the x axis's labels, closest first. */
const LABEL_STEPS = [100, 200, 400, 800, 1600] as const;

/**
 * The bar ratings to label on the x axis: every 100, 200, 400, 800 or 1600,
 * whichever is the closest spacing that keeps to `maxLabels`.
 */
export function barLabels(bars: readonly SolvedBar[], maxLabels: number): number[] {
  for (const step of LABEL_STEPS) {
    const labels = bars.filter(({ rating }) => rating % step === 0).map(({ rating }) => rating);
    if (labels.length > 0 && labels.length <= maxLabels) return labels;
  }
  return [];
}

/** The histogram of distinct problems solved per problem rating. */
export function buildSolvedByRating(rows: readonly SolvedByRatingRow[]): SolvedByRating {
  const unrated = rows.reduce((sum, row) => (row.rating === null ? sum + row.solved : sum), 0);
  const solved = rows.flatMap(({ rating, solved }) =>
    rating !== null && solved > 0
      ? [{ rating: Math.floor(rating / RATING_STEP) * RATING_STEP, solved }]
      : [],
  );
  if (solved.length === 0) return { bars: [], rated: 0, unrated, most: null };

  const ratings = solved.map(({ rating }) => rating);
  const lowest = Math.min(...ratings);
  const bars = Array.from(
    { length: (Math.max(...ratings) - lowest) / RATING_STEP + 1 },
    (_, index): SolvedBar => {
      const rating = lowest + index * RATING_STEP;
      const rank = rankForRating(rating);
      return {
        rating,
        solved: solved.reduce((sum, row) => (row.rating === rating ? sum + row.solved : sum), 0),
        band: rank.band,
        rankTitle: rank.title,
      };
    },
  );

  return {
    bars,
    rated: solved.reduce((sum, row) => sum + row.solved, 0),
    unrated,
    most: bars.reduce((best, bar) => (bar.solved >= best.solved ? bar : best)),
  };
}
