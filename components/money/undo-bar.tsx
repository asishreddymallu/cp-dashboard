"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ChangeError } from "@/components/ui/change-error";
import type { Change } from "@/lib/change-result";

/** How long Undo stays after a delete. */
const UNDO_MS = 8000;
const DELETED = "kernel:money-deleted";

interface Deleted {
  /** "“canteen”", "₹500 from Rahul". */
  label: string;
  /** Puts the row back as it was, with the same id. */
  restore: () => Promise<Change>;
}

/** Tells the page's Undo bar a row is gone, and how to put it back. */
export function announceDeleted(deleted: Deleted): void {
  window.dispatchEvent(new CustomEvent<Deleted>(DELETED, { detail: deleted }));
}

/**
 * "Deleted “canteen”." with Undo (focused) for 8 seconds after a delete, as
 * the Tasks page's. Mounted once per Money page: the row itself is gone
 * once the page refreshes.
 */
export function UndoBar() {
  const router = useRouter();
  const [deleted, setDeleted] = useState<(Deleted & { at: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const undoButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onDeleted = (event: Event) => {
      setError(null);
      setDeleted({ ...(event as CustomEvent<Deleted>).detail, at: Date.now() });
    };
    window.addEventListener(DELETED, onDeleted);
    return () => window.removeEventListener(DELETED, onDeleted);
  }, []);

  useEffect(() => {
    if (deleted === null) return;
    undoButton.current?.focus();
    const timer = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  if (deleted === null) return null;
  const undo = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await deleted.restore();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDeleted(null);
      router.refresh();
    });
  };
  return (
    <div role="status" className="fixed bottom-5 left-1/2 z-10 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-3 rounded-card border border-border bg-surface px-4 py-3">
      <span>Deleted {deleted.label}.</span>
      <button ref={undoButton} type="button" aria-disabled={pending || undefined} onClick={undo} className="-my-1 rounded-control px-2 py-1 font-medium hover:bg-surface-hover">
        Undo
      </button>
      <ChangeError error={error} className="basis-full" />
    </div>
  );
}
