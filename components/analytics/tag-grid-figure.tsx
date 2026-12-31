import Link from "next/link";
import type { ReactNode } from "react";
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
import { practiceHref } from "@/lib/problems/filters";
import { LeftOutNote } from "./left-out-note";

// Whole class names, so Tailwind finds them when it scans the source.
const TONE_CLASSES: Record<Tone, string> = {
  bad: "bg-bad/15",
  warn: "bg-warn/15",
  ok: "bg-ok/15",
};
/** A weak cell's border: drawn inside it, so it takes no room from the grid. */
const WEAK_BORDER = "inset-ring inset-ring-bad-border";

/*
 * The narrowest the table gets: the tag column wraps its names, and each
 * rating column holds "100%" in the cells' code font, plus the spacing. A
 * column with a weak cell is wider for the mark. Measured in the browser,
 * then rounded up.
 */
const TAG_COLUMN_PX = 120;
const RATING_COLUMN_PX = 44;
const WEAK_COLUMN_EXTRA_PX = 11;

/** The card widths the table can take over from the blocks at, narrowest first (Tailwind's @3xl to @6xl). */
const TABLE_FROM = [
  { width: 768, table: "@3xl:table", blocks: "@3xl:hidden" },
  { width: 896, table: "@4xl:table", blocks: "@4xl:hidden" },
  { width: 1024, table: "@5xl:table", blocks: "@5xl:hidden" },
  { width: 1152, table: "@6xl:table", blocks: "@6xl:hidden" },
] as const;

type TableBreakpoint = (typeof TABLE_FROM)[number];

/**
 * The narrowest card width that fits the whole table, so no rating column is
 * ever cut off; null when no card is that wide, and the blocks always show.
 */
export function tableBreakpoint(columns: number, weakColumns: number): TableBreakpoint | null {
  const needed = TAG_COLUMN_PX + columns * RATING_COLUMN_PX + weakColumns * WEAK_COLUMN_EXTRA_PX;
  return TABLE_FROM.find(({ width }) => width >= needed) ?? null;
}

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
  const { columns, rows, weakest, unrated, untagged } = grid;
  const breakpoint = tableBreakpoint(columns.length, new Set(weakest.map(({ rating }) => rating)).size);

  return (
    <div className="@container flex flex-col gap-4 px-5 py-4">
      <p className="text-meta text-text-soft">
        <span className="font-mono">{rows.length}</span> {rows.length === 1 ? "tag" : "tags"} tried
        <RatingSpan columns={columns} />
      </p>
      {weakest.length > 0 ? <WeakestList cells={weakest} /> : null}
      <Legend />
      {breakpoint ? <TagTable columns={columns} rows={rows} from={breakpoint.table} /> : null}
      <TagBlocks rows={rows} hiddenFrom={breakpoint?.blocks} />
      <LeftOutNote done="tried" unrated={unrated} untagged={untagged} />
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

/** A link to the problem browser on one tag and one rating: unsolved, most solved first. */
function PracticeLink({ tag, rating, children, className }: { tag: string; rating: number; children: ReactNode; className?: string }) {
  return (
    <Link href={practiceHref(tag, rating)} className={className}>
      {children}
    </Link>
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
            )}{" "}
            <PracticeLink tag={cell.tag} rating={cell.rating} className="font-medium text-text underline underline-offset-2">
              Practise<span className="sr-only"> {cell.tag} at {cell.rating}</span>
            </PracticeLink>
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

interface TagTableProps {
  columns: number[];
  rows: TagRow[];
  /** The container-query class that shows the table. */
  from: TableBreakpoint["table"];
}

/**
 * The spacing also sits outside the outer cells, so the table reaches 2 px past
 * each side: its first column then starts on the same edge as the text above.
 */
function TagTable({ columns, rows, from }: TagTableProps) {
  return (
    <table className={`hidden -mx-0.5 w-[calc(100%+4px)] border-separate border-spacing-0.5 ${from}`}>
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

interface TagBlocksProps {
  rows: TagRow[];
  /** The container-query class that hides the blocks once the table shows; none keeps them. */
  hiddenFrom?: TableBreakpoint["blocks"];
}

function TagBlocks({ rows, hiddenFrom }: TagBlocksProps) {
  return (
    <ul className={["flex flex-col divide-y divide-border-subtle", hiddenFrom].filter(Boolean).join(" ")}>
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

/**
 * A cell's solve rate over its wrong attempts per solve, worded for screen
 * readers, and the weak mark. The whole cell is a link to the problem browser
 * on that tag and rating, and says so first for a screen reader.
 */
function CellBody({ cell }: { cell: TagCell }) {
  return (
    <PracticeLink tag={cell.tag} rating={cell.rating} className="block rounded-kbd hover:underline">
      <span className="sr-only">
        Practise {cell.tag} at {cell.rating}:{" "}
      </span>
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
    </PracticeLink>
  );
}
