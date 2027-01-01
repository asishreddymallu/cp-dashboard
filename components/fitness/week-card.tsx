"use client";

import { useId, useState, type FormEvent } from "react";
import { Card } from "@/components/ui/card";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, SMALL_BUTTON } from "@/components/ui/controls";
import { CheckIcon } from "@/components/ui/icons";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { ISO_WEEKDAY_NAMES } from "@/lib/date";
import type { SplitDay, Workout } from "@/lib/fitness/model";

interface WeekCardProps {
  days: readonly SplitDay[];
  /** The active workouts, to pick from. */
  workouts: readonly Workout[];
  setSplitDay: ChangeAction;
}

/** The week, Monday to Sunday: each day's workout (or Rest) and the time you usually train, for later reminders. */
export function WeekCard({ days, workouts, setSplitDay }: WeekCardProps) {
  return (
    <Card title="Week" meta="A day with no workout is a rest day">
      <ul className="divide-y divide-border-subtle">
        {ISO_WEEKDAY_NAMES.map((name, index) => {
          const weekday = index + 1;
          const day = days.find((each) => each.weekday === weekday) ?? null;
          return <DayRow key={`${weekday}-${day?.workoutId ?? "rest"}-${day?.usualTime ?? ""}`} weekday={weekday} name={name} day={day} workouts={workouts} setSplitDay={setSplitDay} />;
        })}
      </ul>
    </Card>
  );
}

interface DayRowProps {
  weekday: number;
  name: string;
  day: SplitDay | null;
  workouts: readonly Workout[];
  setSplitDay: ChangeAction;
}

function DayRow({ weekday, name, day, workouts, setSplitDay }: DayRowProps) {
  const [workoutId, setWorkoutId] = useState(day?.workoutId ?? "");
  const [time, setTime] = useState(day?.usualTime ?? "");
  const [saved, setSaved] = useState(false);
  const change = useChange();
  const selectId = useId();
  const timeId = useId();
  const dirty = workoutId !== (day?.workoutId ?? "") || time !== (day?.usualTime ?? "");
  const rest = workoutId === "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return;
    setSaved(false);
    change.run(setSplitDay, { weekday, workoutId: rest ? null : workoutId, usualTime: rest || time === "" ? null : time }, () => setSaved(true));
  };
  return (
    <li className="px-5 py-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor={selectId} className="w-24 font-medium">
          {name}
        </label>
        <span className="w-40">
          <select
            id={selectId}
            value={workoutId}
            onChange={(event) => {
              setWorkoutId(event.target.value);
              setSaved(false);
            }}
            className={CONTROL}
          >
            <option value="">Rest</option>
            {workouts.map((workout) => (
              <option key={workout.id} value={workout.id}>
                {workout.name}
              </option>
            ))}
          </select>
        </span>
        <span className="flex items-center gap-2">
          <label htmlFor={timeId} className="text-text-soft">
            Usually at
          </label>
          <span className="w-32">
            <input
              id={timeId}
              type="time"
              value={time}
              disabled={rest}
              onChange={(event) => {
                setTime(event.target.value);
                setSaved(false);
              }}
              className={`${CONTROL} font-mono disabled:opacity-50`}
            />
          </span>
        </span>
        {dirty ? (
          <button type="submit" aria-disabled={change.pending || undefined} aria-label={`Save ${name}`} className={SMALL_BUTTON}>
            Save
          </button>
        ) : saved ? (
          <span aria-live="polite" className="flex items-center gap-1.5 text-xs text-text-soft">
            <CheckIcon className="text-ok" reveal />
            Saved
          </span>
        ) : null}
        <ChangeError error={change.error} className="basis-full" />
      </form>
    </li>
  );
}
