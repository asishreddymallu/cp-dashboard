"use client";

import { ChangeError } from "@/components/ui/change-error";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";

/** Something archived (a workout, an exercise, a target), muted, with Restore. */
export function RestoreRow({ name, id, restore }: { name: string; id: string; restore: ChangeAction }) {
  const change = useChange();
  return (
    <li className="flex flex-wrap items-center gap-3">
      <span className="min-w-0 flex-1 text-text-muted">{name}</span>
      <button type="button" aria-disabled={change.pending || undefined} onClick={() => change.run(restore, { id, archived: false })} aria-label={`Restore ${name}`} className={SMALL_BUTTON}>
        Restore
      </button>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}
