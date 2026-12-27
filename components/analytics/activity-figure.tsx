import { ACTIVITY_LEVELS, levelRange, type Activity } from "@/lib/analytics/activity";
import { formatDay } from "@/lib/date";
import { ActivityHeatmap } from "./activity-heatmap";
import { HEAT_CLASSES } from "./chart-style";

interface ActivityFigureProps {
  activity: Activity;
}

/**
 * The year's heatmap under a one-line summary. The figure is the container
 * whose width picks the heatmap's layout.
 */
export function ActivityFigure({ activity }: ActivityFigureProps) {
  return (
    <figure className="@container flex flex-col gap-3 px-5 py-4">
      <figcaption className="text-meta text-text-soft">
        <Summary activity={activity} />
      </figcaption>
      <ActivityHeatmap days={activity.days} months={activity.months} legend={<Legend />} />
    </figure>
  );
}

/** Since the grid's first day: this week and the 52 before it, which can be a few days over a year. */
function Summary({ activity }: ActivityFigureProps) {
  const { days, total, activeDays, busiest } = activity;
  const first = days[0];
  const since = first ? ` since ${formatDay(first.day)}` : "";
  if (!busiest) return `Nothing accepted${since}`;

  return (
    <>
      <span className="font-mono">{total}</span> accepted on <span className="font-mono">{activeDays}</span>{" "}
      {activeDays === 1 ? "day" : "days"}
      {since}, most on {formatDay(busiest.day)} (<span className="font-mono">{busiest.accepted}</span>)
    </>
  );
}

/** The shades' key. Hidden from screen readers: each day's name already says its count. */
function Legend() {
  return (
    <p aria-hidden="true" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
      {ACTIVITY_LEVELS.map((level) => (
        <span key={level} className="inline-flex items-center gap-1.5">
          <span className={`size-3 rounded-[2px] ${HEAT_CLASSES[level]}`} />
          <span className="font-mono">{levelRange(level)}</span>
        </span>
      ))}
      <span>accepted a day</span>
    </p>
  );
}
