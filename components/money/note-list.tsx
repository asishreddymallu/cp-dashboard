"use client";

import { useState } from "react";
import type { ChangeAction } from "@/components/ui/use-change";
import { formatShortDay } from "@/lib/date";
import { formatRupees, paiseInput } from "@/lib/money/amount";
import { PURPOSE_NAMES, type LoanKind, type Purpose } from "@/lib/money/model";
import { noteEdit } from "@/lib/money/views";
import { PurposeSwitch } from "./entry-fields";
import { RowActions, RowEditor } from "./row-editor";

/** An allowance or a family loan movement: an amount, a day, a note, and for the loan its kind and purpose. */
export interface NoteRow {
  id: string;
  day: string;
  amountPaise: number;
  note: string | null;
  loan?: { kind: LoanKind; purpose: Purpose | null };
}

export interface NoteActions {
  save: ChangeAction;
  remove: ChangeAction;
}

/** The allowance's rows, or the family loan's: each editable in place, Delete with Undo. */
export function NoteList({ rows, what, today, actions }: { rows: readonly NoteRow[]; what: string; today: string; actions: NoteActions }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map((row) => (
        <NoteRowView key={row.id} row={row} what={what} today={today} actions={actions} />
      ))}
    </ul>
  );
}

const KIND_WORDS: Readonly<Record<LoanKind, string>> = { borrowed: "Borrowed", repaid: "Repaid" };

function NoteRowView({ row, what, today, actions }: { row: NoteRow; what: string; today: string; actions: NoteActions }) {
  const [editing, setEditing] = useState(false);
  const [purpose, setPurpose] = useState<Purpose | null>(row.loan?.purpose ?? null);
  const loan = row.loan;
  // Each Edit starts from the saved row: a cancelled change doesn't come back.
  const startEditing = () => {
    setPurpose(row.loan?.purpose ?? null);
    setEditing(true);
  };
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <RowEditor
          initial={{ amount: paiseInput(row.amountPaise), text: row.note ?? "", day: row.day }}
          textLabel="Note"
          textRequired={false}
          today={today}
          read={(fields) => noteEdit(row.id, fields, loan ? { kind: loan.kind, purpose: loan.kind === "borrowed" ? purpose : null } : undefined)}
          save={actions.save}
          close={() => setEditing(false)}
          extra={loan?.kind === "borrowed" ? (idPrefix) => <PurposeSwitch id={`${idPrefix}-purpose`} value={purpose} onChange={setPurpose} /> : undefined}
        />
      </li>
    );
  }
  const heading = loan ? KIND_WORDS[loan.kind] : what;
  const label = `${heading.toLowerCase()} ${formatRupees(row.amountPaise)} on ${formatShortDay(row.day)}`;
  const input = { id: row.id, day: row.day, amountPaise: row.amountPaise, note: row.note, ...(loan ?? {}) };
  const sign = loan?.kind === "repaid" ? "−" : "+";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-28 shrink-0 font-mono font-semibold">
        {sign}
        {formatRupees(row.amountPaise)}
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">
          {heading}
          {loan?.purpose ? <span className="text-text-muted"> · for {PURPOSE_NAMES[loan.purpose].toLowerCase()}</span> : null}
        </p>
        <p className="text-xs text-text-muted">
          {formatShortDay(row.day)}
          {row.note ? ` · ${row.note}` : ""}
        </p>
      </div>
      <RowActions label={label} edit={startEditing} remove={() => actions.remove({ id: row.id })} restore={() => actions.save(input)} />
    </li>
  );
}
