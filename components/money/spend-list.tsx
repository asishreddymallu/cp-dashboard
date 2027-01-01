"use client";

import { useState } from "react";
import { CONTROL, FIELD_LABEL } from "@/components/ui/controls";
import type { ChangeAction } from "@/components/ui/use-change";
import { formatDay, formatShortDay } from "@/lib/date";
import { formatRupees, paiseInput } from "@/lib/money/amount";
import type { Category, Kind, Spend } from "@/lib/money/model";
import { spendEdit, type DayGroup } from "@/lib/money/views";
import { KindChip, KindSwitch } from "./kind-chip";
import { RowActions, RowEditor } from "./row-editor";

export interface SpendActions {
  save: ChangeAction;
  remove: ChangeAction;
  /** Logs it again with its id: Undo after a delete. */
  log: ChangeAction;
}

interface SpendListProps {
  groups: readonly DayGroup[];
  categories: readonly Category[];
  /** What friends repaid against each expense, by its id. */
  repaid: Readonly<Record<string, number>>;
  today: string;
  actions: SpendActions;
}

/** A month's expenses by day (docs/DESIGN.md "Spending list"): each day's total, then its expenses, each editable in place. */
export function SpendList({ groups, categories, repaid, today, actions }: SpendListProps) {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <section key={group.day} aria-label={formatDay(group.day)} className="border-b border-border-subtle last:border-b-0">
          <h3 className="flex justify-between bg-surface px-5 py-2 text-xs font-semibold text-text-muted">
            <span>{formatShortDay(group.day)}</span>
            <span className="font-mono">{formatRupees(group.totalPaise)}</span>
          </h3>
          <ul className="divide-y divide-border-subtle">
            {group.spends.map((spend) => (
              <SpendRow
                key={spend.id}
                spend={spend}
                category={spend.categoryId === null ? null : (names.get(spend.categoryId) ?? null)}
                categories={categories}
                repaid={repaid[spend.id] ?? 0}
                today={today}
                actions={actions}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface SpendRowProps {
  spend: Spend;
  category: string | null;
  categories: readonly Category[];
  repaid: number;
  today: string;
  actions: SpendActions;
}

function SpendRow({ spend, category, categories, repaid, today, actions }: SpendRowProps) {
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<Kind>(spend.kind);
  const [categoryText, setCategoryText] = useState(category ?? "");
  const label = `“${spend.remarks}”, ${formatRupees(spend.amountPaise)}`;
  // Each Edit starts from the saved row: a cancelled change doesn't come back.
  const startEditing = () => {
    setKind(spend.kind);
    setCategoryText(category ?? "");
    setEditing(true);
  };
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <RowEditor
          initial={{ amount: paiseInput(spend.amountPaise), text: spend.remarks, day: spend.day }}
          textLabel="What it was"
          textRequired
          today={today}
          read={(fields) => spendEdit(spend.id, { ...fields, kind, category: categoryText }, { category, categoryBy: spend.categoryBy })}
          save={actions.save}
          close={() => setEditing(false)}
          extra={(idPrefix) => (
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${idPrefix}-category`} className={FIELD_LABEL}>
                  Category
                </label>
                <input
                  id={`${idPrefix}-category`}
                  list={`${idPrefix}-categories`}
                  value={categoryText}
                  maxLength={40}
                  placeholder="No category"
                  autoComplete="off"
                  onChange={(event) => setCategoryText(event.target.value)}
                  className={`${CONTROL} w-48`}
                />
                <datalist id={`${idPrefix}-categories`}>
                  {categories.map((each) => (
                    <option key={each.id} value={each.name} />
                  ))}
                </datalist>
              </div>
              <KindSwitch label={`Need, Want or Father for ${spend.remarks}`} value={kind} onChange={setKind} />
            </div>
          )}
        />
      </li>
    );
  }
  const restoreInput = {
    spends: [{ id: spend.id, day: spend.day, amountPaise: spend.amountPaise, remarks: spend.remarks, kind: spend.kind, category, categoryBy: spend.categoryBy ?? "you" }],
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-24 shrink-0 font-mono font-semibold">{formatRupees(spend.amountPaise)}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">{spend.remarks}</p>
        <p className="text-xs text-text-muted">
          {category ?? <span className="text-warn">Untagged</span>}
          {repaid > 0 ? ` · ${formatRupees(repaid)} repaid by friends` : ""}
        </p>
      </div>
      <KindChip kind={spend.kind} />
      <RowActions
        label={label}
        edit={startEditing}
        remove={() => actions.remove({ id: spend.id })}
        restore={() => actions.log(restoreInput)}
      />
    </li>
  );
}
