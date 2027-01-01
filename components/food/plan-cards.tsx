"use client";

import { useId, useState, type FormEvent } from "react";
import { Card } from "@/components/ui/card";
import { ChangeError } from "@/components/ui/change-error";
import { ConfirmDelete } from "@/components/ui/confirm-delete";
import { CONTROL, FIELD_LABEL, SECONDARY_BUTTON, SMALL_BUTTON } from "@/components/ui/controls";
import { CheckIcon } from "@/components/ui/icons";
import { NameForm } from "@/components/ui/name-form";
import { RestoreRow } from "@/components/ui/restore-row";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { ISO_WEEKDAY_NAMES } from "@/lib/date";
import { MAX_PLAN_LENGTH, MEALS, MEAL_NAMES, type FoodPlan, type Meal, type MealTime, type PlannedMeal, type Target } from "@/lib/food/model";

/*
 * The Food plan (docs/FITNESS-FOOD.md): the week's meals, edited a day at a
 * time; the usual time of each meal, for the phone's later reminders; and
 * your daily targets. In your own words: no calories, no nutrition.
 */

const CANCEL = "rounded-control px-2 py-1 font-medium text-text-soft hover:bg-surface-active";

/** Monday to Sunday, each day's four meals; Edit opens the day's four fields in place. */
export function PlanWeekCard({ meals, savePlanDay }: { meals: readonly PlannedMeal[]; savePlanDay: ChangeAction }) {
  return (
    <Card title="Week" meta="A blank meal isn't planned">
      <ul className="divide-y divide-border-subtle">
        {ISO_WEEKDAY_NAMES.map((name, index) => (
          <PlanDay key={name} weekday={index + 1} name={name} meals={meals.filter((meal) => meal.weekday === index + 1)} save={savePlanDay} />
        ))}
      </ul>
    </Card>
  );
}

function PlanDay({ weekday, name, meals, save }: { weekday: number; name: string; meals: PlannedMeal[]; save: ChangeAction }) {
  const [editing, setEditing] = useState(false);
  const planOf = (meal: Meal) => meals.find((each) => each.meal === meal)?.plan ?? "";
  if (editing) {
    return (
      <li className="px-5 py-4">
        <PlanDayForm weekday={weekday} name={name} initial={Object.fromEntries(MEALS.map((meal) => [meal, planOf(meal)])) as Record<Meal, string>} save={save} onClose={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">{name}</p>
        <dl className="mt-1 grid grid-cols-[6rem_1fr] gap-x-3 gap-y-0.5 text-sm">
          {MEALS.map((meal) => (
            <div key={meal} className="contents">
              <dt className="text-text-muted">{MEAL_NAMES[meal]}</dt>
              <dd className={planOf(meal) === "" ? "text-text-muted" : "text-text-soft"}>{planOf(meal) === "" ? "—" : planOf(meal)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <button type="button" onClick={() => setEditing(true)} aria-label={`Edit ${name}'s meals`} className={SMALL_BUTTON}>
        Edit
      </button>
    </li>
  );
}

function PlanDayForm({ weekday, name, initial, save, onClose }: { weekday: number; name: string; initial: Record<Meal, string>; save: ChangeAction; onClose: () => void }) {
  const [meals, setMeals] = useState(initial);
  const change = useChange();
  const baseId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.run(save, { weekday, meals }, onClose);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="font-semibold">{name}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {MEALS.map((meal) => (
          <div key={meal} className="flex flex-col gap-1.5">
            <label htmlFor={`${baseId}-${meal}`} className={FIELD_LABEL}>
              {MEAL_NAMES[meal]}
            </label>
            <textarea
              id={`${baseId}-${meal}`}
              value={meals[meal]}
              onChange={(event) => setMeals({ ...meals, [meal]: event.target.value })}
              maxLength={MAX_PLAN_LENGTH}
              rows={2}
              placeholder="In your own words"
              className={`${CONTROL} h-auto py-2`}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={change.pending || undefined} className={SECONDARY_BUTTON}>
          Save {name}
        </button>
        <button type="button" onClick={onClose} className={CANCEL}>
          Cancel
        </button>
      </div>
      <ChangeError error={change.error} />
    </form>
  );
}

/** When you usually have each meal: kept now, for the phone app's later reminders. */
export function MealTimesCard({ times, setMealTime }: { times: readonly MealTime[]; setMealTime: ChangeAction }) {
  return (
    <Card title="Usual times" meta="For reminders later; optional">
      <ul className="divide-y divide-border-subtle">
        {MEALS.map((meal) => {
          const time = times.find((each) => each.meal === meal)?.usualTime ?? "";
          return <MealTimeRow key={`${meal}-${time}`} meal={meal} time={time} save={setMealTime} />;
        })}
      </ul>
    </Card>
  );
}

function MealTimeRow({ meal, time, save }: { meal: Meal; time: string; save: ChangeAction }) {
  const [value, setValue] = useState(time);
  const [saved, setSaved] = useState(false);
  const change = useChange();
  const fieldId = useId();
  const dirty = value !== time;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (dirty) change.run(save, { meal, usualTime: value === "" ? null : value }, () => setSaved(true));
  };
  return (
    <li className="px-5 py-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor={fieldId} className="w-24 font-medium">
          {MEAL_NAMES[meal]}
        </label>
        <span className="w-32">
          <input
            id={fieldId}
            type="time"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setSaved(false);
            }}
            className={`${CONTROL} font-mono`}
          />
        </span>
        {dirty ? (
          <button type="submit" aria-disabled={change.pending || undefined} aria-label={`Save ${MEAL_NAMES[meal]}'s time`} className={SMALL_BUTTON}>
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

export interface TargetsCardActions {
  saveTarget: ChangeAction;
  moveTarget: ChangeAction;
  setTargetArchived: ChangeAction;
  deleteTarget: ChangeAction;
}

/** Your daily targets, in your own words and order; archive one to take it off the checklist and keep its days. */
export function TargetsCard({ targets, actions }: { targets: FoodPlan["targets"]; actions: TargetsCardActions }) {
  const current = targets.filter((target) => target.archivedAt === null);
  const archived = targets.filter((target) => target.archivedAt !== null);
  return (
    <section id="targets" className="scroll-mt-6">
      <Card title="Daily targets" meta="Ticked on each day's checklist">
        {current.length > 0 ? (
          <ul className="divide-y divide-border-subtle">
            {current.map((target, index) => (
              <TargetRow key={target.id} target={target} first={index === 0} last={index === current.length - 1} actions={actions} />
            ))}
          </ul>
        ) : (
          <p className="px-5 pt-4 text-text-soft">No targets yet. Set your own, like 8 glasses of water or 100 g protein.</p>
        )}
        <div className="px-5 py-4">
          <NameForm label="New target" placeholder="8 glasses of water" submitLabel="Add target" save={actions.saveTarget} input={(label) => ({ id: null, label })} />
        </div>
        {archived.length > 0 ? (
          <details className="border-t border-border-subtle px-5 py-3">
            <summary className="cursor-pointer text-text-soft">Archived ({archived.length})</summary>
            <ul className="mt-2 flex flex-col gap-2">
              {archived.map((target) => (
                <RestoreRow key={target.id} name={target.label} id={target.id} restore={actions.setTargetArchived} />
              ))}
            </ul>
          </details>
        ) : null}
      </Card>
    </section>
  );
}

function TargetRow({ target, first, last, actions }: { target: Target; first: boolean; last: boolean; actions: TargetsCardActions }) {
  const [renaming, setRenaming] = useState(false);
  const change = useChange();
  const busy = change.pending || undefined;
  if (renaming) {
    return (
      <li className="px-5 py-3">
        <NameForm
          label={`New words for ${target.label}`}
          initial={target.label}
          submitLabel="Save"
          save={actions.saveTarget}
          input={(label) => ({ id: target.id, label })}
          onDone={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
      <span className="min-w-0 flex-1 basis-48 font-medium">{target.label}</span>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setRenaming(true)} aria-label={`Reword ${target.label}`} className={SMALL_BUTTON}>
          Reword
        </button>
        {first ? null : (
          <button type="button" aria-disabled={busy} onClick={() => change.run(actions.moveTarget, { id: target.id, direction: "up" })} aria-label={`Move ${target.label} up`} className={SMALL_BUTTON}>
            Up
          </button>
        )}
        {last ? null : (
          <button type="button" aria-disabled={busy} onClick={() => change.run(actions.moveTarget, { id: target.id, direction: "down" })} aria-label={`Move ${target.label} down`} className={SMALL_BUTTON}>
            Down
          </button>
        )}
        <button type="button" aria-disabled={busy} onClick={() => change.run(actions.setTargetArchived, { id: target.id, archived: true })} aria-label={`Archive ${target.label}`} className={SMALL_BUTTON}>
          Archive
        </button>
        <ConfirmDelete name={target.label} remove={actions.deleteTarget} id={target.id} />
      </span>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}
