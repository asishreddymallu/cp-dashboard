"use client";

import { useState } from "react";
import { CONTROL, FIELD_LABEL } from "@/components/ui/controls";
import type { ChangeAction } from "@/components/ui/use-change";
import { formatShortDay } from "@/lib/date";
import { formatRupees, paiseInput } from "@/lib/money/amount";
import type { Repayable } from "@/lib/money/entry";
import type { Credit } from "@/lib/money/model";
import { creditEdit } from "@/lib/money/views";
import { RowActions, RowEditor } from "./row-editor";

export interface CreditActions {
  save: ChangeAction;
  remove: ChangeAction;
}

interface CreditListProps {
  credits: readonly Credit[];
  /** Every expense a credit here repays, or could: its words and day, by id. */
  expenses: Readonly<Record<string, { remarks: string; day: string }>>;
  /** Expenses a changed credit can name. */
  repayable: readonly Repayable[];
  today: string;
  actions: CreditActions;
}

/** Money in: each credit's amount and reason, and the expense it repays, if any; editable in place. */
export function CreditList({ credits, expenses, repayable, today, actions }: CreditListProps) {
  return (
    <ul className="divide-y divide-border-subtle">
      {credits.map((credit) => (
        <CreditRow key={credit.id} credit={credit} expenses={expenses} repayable={repayable} today={today} actions={actions} />
      ))}
    </ul>
  );
}

function CreditRow({ credit, expenses, repayable, today, actions }: { credit: Credit } & Omit<CreditListProps, "credits">) {
  const [editing, setEditing] = useState(false);
  const [repaysId, setRepaysId] = useState(credit.repaysId ?? "");
  const repays = credit.repaysId === null ? null : expenses[credit.repaysId];
  // Each Edit starts from the saved row: a cancelled change doesn't come back.
  const startEditing = () => {
    setRepaysId(credit.repaysId ?? "");
    setEditing(true);
  };
  if (editing) {
    const options = repayable.some((expense) => expense.id === credit.repaysId) || credit.repaysId === null || !repays
      ? repayable
      : [{ id: credit.repaysId, day: repays.day, remarks: repays.remarks, amountPaise: 0, leftPaise: 0 }, ...repayable];
    return (
      <li className="px-5 py-3.5">
        <RowEditor
          initial={{ amount: paiseInput(credit.amountPaise), text: credit.reason, day: credit.day }}
          textLabel="Reason"
          textRequired
          today={today}
          read={(fields) => creditEdit(credit.id, { ...fields, repaysId })}
          save={actions.save}
          close={() => setEditing(false)}
          extra={(idPrefix) => (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-repays`} className={FIELD_LABEL}>
                Repays
              </label>
              <select id={`${idPrefix}-repays`} value={repaysId} onChange={(event) => setRepaysId(event.target.value)} className={`${CONTROL} max-w-md`}>
                <option value="">Nothing: money in</option>
                {options.map((expense) => (
                  <option key={expense.id} value={expense.id}>
                    {expense.remarks} · {formatShortDay(expense.day)}
                  </option>
                ))}
              </select>
            </div>
          )}
        />
      </li>
    );
  }
  const label = `${formatRupees(credit.amountPaise)} “${credit.reason}”`;
  const input = { id: credit.id, day: credit.day, amountPaise: credit.amountPaise, reason: credit.reason, repaysId: credit.repaysId };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-24 shrink-0 font-mono font-semibold text-ok">+{formatRupees(credit.amountPaise)}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">{credit.reason}</p>
        <p className="text-xs text-text-muted">
          {formatShortDay(credit.day)} · {repays ? `Repays “${repays.remarks}” (${formatShortDay(repays.day)})` : credit.repaysId ? "Repays an expense" : "Money in"}
        </p>
      </div>
      <RowActions label={label} edit={startEditing} remove={() => actions.remove({ id: credit.id })} restore={() => actions.save(input)} />
    </li>
  );
}
