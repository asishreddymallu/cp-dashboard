import { RatingChip } from "@/components/ui/rating-chip";
import type { SolvedByRating } from "@/lib/analytics/solved-by-rating";
import { SolvedByRatingChart } from "./solved-by-rating-chart";
import { UnratedNote } from "./unrated-note";

interface SolvedByRatingFigureProps {
  solved: SolvedByRating;
}

function problems(count: number): string {
  return count === 1 ? "problem" : "problems";
}

/**
 * The histogram under a one-line summary, with a note of the solves it has no
 * rating for, and every rating in a table for screen readers.
 */
export function SolvedByRatingFigure({ solved }: SolvedByRatingFigureProps) {
  const { bars, rated, unrated, most } = solved;

  return (
    // relative: the screen-reader table below is absolutely placed and as wide as
    // its text, so it must sit inside the card that clips it, not the page.
    <figure className="relative flex flex-col gap-3 px-5 py-4">
      <figcaption className="text-meta text-text-soft">
        <span className="font-mono">{rated}</span> rated {problems(rated)} solved
        {most ? (
          <>
            , most at <RatingChip rating={most.rating} variant="plain" className="font-mono" /> (
            <span className="font-mono">{most.solved}</span>)
          </>
        ) : null}
      </figcaption>
      <SolvedByRatingChart bars={bars} />
      {unrated > 0 ? <UnratedNote count={unrated} done="solved" /> : null}
      <table className="sr-only">
        <caption>Problems solved at each rating</caption>
        <thead>
          <tr>
            <th scope="col">Rating</th>
            <th scope="col">Solved</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.rating}>
              <td>{bar.rating}</td>
              <td>{bar.solved}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
