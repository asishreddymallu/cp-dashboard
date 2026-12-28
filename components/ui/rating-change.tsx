import { formatRatingChange } from "@/lib/rating";

const TONE_CLASSES = {
  up: "text-ok",
  down: "text-bad",
  none: "text-text-muted",
} as const;

interface RatingChangeProps {
  change: number;
  /** Words a screen reader hears before the number, such as ", last contest ". */
  label?: string;
  /** Classes put before the colour, such as a text size. */
  className?: string;
}

/** A signed rating change: green up, red down, muted at zero. The sign says it without the colour. */
export function RatingChange({ change, label, className }: RatingChangeProps) {
  const tone = TONE_CLASSES[change > 0 ? "up" : change < 0 ? "down" : "none"];

  return (
    <span className={className ? `${className} ${tone}` : tone}>
      {label ? <span className="sr-only">{label}</span> : null}
      {formatRatingChange(change)}
    </span>
  );
}
