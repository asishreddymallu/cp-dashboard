import { RatingChip } from "@/components/ui/rating-chip";
import type { RatingHistory } from "@/lib/analytics/rating-history";
import { formatRatingChange } from "@/lib/rating";
import { RatingHistoryChart } from "./rating-history-chart";

interface RatingHistoryFigureProps {
  history: RatingHistory;
}

/**
 * The rating chart under a one-line summary. Every contest is in a table as
 * well, for screen readers, so no value lives only in the tooltip.
 */
export function RatingHistoryFigure({ history }: RatingHistoryFigureProps) {
  const { current, peak, points } = history;
  const contests = points.length === 1 ? "1 rated contest" : `${points.length} rated contests`;

  return (
    // relative: the screen-reader table below is absolutely placed and as wide as
    // its text, so it must sit inside the card that clips it, not the page.
    <figure className="relative flex flex-col gap-3 px-5 py-4">
      <figcaption className="text-meta text-text-soft">
        <RatingChip rating={current.rating} variant="plain" className="font-mono" /> now,{" "}
        {current.rating === peak.rating ? (
          "the highest yet"
        ) : (
          <>
            peak <RatingChip rating={peak.rating} variant="plain" className="font-mono" />
          </>
        )}
        , {contests}
      </figcaption>
      <RatingHistoryChart history={history} />
      <table className="sr-only">
        <caption>Rating after each rated contest, oldest first</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Contest</th>
            <th scope="col">Rank</th>
            <th scope="col">Rating</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.contestId}>
              <td>{point.day}</td>
              <td>{point.contestName}</td>
              <td>{point.place}</td>
              <td>
                {point.rating} {point.rankTitle}
              </td>
              <td>{formatRatingChange(point.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
