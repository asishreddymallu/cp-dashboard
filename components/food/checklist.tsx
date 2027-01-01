"use client";

import { useState } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CheckIcon } from "@/components/ui/icons";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import type { MealStatus } from "@/lib/food/model";
import type { MealRow, TargetRow } from "@/lib/food/today";

/*
 * A day's food checklist (docs/FITNESS-FOOD.md): each planned meal Done or
 * Skipped, each target ticked. The state shows at once and is saved behind
 * it; a failed save shows what was saved again, and why. Used on /food and
 * on Today.
 */

export interface FoodCheckActions {
  checkMeal: ChangeAction;
  tickTarget: ChangeAction;
}

const TOGGLE = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border px-3 font-medium whitespace-nowrap";
const TOGGLE_OFF = "border-border-strong text-text hover:bg-surface-hover";
const TOGGLE_DONE = "border-ok-border text-ok";
const TOGGLE_SKIPPED = "border-border-strong bg-surface-active text-text-soft";

/** The day's meals, each with Done and Skipped (press the pressed one again to clear it). */
export function MealList({ day, meals, checkMeal }: { day: string; meals: readonly MealRow[]; checkMeal: ChangeAction }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {meals.map((meal) => (
        // Keyed by its saved state: after a refresh the row starts again from what was saved.
        <MealItem key={`${meal.meal}-${meal.status ?? "none"}`} day={day} meal={meal} checkMeal={checkMeal} />
      ))}
    </ul>
  );
}

function MealItem({ day, meal, checkMeal }: { day: string; meal: MealRow; checkMeal: ChangeAction }) {
  const [status, setStatus] = useState<MealStatus | null>(meal.status);
  const change = useChange();
  // After a refused save, what was saved.
  const shown = change.error !== null ? meal.status : status;
  const press = (pressed: MealStatus) => {
    if (change.pending) return;
    const next = shown === pressed ? null : pressed;
    setStatus(next);
    change.run(checkMeal, { day, meal: meal.meal, status: next });
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium">
          {meal.name}
          {meal.usualTime ? <span className="font-mono text-xs font-normal text-text-muted"> · {meal.usualTime}</span> : null}
        </p>
        <p className={shown === "skipped" ? "text-text-muted" : "text-text-soft"}>{meal.plan ?? "Nothing planned"}</p>
      </div>
      <div role="group" aria-label={meal.name} className="flex gap-2">
        <button
          type="button"
          aria-pressed={shown === "done"}
          aria-disabled={change.pending || undefined}
          onClick={() => press("done")}
          className={`${TOGGLE} ${shown === "done" ? TOGGLE_DONE : TOGGLE_OFF}`}
        >
          {shown === "done" ? <CheckIcon className="shrink-0" /> : null}
          Done
        </button>
        <button
          type="button"
          aria-pressed={shown === "skipped"}
          aria-disabled={change.pending || undefined}
          onClick={() => press("skipped")}
          className={`${TOGGLE} ${shown === "skipped" ? TOGGLE_SKIPPED : TOGGLE_OFF}`}
        >
          {shown === "skipped" ? <span aria-hidden>–</span> : null}
          Skipped
        </button>
      </div>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}

/** Your targets for the day, each a tick. */
export function TargetList({ day, targets, tickTarget }: { day: string; targets: readonly TargetRow[]; tickTarget: ChangeAction }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {targets.map((row) => (
        <TargetItem key={`${row.target.id}-${row.done}`} day={day} row={row} tickTarget={tickTarget} />
      ))}
    </ul>
  );
}

function TargetItem({ day, row, tickTarget }: { day: string; row: TargetRow; tickTarget: ChangeAction }) {
  const [done, setDone] = useState(row.done);
  const change = useChange();
  const shown = change.error !== null ? row.done : done;
  const toggle = () => {
    if (change.pending) return;
    setDone(!shown);
    change.run(tickTarget, { day, targetId: row.target.id, done: !shown });
  };
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-2.5">
      <label className="-mx-1.5 -my-1 flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-control px-1.5 py-1 hover:bg-surface-hover">
        <span className="grid size-9 shrink-0 place-items-center">
          <input type="checkbox" checked={shown} aria-disabled={change.pending || undefined} onChange={toggle} className="size-4 accent-accent" />
        </span>
        <span className={shown ? "text-text-soft" : "font-medium"}>{row.target.label}</span>
        {shown ? <CheckIcon className="shrink-0 text-ok" reveal /> : null}
      </label>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}
