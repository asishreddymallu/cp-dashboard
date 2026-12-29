import { rankForRating, type RatingBand } from "@/lib/rating";

// Whole class names, so Tailwind finds them when it scans the source.
const BAND_TEXT: Record<RatingBand, string> = {
  newbie: "text-rank-newbie",
  pupil: "text-rank-pupil",
  specialist: "text-rank-specialist",
  expert: "text-rank-expert",
  "candidate-master": "text-rank-candidate-master",
  master: "text-rank-master",
  grandmaster: "text-rank-grandmaster",
};

const BAND_BORDER: Record<RatingBand, string> = {
  newbie: "border-rank-newbie-border",
  pupil: "border-rank-pupil-border",
  specialist: "border-rank-specialist-border",
  expert: "border-rank-expert-border",
  "candidate-master": "border-rank-candidate-master-border",
  master: "border-rank-master-border",
  grandmaster: "border-rank-grandmaster-border",
};

/** The text colour of a rating's rank, such as a handle's in a standings table; muted when unrated. */
export function rankTextClass(rating: number | null): string {
  return rating === null ? "text-text-soft" : BAND_TEXT[rankForRating(rating).band];
}

interface RatingChipProps {
  /** A Codeforces rating: a user's rating or a problem's difficulty. */
  rating: number;
  /**
   * "chip" (default): a small bordered chip. "plain": just the number in its
   * rank colour, at the size of whatever holds it, such as a stat tile.
   */
  variant?: "chip" | "plain";
  /** Classes added after the chip's own, such as a font for a number in prose. */
  className?: string;
}

/** A rating in its Codeforces rank colour. The rank's name shows on hover. */
export function RatingChip({ rating, variant = "chip", className }: RatingChipProps) {
  const { title, band } = rankForRating(rating);
  const own =
    variant === "plain"
      ? BAND_TEXT[band]
      : `inline-block rounded-chip border px-2 py-0.75 font-mono text-xs ${BAND_BORDER[band]} ${BAND_TEXT[band]}`;

  return (
    <span title={title} className={className ? `${own} ${className}` : own}>
      {rating}
    </span>
  );
}
