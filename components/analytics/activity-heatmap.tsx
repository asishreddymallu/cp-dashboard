"use client";

import {
  memo,
  useCallback,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  ACTIVITY_WEEKDAYS,
  describeDay,
  findDay,
  monthColumns,
  moveDay,
  type ActivityDay,
  type MonthLabel,
} from "@/lib/analytics/activity";
import { formatDay } from "@/lib/date";
import { HEAT_CLASSES } from "./chart-style";

const DAYS_PER_WEEK = ACTIVITY_WEEKDAYS.length;
/** The weekdays the weeks-across grid names (Mon, Wed, Fri); screen readers get them all. */
const NAMED_WEEKDAYS = new Set([0, 2, 4]);
/**
 * A row's label (a weekday across, a month down) is laid over its cell rather
 * than in it, so its line height can't make that row taller than the squares.
 */
const ROW_LABEL = "relative p-0 text-left text-xs font-normal text-text-muted";
const ROW_LABEL_TEXT = "absolute inset-y-0 left-0 flex items-center leading-none whitespace-nowrap";

/** A day's cell and its square in each layout. */
interface DayLook {
  cell: string;
  square: string;
}
/*
 * The squares are spaced by their cells' own padding, not border-spacing, so
 * every point of the grid belongs to a day: a tap or the pointer between two
 * squares still lands on one. Down, the line under the grid sticks to the
 * bottom of the screen, and a day's scroll margin keeps it clear of that line.
 */
const ACROSS: DayLook = { cell: "p-px", square: "aspect-square w-full" };
const DOWN: DayLook = { cell: "scroll-mb-20 p-[1.5px]", square: "size-3.5" };

interface ActivityHeatmapProps {
  days: ActivityDay[];
  months: MonthLabel[];
  /** The shades' key, beside the line that names a day. */
  legend: ReactNode;
}

/**
 * The year's days as squares shaded by how much was accepted: weeks across
 * on a wide card, weeks down on a narrow one. Both are in the page and the
 * card's width shows one, so nothing shifts as it hydrates. Each grid is one
 * tab stop whose arrow keys move between days. The line under it names the
 * selected day, or the one under the pointer; on a narrow card it sticks to
 * the bottom of the screen, so a day tapped high up the grid is named too.
 */
export function ActivityHeatmap({ days, months, legend }: ActivityHeatmapProps) {
  const lastIndex = days.length - 1;
  // Days are held by date, not index: Next keeps this page alive between visits,
  // and a later read's days start a week on once a new week begins. Choosing
  // today holds no date, so the selection follows today when the date changes.
  const [chosen, setChosen] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const selected = findDay(days, chosen) ?? lastIndex;
  const shownIndex = findDay(days, pointed) ?? selected;
  const shown = days[shownIndex];
  const onSelect = useCallback(
    (index: number) => setChosen(index === lastIndex ? null : (days[index]?.day ?? null)),
    [days, lastIndex],
  );
  const onHover = useCallback(
    (index: number | null) => setPointed(index === null ? null : (days[index]?.day ?? null)),
    [days],
  );
  const first = days[0];
  const label = first ? `Accepted per day since ${formatDay(first.day)}` : "Accepted per day";
  const grid: DayGridProps = { days, months, label, selected, onSelect, onHover };

  return (
    <div className="flex flex-col">
      <WeeksAcross {...grid} />
      <WeeksDown {...grid} />
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-bg py-2 @2xl:static">
        <p className="text-meta text-text-soft">
          {shown ? describeDay(shown, shownIndex === lastIndex) : null}
        </p>
        {legend}
      </div>
    </div>
  );
}

interface DayGridProps {
  days: ActivityDay[];
  months: MonthLabel[];
  /** The grid's name for screen readers: what it counts, and since when. */
  label: string;
  selected: number;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
}

/** The wide layout: a row per weekday, Monday first, and a column per week. */
const WeeksAcross = memo(function WeeksAcross({ days, months, label, selected, onSelect, onHover }: DayGridProps) {
  const lastIndex = days.length - 1;
  const weeks = Math.ceil(days.length / DAYS_PER_WEEK);

  return (
    <table
      role="grid"
      aria-label={label}
      aria-readonly="true"
      className="hidden w-full table-fixed @2xl:table"
      {...dayGridEvents({ vertical: false, lastIndex, onSelect, onHover })}
    >
      <colgroup>
        <col className="w-8" />
      </colgroup>
      <thead>
        <tr>
          <td />
          {monthColumns(months, weeks).map(({ label, span }, column) =>
            label ? (
              <th key={column} colSpan={span} className="pb-1 text-left text-xs font-normal text-text-muted">
                {label}
              </th>
            ) : (
              <td key={column} colSpan={span} />
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {ACTIVITY_WEEKDAYS.map((name, weekday) => (
          <tr key={name}>
            <th scope="row" className={ROW_LABEL}>
              <span className={ROW_LABEL_TEXT}>
                {NAMED_WEEKDAYS.has(weekday) ? name : <span className="sr-only">{name}</span>}
              </span>
            </th>
            {days.map((day, index) =>
              index % DAYS_PER_WEEK === weekday ? (
                <DayCell
                  key={day.day}
                  day={day}
                  index={index}
                  isSelected={index === selected}
                  isToday={index === lastIndex}
                  look={ACROSS}
                />
              ) : null,
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
});

/** The narrow layout: a row per week, oldest first, and a column per weekday. */
const WeeksDown = memo(function WeeksDown({ days, months, label, selected, onSelect, onHover }: DayGridProps) {
  const lastIndex = days.length - 1;
  const monthAt = new Map(months.map(({ week, label: month }) => [week, month]));
  const weekStarts = Array.from({ length: Math.ceil(days.length / DAYS_PER_WEEK) }, (_, week) => week * DAYS_PER_WEEK);

  return (
    <table
      role="grid"
      aria-label={label}
      aria-readonly="true"
      className="self-start @2xl:hidden"
      {...dayGridEvents({ vertical: true, lastIndex, onSelect, onHover })}
    >
      <thead>
        <tr>
          <td className="w-8" />
          {ACTIVITY_WEEKDAYS.map((name) => (
            <th key={name} scope="col" aria-label={name} className="text-xs font-normal text-text-muted">
              {name[0]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weekStarts.map((first, week) => {
          const month = monthAt.get(week);
          return (
            <tr key={first}>
              {month ? (
                <th scope="row" className={ROW_LABEL}>
                  <span className={ROW_LABEL_TEXT}>{month}</span>
                </th>
              ) : (
                <td />
              )}
              {days.slice(first, first + DAYS_PER_WEEK).map((day, offset) => (
                <DayCell
                  key={day.day}
                  day={day}
                  index={first + offset}
                  isSelected={first + offset === selected}
                  isToday={first + offset === lastIndex}
                  look={DOWN}
                />
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
});

interface DayCellProps {
  day: ActivityDay;
  index: number;
  isSelected: boolean;
  isToday: boolean;
  /** The cell's spacing and the square's size: fluid across, fixed down. */
  look: DayLook;
}

function DayCell({ day, index, isSelected, isToday, look }: DayCellProps) {
  const ring = isSelected ? " outline-1 outline-offset-1 outline-text-muted" : "";
  return (
    <td
      role="gridcell"
      data-index={index}
      tabIndex={isSelected ? 0 : -1}
      aria-selected={isSelected}
      aria-label={describeDay(day, isToday)}
      className={look.cell}
    >
      <span className={`block rounded-[2px] ${look.square} ${HEAT_CLASSES[day.level]}${ring}`} />
    </td>
  );
}

interface DayGridEventOptions {
  /** The weeks run down the page, the days of a week across it. */
  vertical: boolean;
  lastIndex: number;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
}

interface DayGridEvents {
  onFocus: (event: FocusEvent<HTMLTableElement>) => void;
  onClick: (event: MouseEvent<HTMLTableElement>) => void;
  onPointerOver: (event: PointerEvent<HTMLTableElement>) => void;
  onPointerLeave: (event: PointerEvent<HTMLTableElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTableElement>) => void;
}

/** The day an event in a grid came from, or null when it came from a label. */
function dayIndex(target: EventTarget): number | null {
  const index = (target as Element).closest?.("[data-index]")?.getAttribute("data-index");
  return index ? Number(index) : null;
}

/**
 * A grid's handlers, on the table rather than on each of its days: focus or
 * a click selects a day, the pointer shows one, and the keys move focus as
 * moveDay says.
 */
export function dayGridEvents({ vertical, lastIndex, onSelect, onHover }: DayGridEventOptions): DayGridEvents {
  return {
    // The day that gets focus is the one to name, even with the pointer resting on another.
    onFocus: ({ target }) => {
      const index = dayIndex(target);
      if (index === null) return;
      onSelect(index);
      onHover(null);
    },
    onClick: ({ target }) => {
      const index = dayIndex(target);
      if (index !== null) onSelect(index);
    },
    onPointerOver: ({ target }) => onHover(dayIndex(target)),
    onPointerLeave: () => onHover(null),
    onKeyDown: (event) => {
      // Alt or Cmd with an arrow goes back or forward: that's the browser's.
      if (event.altKey || event.metaKey) return;
      const from = dayIndex(event.target);
      const to = from === null ? null : moveDay(from, event.key, lastIndex, vertical);
      if (from === null || to === null) return;
      // Even where focus stays put, the arrow keys mustn't scroll the page.
      event.preventDefault();
      if (to === from) return;
      const cell = event.currentTarget.querySelector<HTMLElement>(`[data-index="${to}"]`);
      if (!cell) return;
      // focus() alone leaves a day that's on screen where it is, even under the
      // line stuck to the bottom; "nearest" scrolls by the cell's scroll margin.
      cell.focus({ preventScroll: true });
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  };
}
