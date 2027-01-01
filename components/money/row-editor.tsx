"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import type { Change } from "@/lib/change-result";
import type { RowFields } from "@/lib/money/views";
import { announceDeleted } from "./undo-bar";

interface RowEditorProps {
  initial: RowFields;
  /** "What it was", "Reason", "Note". */
  textLabel: string;
  textRequired: boolean;
  /** The last day it can be on: today, India time. */
  today: string;
  /** Extra fields after the common ones (kind, category, repays, purpose). */
  extra?: (idPrefix: string) => ReactNode;
  /** Reads the fields back into the change's input, or says what's wrong. */
  read: (fields: RowFields) => { ok: true; input: unknown } | { ok: false; error: string };
  save: ChangeAction;
  close: () => void;
}

/** A Money row's edit form in place: amount, words and day, plus what the row adds; Save and Cancel. */
export function RowEditor({ initial, textLabel, textRequired, today, extra, read, save, close }: RowEditorProps) {
  const idPrefix = useId();
  const [fields, setFields] = useState(initial);
  const change = useChange();
  const set = (patch: Partial<RowFields>) => setFields((current) => ({ ...current, ...patch }));
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const made = read(fields);
    if (!made.ok) {
      change.setError(made.error);
      return;
    }
    change.run(save, made.input, close);
  };
  return (
    <form
      onSubmit={onSubmit}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-32 flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-amount`} className={FIELD_LABEL}>
            Amount (₹)
          </label>
          <input id={`${idPrefix}-amount`} value={fields.amount} inputMode="decimal" autoComplete="off" autoFocus required onChange={(event) => set({ amount: event.target.value })} className={`${CONTROL} font-mono`} />
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-text`} className={FIELD_LABEL}>
            {textLabel}
          </label>
          <input id={`${idPrefix}-text`} value={fields.text} maxLength={120} required={textRequired} onChange={(event) => set({ text: event.target.value })} className={CONTROL} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-day`} className={FIELD_LABEL}>
            Day
          </label>
          <input id={`${idPrefix}-day`} type="date" value={fields.day} max={today} required onChange={(event) => set({ day: event.target.value })} className={`${CONTROL} w-44 font-mono`} />
        </div>
      </div>
      {extra?.(idPrefix)}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={change.pending || undefined} className={SMALL_BUTTON}>
          {change.pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={close} className={SMALL_BUTTON}>
          Cancel
        </button>
      </div>
      <ChangeError error={change.error} />
    </form>
  );
}

interface RowActionsProps {
  /** What the row is, for screen readers and the Undo bar: "“canteen”". */
  label: string;
  edit: () => void;
  remove: () => Promise<Change>;
  restore: () => Promise<Change>;
}

/** Edit and Delete at a row's right; Delete leaves Undo in the page's Undo bar, and a refusal says why under them. */
export function RowActions({ label, edit, remove, restore }: RowActionsProps) {
  const change = useChange();
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" onClick={edit} aria-label={`Edit ${label}`} className={SMALL_BUTTON}>
        Edit
      </button>
      <button
        type="button"
        aria-disabled={change.pending || undefined}
        aria-label={`Delete ${label}`}
        onClick={() => change.run(() => remove(), null, () => announceDeleted({ label, restore }))}
        className={`${SMALL_BUTTON} text-bad`}
      >
        Delete
      </button>
      <ChangeError error={change.error} className="basis-full text-sm" />
    </span>
  );
}
