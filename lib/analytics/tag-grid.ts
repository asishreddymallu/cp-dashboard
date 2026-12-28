/**
 * The tag × rating grid on /analytics: a row per tag, a column per 100-point
 * problem rating. cp_tag_rating_stats counts the problems; the rates are
 * worked out here.
 */

export interface TagRatingRow {
  tag: string;
  /** The band's lowest problem rating: a multiple of 100. */
  rating: number;
  attempted: number;
  solved: number;
  /** Wrong attempts before Accepted, over the solved problems. */
  wrong_before_solve: number;
}

/** DESIGN.md's tag-bar colours: bad under 40% solved, warn from 40% to 60%, ok above. */
export type Tone = "bad" | "warn" | "ok";

/** The tones from the lowest solve rates to the highest, for the legend. */
export const TONES: readonly Tone[] = ["bad", "warn", "ok"];

export interface TagCell {
  tag: string;
  rating: number;
  attempted: number;
  solved: number;
  /** solved / attempted, from 0 to 1. */
  solveRate: number;
  /** Wrong attempts per solved problem; null when nothing there is solved. */
  avgWrong: number | null;
  tone: Tone;
  /** One of the weakest cells, listed above the grid. */
  weak: boolean;
}

export interface TagRow {
  tag: string;
  /** Problems with this tag attempted, across every band. */
  attempted: number;
  /** One per column: null where nothing at that rating was attempted. */
  cells: (TagCell | null)[];
}

export interface TagGrid {
  /** Problem ratings, every 100 from the lowest attempted to the highest. */
  columns: number[];
  /** The most attempted tag first. */
  rows: TagRow[];
  /** The weakest cells, weakest first. */
  weakest: TagCell[];
  /** Attempted problems without a Codeforces rating, which the grid leaves out. */
  unrated: number;
  /** Attempted rated problems with no topic tag (none, or only *special): no row holds them. */
  untagged: number;
}

/** A cell needs this many attempted problems before it can count as weak. */
export const WEAK_MIN_ATTEMPTED = 3;
/** How many weak cells the grid names. */
export const WEAKEST_COUNT = 5;

const RATING_STEP = 100;
/** The tones' bounds, in the whole percentages the cells show. */
const BAD_BELOW_PERCENT = 40;
const WARN_UP_TO_PERCENT = 60;

/**
 * A solve rate as the whole percentage a cell shows. Only none solved is 0
 * and only all solved is 100: a rate between them stays between them.
 */
export function solvePercent(solveRate: number): number {
  const percent = Math.round(solveRate * 100);
  if (solveRate > 0 && percent === 0) return 1;
  if (solveRate < 1 && percent === 100) return 99;
  return percent;
}

/** The tint for a solve rate, judged on the percentage shown, so the two always agree. */
export function toneFor(solveRate: number): Tone {
  const percent = solvePercent(solveRate);
  if (percent < BAD_BELOW_PERCENT) return "bad";
  if (percent <= WARN_UP_TO_PERCENT) return "warn";
  return "ok";
}

/** The solve rates a tone stands for: "under 40%", "40–60%" or "over 60%". */
export function toneRange(tone: Tone): string {
  if (tone === "bad") return `under ${BAD_BELOW_PERCENT}%`;
  if (tone === "warn") return `${BAD_BELOW_PERCENT}–${WARN_UP_TO_PERCENT}%`;
  return `over ${WARN_UP_TO_PERCENT}%`;
}

/** A solve rate as a cell shows it, such as "67%". */
export function formatSolveRate(solveRate: number): string {
  return `${solvePercent(solveRate)}%`;
}

/** Wrong attempts per solve to one decimal place, such as "1.5". */
export function formatAvgWrong(avgWrong: number): string {
  return avgWrong.toFixed(1);
}

/** `leftOut` counts the attempted problems the stats rows don't hold. */
export function buildTagGrid(
  rows: readonly TagRatingRow[],
  leftOut: Pick<TagGrid, "unrated" | "untagged">,
): TagGrid {
  const { unrated, untagged } = leftOut;
  if (rows.length === 0) return { columns: [], rows: [], weakest: [], unrated, untagged };

  const scored = rows.map(toCell);
  const weak = new Set([...scored.filter(canBeWeak)].sort(byWeakness).slice(0, WEAKEST_COUNT));
  const cells = scored.map((cell) => (weak.has(cell) ? { ...cell, weak: true } : cell));

  const ratings = cells.map(({ rating }) => rating);
  const lowest = Math.min(...ratings);
  const columns = Array.from(
    { length: (Math.max(...ratings) - lowest) / RATING_STEP + 1 },
    (_, index) => lowest + index * RATING_STEP,
  );

  const tags = [...new Set(cells.map(({ tag }) => tag))];
  const tagRows = tags.map((tag): TagRow => {
    const own = cells.filter((cell) => cell.tag === tag);
    return {
      tag,
      attempted: own.reduce((sum, cell) => sum + cell.attempted, 0),
      cells: columns.map((rating) => own.find((cell) => cell.rating === rating) ?? null),
    };
  });

  return {
    columns,
    rows: tagRows.sort((a, b) => b.attempted - a.attempted || compareText(a.tag, b.tag)),
    weakest: cells.filter((cell) => cell.weak).sort(byWeakness),
    unrated,
    untagged,
  };
}

function toCell(row: TagRatingRow): TagCell {
  const solveRate = row.attempted === 0 ? 0 : row.solved / row.attempted;
  return {
    tag: row.tag,
    rating: row.rating,
    attempted: row.attempted,
    solved: row.solved,
    solveRate,
    avgWrong: row.solved === 0 ? null : row.wrong_before_solve / row.solved,
    tone: toneFor(solveRate),
    weak: false,
  };
}

/**
 * Enough attempts to judge, and 60% or fewer solved as the cell shows it: a
 * cell tinted ok is never called weak, however few others qualify.
 */
function canBeWeak(cell: TagCell): boolean {
  return cell.attempted >= WEAK_MIN_ATTEMPTED && cell.tone !== "ok";
}

/**
 * Weakest first: the lowest solve rate, then the most wrong attempts per
 * solve (none solved counts as the most), then the most attempts, then by
 * tag and rating so the order never depends on the input's.
 */
function byWeakness(a: TagCell, b: TagCell): number {
  return (
    a.solveRate - b.solveRate ||
    compareDescending(a.avgWrong ?? Number.POSITIVE_INFINITY, b.avgWrong ?? Number.POSITIVE_INFINITY) ||
    b.attempted - a.attempted ||
    compareText(a.tag, b.tag) ||
    a.rating - b.rating
  );
}

function compareDescending(a: number, b: number): number {
  if (a === b) return 0;
  return a > b ? -1 : 1;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
