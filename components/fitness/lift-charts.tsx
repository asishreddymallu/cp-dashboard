"use client";

import { Bar, BarChart, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_LINE, AXIS_TICK, CHART_PLACEHOLDER, type TooltipProps } from "@/components/analytics/chart-style";
import { TooltipCard } from "@/components/analytics/tooltip-card";
import { formatShortDay } from "@/lib/date";
import { formatE1rm, formatSet, formatThousands } from "@/lib/fitness/format";
import type { LiftPoint } from "@/lib/fitness/progress";
import { usePhoneWidth } from "@/lib/phone-width";

/*
 * A lift's progress as two small charts, one measure each (never two scales
 * on one chart): the best estimated 1RM per session as a line, and the
 * volume per session as bars. One series each, so no legend; the sessions
 * list under them is the table view.
 */

/** A dot per session, ringed in the page colour, 8 px across (marks: at least 8). */
const DOT = { r: 4, fill: "var(--color-text)", stroke: "var(--color-bg)", strokeWidth: 2 };
const ACTIVE_DOT = { ...DOT, r: 6 };
const BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];
const MAX_BAR_WIDTH = 24;
const MARGIN = { top: 8, right: 12, bottom: 0, left: 0 };

interface LiftChartsProps {
  name: string;
  points: readonly LiftPoint[];
}

export function LiftCharts({ name, points }: LiftChartsProps) {
  const phone = usePhoneWidth();
  const data = points.map((point) => ({ ...point, label: formatShortDay(point.day) }));
  const estimated = data.some((point) => point.bestE1rm !== null);
  const weighted = data.some((point) => point.volumeKg > 0);
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={AXIS_TICK}
      tickLine={false}
      axisLine={AXIS_LINE}
      interval="preserveStartEnd"
      minTickGap={phone ? 24 : 40}
    />
  );

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <figure className="flex flex-col gap-2">
        <figcaption className="text-xs font-semibold tracking-[0.06em] text-text-muted uppercase">Estimated 1RM, kg</figcaption>
        {estimated ? (
          <div className={`h-44 font-mono ${CHART_PLACEHOLDER}`}>
            <LineChart responsive style={{ width: "100%", height: "100%" }} data={data} margin={MARGIN} aria-label={`${name}: best estimated 1RM per session`}>
              {xAxis}
              <YAxis domain={["auto", "auto"]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} />
              <Tooltip content={EstimateTooltip} cursor={AXIS_LINE} isAnimationActive={false} />
              <Line
                dataKey="bestE1rm"
                stroke="var(--color-text)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                dot={DOT}
                activeDot={ACTIVE_DOT}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </div>
        ) : (
          <p className="text-text-muted">No estimate: it needs a weight and 1 to 12 reps.</p>
        )}
      </figure>
      <figure className="flex flex-col gap-2">
        <figcaption className="text-xs font-semibold tracking-[0.06em] text-text-muted uppercase">Volume per session, kg</figcaption>
        {weighted ? (
          <div className={`h-44 font-mono ${CHART_PLACEHOLDER}`}>
            <BarChart responsive style={{ width: "100%", height: "100%" }} data={data} margin={MARGIN} barCategoryGap={2} aria-label={`${name}: volume per session`}>
              {xAxis}
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={(value: number) => formatThousands(value)} />
              <Tooltip content={VolumeTooltip} cursor={{ fill: "var(--color-surface-hover)" }} isAnimationActive={false} />
              <Bar dataKey="volumeKg" fill="var(--color-text-soft)" radius={BAR_RADIUS} maxBarSize={MAX_BAR_WIDTH} isAnimationActive={false} />
            </BarChart>
          </div>
        ) : (
          <p className="text-text-muted">No volume: every set was bodyweight.</p>
        )}
      </figure>
    </div>
  );
}

type Shown = LiftPoint & { label: string };

const pointOf = ({ active, payload }: TooltipProps) => (active ? (payload?.[0]?.payload as Shown | undefined) : undefined);

/** The session under the pointer: its estimate, then the set it came from. */
export function EstimateTooltip(props: TooltipProps) {
  const point = pointOf(props);
  return (
    <TooltipCard>
      {point ? (
        <>
          <p className="font-mono text-sm font-semibold">{point.bestE1rm === null ? "No estimate" : `${formatE1rm(point.bestE1rm)} kg`}</p>
          <p className="text-text-soft">Top set {formatSet(point.topSet)}</p>
          <p className="text-text-muted">{point.label}</p>
        </>
      ) : null}
    </TooltipCard>
  );
}

/** The session under the pointer: its volume, sets and reps. */
export function VolumeTooltip(props: TooltipProps) {
  const point = pointOf(props);
  return (
    <TooltipCard>
      {point ? (
        <>
          <p className="font-mono text-sm font-semibold">{formatThousands(point.volumeKg)} kg</p>
          <p className="text-text-soft">
            {point.sets} {point.sets === 1 ? "set" : "sets"}, {point.reps} reps
          </p>
          <p className="text-text-muted">{point.label}</p>
        </>
      ) : null}
    </TooltipCard>
  );
}
