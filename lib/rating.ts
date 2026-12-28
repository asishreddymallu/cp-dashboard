/**
 * The 7 colour bands of docs/DESIGN.md. They are coarser than Codeforces'
 * 10 ranks: Master and International Master share a band, and so do the
 * three grandmaster ranks.
 */
export type RatingBand =
  | "newbie"
  | "pupil"
  | "specialist"
  | "expert"
  | "candidate-master"
  | "master"
  | "grandmaster";

export interface Rank {
  /** Codeforces' own rank name, e.g. "International Master". */
  title: string;
  /** The DESIGN.md colour band it is drawn in. */
  band: RatingBand;
}

interface RankStep extends Rank {
  /** Lowest rating that holds this rank. */
  min: number;
}

// Codeforces' rank thresholds, highest first.
const RANK_STEPS: readonly RankStep[] = [
  { min: 3000, title: "Legendary Grandmaster", band: "grandmaster" },
  { min: 2600, title: "International Grandmaster", band: "grandmaster" },
  { min: 2400, title: "Grandmaster", band: "grandmaster" },
  { min: 2300, title: "International Master", band: "master" },
  { min: 2100, title: "Master", band: "master" },
  { min: 1900, title: "Candidate Master", band: "candidate-master" },
  { min: 1600, title: "Expert", band: "expert" },
  { min: 1400, title: "Specialist", band: "specialist" },
  { min: 1200, title: "Pupil", band: "pupil" },
];

/**
 * The Codeforces rank for a rating (a user's rating or a problem's
 * difficulty). Anything below 1200, including a value that isn't a number,
 * is Newbie.
 */
export function rankForRating(rating: number): Rank {
  const step = RANK_STEPS.find(({ min }) => rating >= min);
  return step ? { title: step.title, band: step.band } : { title: "Newbie", band: "newbie" };
}

export interface RatingBandRange {
  band: RatingBand;
  /** The band's lowest rating: minus infinity for Newbie. */
  min: number;
  /** Where the next band begins: infinity for the grandmaster band. */
  max: number;
}

/** A band begins at its lowest rank: RANK_STEPS runs highest first, so the last entry per band wins. */
const BAND_STARTS = [...new Map(RANK_STEPS.map(({ band, min }) => [band, min] as const))].sort(
  ([, a], [, b]) => a - b,
);

/** The 7 colour bands from lowest to highest, for shading a rating chart. */
export const RATING_BANDS: readonly RatingBandRange[] = [
  ["newbie", Number.NEGATIVE_INFINITY] as const,
  ...BAND_STARTS,
].map(([band, min], index, starts) => ({
  band,
  min,
  max: starts[index + 1]?.[1] ?? Number.POSITIVE_INFINITY,
}));

/** A band's colour as a CSS value, for chart marks that take a colour rather than a class. */
export function rankColor(band: RatingBand): string {
  return `var(--color-rank-${band})`;
}

/** "+38", "−86" with a true minus sign, or "±0". */
export function formatRatingChange(change: number): string {
  if (change > 0) return `+${change}`;
  if (change < 0) return `\u2212${-change}`;
  return "±0";
}
