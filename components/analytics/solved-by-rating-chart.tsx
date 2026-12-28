"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from "recharts";
import { RatingChip } from "@/components/ui/rating-chip";
import { barLabels, type SolvedBar } from "@/lib/analytics/solved-by-rating";
import { usePhoneWidth } from "@/lib/phone-width";
import { rankColor } from "@/lib/rating";
import { AXIS_LINE, AXIS_TICK, CHART_PLACEHOLDER, type TooltipProps } from "./chart-style";
import { TooltipCard } from "./tooltip-card";

/** The most rating labels on the x axis. */
const MAX_LABELS = { phone: 5, wide: 12 } as const;
/** Thin bars: at most 24 px wide, 2 px apart, rounded only at the top. */
const MAX_BAR_WIDTH = 24;
const HALF_BAR_GAP = 1;
const BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];
/** The least height of a bar with any solves: a few at a high rating still show beside hundreds. */
const MIN_BAR_HEIGHT = 3;
/** The band behind the hovered bar: a fill only, without Recharts' default grey outline. */
const HOVER_CURSOR = { fill: "var(--color-surface-hover)", stroke: "none" };

interface SolvedByRatingChartProps {
  bars: SolvedBar[];
}

/**
 * Problems solved at each rating, every bar in its rank's colour. Recharts
 * draws it in the browser once it knows the width; until then the box holds
 * its height, so nothing moves.
 */
export function SolvedByRatingChart({ bars }: SolvedByRatingChartProps) {
  const phone = usePhoneWidth();

  return (
    <div className={`h-48 font-mono sm:h-56 ${CHART_PLACEHOLDER}`}>
      {/* Named with aria-label: a title would become the svg's <title>, which browsers show as a second tooltip. */}
      <BarChart
        responsive
        style={{ width: "100%", height: "100%" }}
        data={bars}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barCategoryGap={HALF_BAR_GAP}
        aria-label="Problems solved at each rating"
        desc="The arrow keys step through the ratings."
      >
        <CartesianGrid vertical={false} stroke="var(--color-border-subtle)" />
        <XAxis
          dataKey="rating"
          ticks={barLabels(bars, phone ? MAX_LABELS.phone : MAX_LABELS.wide)}
          interval={0}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
        />
        <YAxis allowDecimals={false} tick={AXIS_TICK} tickLine={false} axisLine={false} width={32} />
        <Tooltip content={SolvedTooltip} cursor={HOVER_CURSOR} isAnimationActive={false} />
        <Bar
          dataKey="solved"
          shape={BandBar}
          maxBarSize={MAX_BAR_WIDTH}
          minPointSize={barMinHeight}
          isAnimationActive={false}
        />
      </BarChart>
    </div>
  );
}

/** A bar's least height in px: enough to see one solve, and none for a rating with no solves. */
export function barMinHeight(solved: number | null | undefined): number {
  return solved != null && solved > 0 ? MIN_BAR_HEIGHT : 0;
}

function BandBar(props: BarShapeProps) {
  const { band } = props.payload as SolvedBar;
  return <Rectangle {...props} fill={rankColor(band)} radius={BAR_RADIUS} />;
}

/** The bar under the pointer or keyboard focus: the count first, then its rating. */
export function SolvedTooltip({ active, payload }: TooltipProps) {
  const bar = active ? (payload?.[0]?.payload as SolvedBar | undefined) : undefined;

  return (
    <TooltipCard>
      {bar ? (
        <>
          <p className="font-mono text-sm font-semibold text-text">{bar.solved} solved</p>
          <p className="text-text-soft">
            <RatingChip rating={bar.rating} variant="plain" className="font-mono" /> · {bar.rankTitle}
          </p>
        </>
      ) : null}
    </TooltipCard>
  );
}
