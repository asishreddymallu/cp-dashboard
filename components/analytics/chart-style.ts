import type { ActivityLevel } from "@/lib/analytics/activity";

/** Styling the /analytics charts share, in DESIGN.md's tokens. */

/** The heatmap's shade for each activity level: whole class names, so Tailwind finds them. */
export const HEAT_CLASSES: Record<ActivityLevel, string> = {
  0: "bg-heat-0",
  1: "bg-heat-1",
  2: "bg-heat-2",
  3: "bg-heat-3",
  4: "bg-heat-4",
};

/** Axis labels: 12 px muted, in the mono font the chart's box sets. */
export const AXIS_TICK = { fill: "var(--color-text-muted)", fontSize: 12 };

/** An axis line, and the line chart's hover crosshair: a hairline one step off the page. */
export const AXIS_LINE = { stroke: "var(--color-border-strong)" };

/** A tooltip card: surface fill and a hairline border, no shadow. */
export const TOOLTIP_CLASSES =
  "rounded-control border border-border-strong bg-surface px-3 py-2 font-sans text-meta";

/** What Recharts hands a custom tooltip, as far as these charts read it. */
export interface TooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}
