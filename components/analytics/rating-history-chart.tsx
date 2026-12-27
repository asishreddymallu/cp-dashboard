"use client";

import { Line, LineChart, ReferenceArea, Tooltip, XAxis, YAxis } from "recharts";
import { RatingChange } from "@/components/ui/rating-change";
import { RatingChip } from "@/components/ui/rating-chip";
import { monthTicks, type RatingHistory, type RatingPoint } from "@/lib/analytics/rating-history";
import { formatMonthYear } from "@/lib/date";
import { usePhoneWidth } from "@/lib/phone-width";
import { rankColor } from "@/lib/rating";
import { AXIS_LINE, AXIS_TICK, CHART_PLACEHOLDER, type TooltipProps } from "./chart-style";
import { TooltipCard } from "./tooltip-card";

/** The most month labels on the time axis. */
const MAX_TIME_TICKS = { phone: 3, wide: 6 } as const;
/** The rank bands are a wash behind the line, never louder than it. */
const BAND_OPACITY = 0.14;
/** A dot per contest, ringed in the page colour so crossings stay legible. */
const DOT = { r: 4, fill: "var(--color-text)", stroke: "var(--color-bg)", strokeWidth: 2 };
const ACTIVE_DOT = { ...DOT, r: 6 };

interface RatingHistoryChartProps {
  history: RatingHistory;
}

/**
 * The rating after each rated contest over the rank colour bands, as on
 * Codeforces' own graph. Recharts draws it in the browser once it knows the
 * width; until then the box holds its height, so nothing moves.
 */
export function RatingHistoryChart({ history }: RatingHistoryChartProps) {
  const phone = usePhoneWidth();
  const [from, to] = history.timeDomain;

  return (
    <div className={`h-52 font-mono sm:h-64 ${CHART_PLACEHOLDER}`}>
      {/* Named with aria-label: a title would become the svg's <title>, which browsers show as a second tooltip. */}
      <LineChart
        responsive
        style={{ width: "100%", height: "100%" }}
        data={history.points}
        margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
        aria-label="Codeforces rating after each rated contest"
        desc="The arrow keys step through the contests."
      >
        {history.areas.map((area) => (
          <ReferenceArea
            key={area.band}
            y1={area.from}
            y2={area.to}
            fill={rankColor(area.band)}
            fillOpacity={BAND_OPACITY}
            stroke="none"
            ifOverflow="hidden"
          />
        ))}
        <XAxis
          dataKey="at"
          type="number"
          domain={history.timeDomain}
          ticks={monthTicks(from, to, phone ? MAX_TIME_TICKS.phone : MAX_TIME_TICKS.wide)}
          tickFormatter={formatMonthYear}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
        />
        <YAxis
          domain={history.domain}
          ticks={history.ticks}
          allowDataOverflow
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={40}
        />
        <Tooltip content={RatingTooltip} cursor={AXIS_LINE} isAnimationActive={false} />
        <Line
          dataKey="rating"
          stroke="var(--color-text)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          dot={DOT}
          activeDot={ACTIVE_DOT}
          isAnimationActive={false}
        />
      </LineChart>
    </div>
  );
}

/** The contest under the pointer or keyboard focus: the values first, then what they belong to. */
export function RatingTooltip({ active, payload }: TooltipProps) {
  const point = active ? (payload?.[0]?.payload as RatingPoint | undefined) : undefined;

  return (
    <TooltipCard>
      {point ? (
        <>
          <p className="font-mono text-sm font-semibold">
            <RatingChip rating={point.rating} variant="plain" /> <RatingChange change={point.change} />
          </p>
          <p className="text-text-soft">{point.rankTitle}</p>
          <p className="mt-1 max-w-64 text-text">{point.contestName}</p>
          <p className="text-text-muted">
            Rank {point.place} · {point.day}
          </p>
        </>
      ) : null}
    </TooltipCard>
  );
}
