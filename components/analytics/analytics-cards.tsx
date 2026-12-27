import type { ReactNode } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { Activity } from "@/lib/analytics/activity";
import type { AnalyticsLoad } from "@/lib/analytics/load";
import type { RatingHistory } from "@/lib/analytics/rating-history";
import type { SolvedByRating } from "@/lib/analytics/solved-by-rating";
import type { TagGrid } from "@/lib/analytics/tag-grid";
import { ActivityFigure } from "./activity-figure";
import { RatingHistoryFigure } from "./rating-history-figure";
import { SolvedByRatingFigure } from "./solved-by-rating-figure";
import { TagGridFigure } from "./tag-grid-figure";
import { LeftOutNote } from "./left-out-note";

/*
 * What each /analytics card shows once its read is done: the figure, a line
 * saying there's nothing yet, or what went wrong. Each body settles in where
 * its skeleton was; the skeletons hold the figures' own heights meanwhile.
 */

/** How far apart the cards settle in, top to bottom. */
const SETTLE_STEP_MS = 30;

interface BodyProps<T> {
  load: AnalyticsLoad<T>;
  /** The card's place on the page, from 0: each settles in a step after the one above. */
  order?: number;
}

export function RatingHistoryBody({ load, order }: BodyProps<RatingHistory | null>) {
  let content: ReactNode;
  if (!load.ok) content = <LoadError message={load.error} />;
  else if (!load.data) content = <EmptyNote>No rated contests yet.</EmptyNote>;
  else content = <RatingHistoryFigure history={load.data} />;
  return <Settle order={order}>{content}</Settle>;
}

export function TagGridBody({ load, order }: BodyProps<TagGrid>) {
  let content: ReactNode;
  if (!load.ok) content = <LoadError message={load.error} />;
  else if (load.data.rows.length === 0) {
    const { unrated, untagged } = load.data;
    // Rated problems with no topic tag were tried, so don't say none were.
    content = (
      <EmptyNote note={<LeftOutNote done="tried" unrated={unrated} untagged={untagged} />}>
        {untagged > 0 ? "No rated problems with a topic tag tried yet." : "No rated problems tried yet."}
      </EmptyNote>
    );
  } else content = <TagGridFigure grid={load.data} />;
  return <Settle order={order}>{content}</Settle>;
}

export function SolvedByRatingBody({ load, order }: BodyProps<SolvedByRating>) {
  let content: ReactNode;
  if (!load.ok) content = <LoadError message={load.error} />;
  else if (load.data.rated === 0) {
    const { unrated } = load.data;
    content = (
      <EmptyNote note={<LeftOutNote done="solved" unrated={unrated} />}>
        No rated problems solved yet.
      </EmptyNote>
    );
  } else content = <SolvedByRatingFigure solved={load.data} />;
  return <Settle order={order}>{content}</Settle>;
}

/** The heatmap is drawn even before the first Accepted: an empty year says as much. */
export function ActivityBody({ load, order }: BodyProps<Activity>) {
  return (
    <Settle order={order}>
      {load.ok ? <ActivityFigure activity={load.data} /> : <LoadError message={load.error} />}
    </Settle>
  );
}

/** Settles in from 97% and transparent, unless the user asks for less motion. */
function Settle({ order = 0, children }: { order?: number; children: ReactNode }) {
  return (
    <div
      className="motion-safe:animate-chip-in"
      style={order > 0 ? { animationDelay: `${order * SETTLE_STEP_MS}ms` } : undefined}
    >
      {children}
    </div>
  );
}

/** A failed read: the reason in words beside a cross, never colour alone. */
function LoadError({ message }: { message: string }) {
  return (
    <p className="flex gap-2 px-5 py-4 text-meta text-bad">
      <CrossIcon className="mt-0.5 shrink-0" />
      <span className="text-pretty">{message}</span>
    </p>
  );
}

function EmptyNote({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-5 py-4">
      <p className="text-text-soft">{children}</p>
      {note}
    </div>
  );
}

/** A line of text's place: a 14 px bar in a 20 px line. */
function TextBar({ width }: { width: string }) {
  return (
    <div className="flex h-5 items-center">
      <span className={`h-3.5 max-w-full rounded-kbd bg-surface-active motion-safe:animate-pulse ${width}`} />
    </div>
  );
}

const BLOCK = "rounded-control bg-surface-active motion-safe:animate-pulse";

/** The caption, then the chart's box at its own height (RatingHistoryChart's). */
export function RatingHistorySkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 px-5 py-4">
      <TextBar width="w-64" />
      <span className={`h-52 sm:h-64 ${BLOCK}`} />
    </div>
  );
}

/** The summary, the legend and a few rows: the grid's height depends on how many tags there are. */
export function TagGridSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4 px-5 py-4">
      <TextBar width="w-64" />
      <TextBar width="w-96" />
      <div className="flex flex-col gap-0.5">
        {Array.from({ length: 6 }, (_, row) => (
          <span key={row} className="h-11 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
        ))}
      </div>
    </div>
  );
}

/** The caption, then the chart's box at its own height (SolvedByRatingChart's). */
export function SolvedByRatingSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 px-5 py-4">
      <TextBar width="w-64" />
      <span className={`h-48 sm:h-56 ${BLOCK}`} />
    </div>
  );
}

/**
 * The caption, the heatmap's box and the line under it. Like the heatmap, it
 * measures the card: weeks across fill its width at the grid's proportions,
 * weeks down make a narrow, tall strip.
 */
export function ActivitySkeleton() {
  return (
    <div aria-hidden="true" className="@container flex flex-col gap-3 px-5 py-4">
      <TextBar width="w-80" />
      <span className={`hidden aspect-[53/8] w-full @2xl:block ${BLOCK}`} />
      <span className={`h-232 w-40 @2xl:hidden ${BLOCK}`} />
      <div className="flex h-9 items-center">
        <span className="h-3.5 w-56 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
