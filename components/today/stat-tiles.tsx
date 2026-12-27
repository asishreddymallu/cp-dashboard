import { RatingChip } from "@/components/ui/rating-chip";
import { StatTile } from "@/components/ui/stat-tile";
import { formatRatingChange } from "@/lib/rating";
import type { TodayStats } from "@/lib/today/load";
import { formatStreak } from "@/lib/today/stats";

const LABELS = {
  rating: "Codeforces rating",
  streak: "Streak",
  solved: "Solved this week",
} as const;

/** A figure that hasn't synced yet, or couldn't be read. */
const NOT_YET = "—";

const CHANGE_CLASSES = {
  up: "text-meta text-ok",
  down: "text-meta text-bad",
  none: "text-meta text-text-muted",
} as const;

interface TodayStatTilesProps {
  /** Null when the stats couldn't be read: every tile shows a dash. */
  stats: TodayStats | null;
}

/** The Today header's three figures: rating, streak and problems solved this week. */
export function TodayStatTiles({ stats }: TodayStatTilesProps) {
  const submissions = stats?.synced.submissions ? stats : null;

  return (
    <>
      <StatTile label={LABELS.rating} value={<RatingFigure stats={stats} />} />
      <StatTile label={LABELS.streak} value={submissions ? formatStreak(submissions.streakDays) : NOT_YET} />
      <StatTile label={LABELS.solved} value={submissions ? submissions.solvedThisWeek : NOT_YET} />
    </>
  );
}

function RatingFigure({ stats }: TodayStatTilesProps) {
  if (!stats?.synced.rating) return NOT_YET;
  if (!stats.rating) return <span className="text-text-muted">Unrated</span>;

  const { value, change } = stats.rating;
  const tone = change > 0 ? "up" : change < 0 ? "down" : "none";
  return (
    <>
      <RatingChip rating={value} variant="plain" />{" "}
      <span className={CHANGE_CLASSES[tone]}>
        <span className="sr-only">, last contest </span>
        {formatRatingChange(change)}
      </span>
    </>
  );
}

/** The tiles' places, held while the figures stream in, so nothing shifts. */
export function TodayStatTilesSkeleton() {
  return (
    <>
      {Object.values(LABELS).map((label) => (
        <StatTile
          key={label}
          label={label}
          value={
            <span
              aria-hidden
              className="my-1 block h-5 w-16 rounded-kbd bg-surface-active motion-safe:animate-pulse"
            />
          }
        />
      ))}
    </>
  );
}
