import { WarnIcon } from "@/components/ui/icons";
import { RatingChip } from "@/components/ui/rating-chip";
import {
  formatAvgWrong,
  formatSolveRate,
  toneRange,
  TONES,
  type TagCell,
  type TagGrid,
  type TagRow,
  type Tone,
} from "@/lib/analytics/tag-grid";
import { UnratedNote } from "./unrated-note";

// Whole class names, so Tailwind finds them when it scans the source.
const TONE_CLASSES: Record<Tone, string> = {
  bad: "bg-bad/15",
  warn: "bg-warn/15",
  ok: "bg-ok/15",
};
/** A weak cell's border: drawn inside it, so it takes no room from the grid. */
const WEAK_BORDER = "inset-ring inset-ring-bad-border";

interface TagGridFigureProps {
  grid: TagGrid;
}

/**
 * The tag × rating grid: a summary line, the weakest cells, then a table with
 * a row per tag and a column per problem rating. A card too narrow for the
 * table (it measures itself, not the window) gets a block per tag instead,
 * listing only the ratings that tag was tried at.
 */
export function TagGridFigure({ grid }: TagGridFigureProps) {
  const { columns, rows, weakest, unrated } = grid;

  return (
    <div className="@container flex flex-col gap-4 px-5 py-4">
      <p className="text-meta text-text-soft">
        <span className="font-mono">{rows.length}</span> {rows.length === 1 ? "tag" : "tags"} tried
        <RatingSpan columns={columns} />
      </p>
      {weakest.length > 0 ? <WeakestList cells={weakest} /> : null}
      <Legend />
      <TagTable columns={columns} rows={rows} />
      <TagBlocks rows={rows} />
      {unrated > 0 ? <UnratedNote count={unrated} done="tried" /> : null}
    </div>
  );
}

function Rating({ rating }: { rating: number }) {
  return <RatingChip rating={rating} variant="plain" className="font-mono" />;
}

function RatingSpan({ columns }: { columns: number[] }) {
  const [lowest] = columns;
  const highest = columns.at(-1);
  if (lowest === undefined || highest === undefined) return null;
  if (lowest === highest) {
    return (
      <>
        , at problem rating <Rating rating={lowest} />
      </>
    );
  }
  return (
    <>
      , at problem ratings <Rating rating={lowest} /> to <Rating rating={highest} />
    </>
  );
}

function WeakestList({ cells }: { cells: TagCell[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-text-muted uppercase">
        <WarnIcon className="size-3.5 shrink-0 text-bad" />
        Weakest
      </h3>
      <ol className="flex flex-col gap-1">
        {cells.map((cell) => (
          <li key={`${cell.tag} ${cell.rating}`} className="text-meta text-text-soft">
            <span className="font-semibold text-text">{cell.tag}</span> at <Rating rating={cell.rating} />:{" "}
            <span className="font-mono">{cell.solved}</span> of <span className="font-mono">{cell.attempted}</span>{" "}
            solved (<span className="font-mono">{formatSolveRate(cell.solveRate)}</span>)
            {cell.avgWrong === null ? null : (
              <>
                , <span className="font-mono">{formatAvgWrong(cell.avgWrong)}</span> wrong attempts per solve
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What a cell holds and what its tint means. The tints are for sighted readers: the numbers carry it. */
function Legend() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
      <span>Each cell: solve rate, then wrong attempts per solve.</span>
      {TONES.map((tone) => (
        <span key={tone} aria-hidden="true" className="inline-flex items-center gap-1.5">
          <span className={`size-3 rounded-[2px] ${TONE_CLASSES[tone]}`} />
          {toneRange(tone)}
        </span>
      ))}
    </p>
  );
}

function cellClasses(cell: TagCell, layout: string): string {
  return [layout, TONE_CLASSES[cell.tone], cell.weak ? WEAK_BORDER : null].filter(Boolean).join(" ");
}

/**
 * The header row stays at the top of the screen while a long grid scrolls under
 * it. Its 2 px ring, in the page colour, covers the gaps between the cells, so
 * the rows passing under it don't show through.
 */
const STUCK_HEADER = "sticky top-0 z-10 bg-bg ring-2 ring-bg";

function TagTable({ columns, rows }: { columns: number[]; rows: TagRow[] }) {
  return (
    <table className="hidden w-full border-separate border-spacing-0.5 @3xl:table">
      <caption className="sr-only">Solve rate and wrong attempts per solve, by tag and problem rating</caption>
      <thead>
        <tr>
          <th scope="col" className={`w-40 ${STUCK_HEADER}`}>
            <span className="sr-only">Tag</span>
          </th>
          {columns.map((rating) => (
            <th key={rating} scope="col" className={`pb-1 text-center font-normal ${STUCK_HEADER}`}>
              <RatingChip rating={rating} variant="plain" className="font-mono text-xs" />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.tag}>
            <th scope="row" className="pr-3 text-left font-normal">
              <span className="block font-semibold text-text">{row.tag}</span>
              <span className="block text-xs text-text-muted">
                <span className="font-mono">{row.attempted}</span> tried
              </span>
            </th>
            {row.cells.map((cell, column) =>
              cell ? (
                <td key={cell.rating} className={cellClasses(cell, "rounded-kbd px-1 py-1.5 text-center")}>
                  <CellBody cell={cell} />
                </td>
              ) : (
                <td key={columns[column]} />
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TagBlocks({ rows }: { rows: TagRow[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border-subtle @3xl:hidden">
      {rows.map((row) => (
        <li key={row.tag} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">{row.tag}</span>
            <span className="text-xs text-text-muted">
              <span className="font-mono">{row.attempted}</span> tried
            </span>
          </p>
          <ul
            aria-label={`${row.tag} by problem rating`}
            className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-0.5"
          >
            {row.cells.flatMap((cell) =>
              cell ? (
                <li key={cell.rating} className={cellClasses(cell, "rounded-kbd px-2 py-1.5")}>
                  <RatingChip rating={cell.rating} variant="plain" className="block font-mono text-xs" />
                  <span className="sr-only">: </span>
                  <CellBody cell={cell} />
                </li>
              ) : (
                []
              ),
            )}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** A cell's solve rate over its wrong attempts per solve, worded for screen readers, and the weak mark. */
function CellBody({ cell }: { cell: TagCell }) {
  return (
    <>
      <span className="block font-mono text-sm text-text">
        {formatSolveRate(cell.solveRate)}
        <span className="sr-only"> solved</span>
      </span>
      <span className="block font-mono text-xs text-text-muted">
        {cell.avgWrong === null ? (
          <span aria-hidden="true">–</span>
        ) : (
          <>
            <span className="sr-only">, </span>
            {formatAvgWrong(cell.avgWrong)}
            <span className="sr-only"> wrong attempts per solve</span>
          </>
        )}
      </span>
      {cell.weak ? (
        <span className="mt-0.5 block">
          <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-bad">
            <WarnIcon className="size-3 shrink-0" />
            <span className="sr-only">, </span>
            weak
          </span>
        </span>
      ) : null}
    </>
  );
}
