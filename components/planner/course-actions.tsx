"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import type { Course } from "@/lib/planner/model";
import { SMALL_BUTTON } from "./ui";

export type ArchiveAction = (input: unknown) => Promise<PlannerChange>;

interface ArchiveButtonProps {
  course: Pick<Course, "id" | "shortName">;
  /** Archived now: the button brings it back. */
  archived: boolean;
  setArchived: ArchiveAction;
}

/** Archive or Restore on a course's row; the page shows the change once it's saved. */
export function ArchiveButton({ course, archived, setArchived }: ArchiveButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const label = archived ? "Restore" : "Archive";

  const change = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await setArchived({ id: course.id, archived: !archived });
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  };

  return (
    <>
      <button
        type="button"
        aria-label={`${label} ${course.shortName}`}
        aria-disabled={pending || undefined}
        onClick={change}
        className={SMALL_BUTTON}
      >
        {label}
      </button>
      {error ? (
        <p role="alert" className="flex basis-full items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
    </>
  );
}
