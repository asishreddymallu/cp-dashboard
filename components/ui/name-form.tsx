"use client";

import { useId, useState, type FormEvent } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";

interface NameFormProps {
  /** What the field is for screen readers: "Workout name". */
  label: string;
  placeholder?: string;
  initial?: string;
  submitLabel: string;
  /** The page's accent button (the empty state's Add), or a small one. */
  primary?: boolean;
  save: ChangeAction;
  /** What's sent: the name merged into this. */
  input: (name: string) => unknown;
  onDone?: () => void;
  onCancel?: () => void;
}

/** One name in place, with its button: add a workout, rename one, rename an exercise. */
export function NameForm({ label, placeholder, initial = "", submitLabel, primary = false, save, input, onDone, onCancel }: NameFormProps) {
  const [name, setName] = useState(initial);
  const change = useChange();
  const fieldId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.run(save, input(name), () => {
      if (!onDone) setName("");
      onDone?.();
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={fieldId} className="sr-only">
          {label}
        </label>
        <span className="min-w-0 flex-1 basis-48">
          <input
            id={fieldId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            className={CONTROL}
          />
        </span>
        <button type="submit" aria-disabled={change.pending || undefined} className={primary ? PRIMARY_BUTTON : SECONDARY_BUTTON}>
          {submitLabel}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="rounded-control px-2 py-1 font-medium text-text-soft hover:bg-surface-active">
            Cancel
          </button>
        ) : null}
      </div>
      <ChangeError error={change.error} />
    </form>
  );
}
