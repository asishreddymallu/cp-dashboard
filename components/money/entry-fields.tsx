"use client";

import { CONTROL, FIELD_LABEL } from "@/components/ui/controls";
import { formatRupees } from "@/lib/money/amount";
import type { DraftOverride, Repayable, SpendDraft } from "@/lib/money/entry";
import { PURPOSE_NAMES, PURPOSES, type Category, type Purpose } from "@/lib/money/model";
import { formatShortDay } from "@/lib/date";
import { KindSwitch } from "./kind-chip";

interface SpendPreviewProps {
  idPrefix: string;
  drafts: readonly SpendDraft[];
  categories: readonly Category[];
  onChange: (index: number, patch: DraftOverride) => void;
}

/**
 * The line's expenses before they're logged: each amount and its words,
 * its category (the tagger's guess, muted, until you type one) and, when
 * there are several, its own Need / Want / Father.
 */
export function SpendPreview({ idPrefix, drafts, categories, onChange }: SpendPreviewProps) {
  return (
    <ul aria-label="Expenses to log" className="flex flex-col divide-y divide-border-subtle rounded-control border border-border">
      {drafts.map((draft, index) => (
        <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
          <span className="w-20 shrink-0 font-mono font-semibold">{formatRupees(draft.amountPaise)}</span>
          <span className="min-w-0 flex-1 basis-32 truncate">{draft.remarks}</span>
          <label htmlFor={`${idPrefix}-category-${index}`} className="sr-only">
            Category for {draft.remarks}
          </label>
          <input
            id={`${idPrefix}-category-${index}`}
            list={`${idPrefix}-categories`}
            value={draft.category ?? ""}
            placeholder="No category"
            maxLength={40}
            autoComplete="off"
            onChange={(event) => onChange(index, { category: event.target.value })}
            aria-describedby={draft.categoryBy === "guess" && draft.category !== null ? `${idPrefix}-guessed-${index}` : undefined}
            className={`${CONTROL} h-9 w-40 ${draft.categoryBy === "guess" ? "text-text-soft" : ""}`}
          />
          {draft.categoryBy === "guess" && draft.category !== null ? (
            <span id={`${idPrefix}-guessed-${index}`} className="sr-only">
              guessed from your history
            </span>
          ) : null}
          {drafts.length > 1 ? (
            <KindSwitch size="small" label={`Kind for ${draft.remarks}`} value={draft.kind} onChange={(kind) => onChange(index, { kind })} />
          ) : null}
        </li>
      ))}
      <datalist id={`${idPrefix}-categories`}>
        {categories.map((category) => (
          <option key={category.id} value={category.name} />
        ))}
      </datalist>
    </ul>
  );
}

interface RepaysFieldProps {
  idPrefix: string;
  repayable: readonly Repayable[];
  value: string;
  onChange: (id: string) => void;
  suggestion: string | null;
}

/** Which expense a credit repays, if a friend is paying you back; a suggestion from the reason's words. */
export function RepaysField({ idPrefix, repayable, value, onChange, suggestion }: RepaysFieldProps) {
  const suggested = suggestion === null ? null : repayable.find((expense) => expense.id === suggestion);
  const describe = (expense: Repayable) =>
    `${expense.remarks} · ${formatShortDay(expense.day)} · ${formatRupees(expense.leftPaise)} left of ${formatRupees(expense.amountPaise)}`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${idPrefix}-repays`} className={FIELD_LABEL}>
        Repays
      </label>
      <select id={`${idPrefix}-repays`} value={value} onChange={(event) => onChange(event.target.value)} className={CONTROL}>
        <option value="">Nothing: money in</option>
        {repayable.map((expense) => (
          <option key={expense.id} value={expense.id}>
            {describe(expense)}
          </option>
        ))}
      </select>
      {suggested && value !== suggested.id ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          Looks like it repays {suggested.remarks} ({formatShortDay(suggested.day)}).
          <button type="button" onClick={() => onChange(suggested.id)} className="font-medium text-text underline underline-offset-2">
            Link it
          </button>
        </p>
      ) : (
        <p className="text-xs text-text-muted">A friend&apos;s repayment nets against the expense, in its month.</p>
      )}
    </div>
  );
}

/** What a borrowing was for: investing (linked to investments in round 2) or other. */
export function PurposeSwitch({ value, onChange, id }: { value: Purpose | null; onChange: (purpose: Purpose) => void; id: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className={FIELD_LABEL}>
        For
      </span>
      <div id={id} role="group" aria-labelledby={`${id}-label`} className="flex gap-1">
        {PURPOSES.map((purpose) => (
          <button
            key={purpose}
            type="button"
            aria-pressed={value === purpose}
            onClick={() => onChange(purpose)}
            className="h-9 rounded-control border border-border-strong px-3 font-medium text-text-muted hover:bg-surface-hover aria-pressed:border-text-soft aria-pressed:bg-surface-active aria-pressed:text-text"
          >
            {PURPOSE_NAMES[purpose]}
          </button>
        ))}
      </div>
    </div>
  );
}
