"use client";

import { useEffect, useRef, useState } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";

interface ConfirmDeleteProps {
  /** "Push": named in the button and the question. */
  name: string;
  remove: ChangeAction;
  id: string;
}

/**
 * Delete, which asks once ("Delete Push? This can't be undone.", Keep it
 * focused), as the course form's does. A refusal says why under it.
 */
export function ConfirmDelete({ name, remove, id }: ConfirmDeleteProps) {
  const [asking, setAsking] = useState(false);
  const change = useChange();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  if (!asking) {
    return (
      <span className="flex flex-col gap-1">
        <button type="button" onClick={() => setAsking(true)} aria-label={`Delete ${name}`} className={`${SMALL_BUTTON} text-bad`}>
          Delete
        </button>
        <ChangeError error={change.error} className="text-sm" />
      </span>
    );
  }
  return (
    <span role="group" aria-label={`Delete ${name}?`} className="flex flex-wrap items-center gap-2">
      <span className="text-text-soft">Delete {name}? This can&rsquo;t be undone.</span>
      <button
        type="button"
        aria-disabled={change.pending || undefined}
        onClick={() => change.run(remove, { id }, () => setAsking(false))}
        className={`${SMALL_BUTTON} text-bad`}
      >
        Delete
      </button>
      <button ref={keep} type="button" onClick={() => setAsking(false)} className={SMALL_BUTTON}>
        Keep it
      </button>
      <ChangeError error={change.error} className="basis-full text-sm" />
    </span>
  );
}
