"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";

/** How long Undo stays after a delete. */
const UNDO_MS = 8000;

interface DeletedNoticeProps {
  id: string;
  restore: (input: unknown) => Promise<PlannerChange>;
}

/** "Task deleted." with Undo, after Delete on the edit form; it goes after a few seconds. */
export function DeletedNotice({ id, restore }: DeletedNoticeProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    undoButton.current?.focus();
    const timer = setTimeout(() => router.replace("/tasks", { scroll: false }), UNDO_MS);
    return () => clearTimeout(timer);
  }, [router]);

  const undo = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await restore({ id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.replace("/tasks", { scroll: false });
      router.refresh();
    });
  };

  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-card border border-border px-5 py-3">
      <span>Task deleted.</span>
      <button
        ref={undoButton}
        type="button"
        aria-disabled={pending || undefined}
        onClick={undo}
        className="-my-1 rounded-control px-2 py-1 font-medium hover:bg-surface-hover"
      >
        Undo
      </button>
      {error ? (
        <p role="alert" className="flex basis-full items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
