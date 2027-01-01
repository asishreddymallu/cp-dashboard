"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Change } from "@/lib/change-result";

/** A server action that changes something and answers with a Change. */
export type ChangeAction = (input: unknown) => Promise<Change>;

/**
 * Runs a change from a client component: busy while it runs (a second press
 * is ignored), its reason kept when it fails, and the page refreshed when it
 * works, after `then` runs with the row's id.
 */
export function useChange() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (action: ChangeAction, input: unknown, then?: (id: string) => void) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await action(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      then?.(result.id);
      router.refresh();
    });
  };
  return { pending, error, setError, run };
}
