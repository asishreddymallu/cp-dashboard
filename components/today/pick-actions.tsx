"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PickChange } from "@/lib/picks/change";

type PickAction = (input: { slot: number }) => Promise<PickChange>;

interface PickActionsProps {
  slot: number;
  /** The id, for a screen reader to tell this row's buttons from the next's. */
  problemId: string;
  /** shown: Skip and Not today; hidden: Put back. */
  mode: "shown" | "hidden";
  skip: PickAction;
  hide: PickAction;
  restore: PickAction;
}

const BUTTON =
  "inline-flex h-9 items-center rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover disabled:opacity-60 motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.97]";
const UNREACHABLE: PickChange = { ok: false, error: "Couldn't reach the dashboard." };

/**
 * A pick's buttons. Each calls its Server Action and, when it worked, has the
 * page read the picks again; when it didn't, the reason shows under them.
 */
export function PickActions({ slot, problemId, mode, skip, hide, restore }: PickActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: PickAction) {
    setError(null);
    startTransition(async () => {
      const result = await action({ slot }).catch(() => UNREACHABLE);
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {mode === "shown" ? (
          <>
            <button type="button" disabled={pending} onClick={() => run(skip)} className={BUTTON}>
              Skip<span className="sr-only"> {problemId}: swap it for another problem</span>
            </button>
            <button type="button" disabled={pending} onClick={() => run(hide)} className={BUTTON}>
              Not today<span className="sr-only"> for {problemId}</span>
            </button>
          </>
        ) : (
          <button type="button" disabled={pending} onClick={() => run(restore)} className={BUTTON}>
            Put back<span className="sr-only"> {problemId}</span>
          </button>
        )}
      </div>
      {/* Always in the page, so a screen reader hears a failure when one is put in. */}
      <div role="status">
        {error ? (
          <p className="flex items-start gap-2 text-meta text-bad">
            <CrossIcon className="mt-0.5 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
