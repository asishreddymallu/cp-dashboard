"use client";

import { Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_LINE, AXIS_TICK, CHART_PLACEHOLDER, type TooltipProps } from "@/components/analytics/chart-style";
import { TooltipCard } from "@/components/analytics/tooltip-card";
import { formatShortDay } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import type { ValuePoint } from "@/lib/money/invest/views";
import { usePhoneWidth } from "@/lib/phone-width";

/*
 * The value over time (Money, round 2): what the holdings were worth at
 * each trading day's close as a 2 px line in `text`, and what they cost as a
 * dashed step in `text-muted`, both in rupees on one scale. The words under
 * the chart name the two lines.
 */

const MARGIN = { top: 8, right: 12, bottom: 0, left: 0 };
const LAKH = 100_000;

/** "₹1.2L", "₹45K", "₹900": short enough for the axis. */
function axisRupees(rupees: number): string {
  if (rupees >= LAKH) return `₹${(rupees / LAKH).toFixed(1).replace(/\.0$/, "")}L`;
  if (rupees >= 1000) return `₹${Math.round(rupees / 1000)}K`;
  return `₹${Math.round(rupees)}`;
}

export function ValueChart({ points }: { points: readonly ValuePoint[] }) {
  const phone = usePhoneWidth();
  const data = points.map((point) => ({ ...point, label: formatShortDay(point.day), value: point.valuePaise / 100, invested: point.investedPaise / 100 }));
  return (
    <figure className="flex flex-col gap-2 px-5 py-4">
      <div className={`h-56 font-mono ${CHART_PLACEHOLDER}`}>
        <LineChart responsive style={{ width: "100%", height: "100%" }} data={data} margin={MARGIN} aria-label="Value of your holdings at each day's close, and what they cost">
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} interval="preserveStartEnd" minTickGap={phone ? 24 : 40} />
          <YAxis domain={["auto", "auto"]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={axisRupees} />
          <Tooltip content={ValueTooltip} cursor={AXIS_LINE} isAnimationActive={false} />
          <Line type="stepAfter" dataKey="invested" stroke="var(--color-text-muted)" strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={false} isAnimationActive={false} />
          <Line dataKey="value" stroke="var(--color-text)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" dot={data.length <= 1 ? { r: 4, fill: "var(--color-text)" } : false} isAnimationActive={false} />
        </LineChart>
      </div>
      <figcaption className="text-xs text-text-muted">Solid: value at each day&rsquo;s close, today&rsquo;s at the latest prices. Dashed: what the shares held cost.</figcaption>
    </figure>
  );
}

type Shown = ValuePoint & { label: string };

/** The day under the pointer: its value, what it cost, and the difference. */
export function ValueTooltip({ active, payload }: TooltipProps) {
  const point = active ? (payload?.[0]?.payload as Shown | undefined) : undefined;
  return (
    <TooltipCard>
      {point ? (
        <>
          <p className="font-mono text-sm font-semibold">{formatRupees(point.valuePaise)}</p>
          <p className="text-text-soft">Cost {formatRupees(point.investedPaise)}</p>
          <p className="text-text-muted">{point.label}</p>
        </>
      ) : null}
    </TooltipCard>
  );
}
