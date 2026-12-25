import { rankForRating, type RatingBand } from "@/lib/rating";

// Whole class names, so Tailwind finds them when it scans the source.
const BAND_CLASSES: Record<RatingBand, string> = {
  newbie: "border-rank-newbie-border text-rank-newbie",
  pupil: "border-rank-pupil-border text-rank-pupil",
  specialist: "border-rank-specialist-border text-rank-specialist",
  expert: "border-rank-expert-border text-rank-expert",
  "candidate-master": "border-rank-candidate-master-border text-rank-candidate-master",
  master: "border-rank-master-border text-rank-master",
  grandmaster: "border-rank-grandmaster-border text-rank-grandmaster",
};

interface RatingChipProps {
  /** A Codeforces rating: a user's rating or a problem's difficulty. */
  rating: number;
}

/** A rating in its Codeforces rank colour. The rank's name shows on hover. */
export function RatingChip({ rating }: RatingChipProps) {
  const { title, band } = rankForRating(rating);

  return (
    <span
      title={title}
      className={`inline-block rounded-chip border px-2 py-0.75 font-mono text-xs ${BAND_CLASSES[band]}`}
    >
      {rating}
    </span>
  );
}
