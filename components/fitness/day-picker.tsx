import Link from "next/link";
import { formatShortDay, shiftDay } from "@/lib/date";
import { logWindow } from "@/lib/fitness/today";

/** "Today", "Yesterday", then "Wed 30 Dec". */
export function dayName(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === shiftDay(today, -1)) return "Yesterday";
  return formatShortDay(day);
}

/**
 * The 7 days a workout can be logged for, as links (?day=, none for today):
 * pick a past day to fill in a workout you forgot. They wrap on a phone.
 */
export function DayPicker({ today, chosen }: { today: string; chosen: string }) {
  return (
    <nav aria-label="Day to log" className="flex flex-wrap gap-2">
      {logWindow(today).map((day) => {
        const current = day === chosen;
        return (
          <Link
            key={day}
            href={day === today ? "/fitness" : `/fitness?day=${day}`}
            aria-current={current ? "date" : undefined}
            className={`inline-flex h-9 items-center rounded-control border px-3 font-medium whitespace-nowrap ${
              current ? "border-accent-border bg-accent-bg text-text" : "border-border-strong text-text-muted hover:bg-surface-hover hover:text-text"
            }`}
          >
            {dayName(day, today)}
          </Link>
        );
      })}
    </nav>
  );
}
