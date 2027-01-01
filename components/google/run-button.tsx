"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { OFF_BUTTON, SECONDARY_BUTTON } from "@/components/planner/ui";
import { CrossIcon } from "@/components/ui/icons";

interface RunButtonProps {
  label: string;
  busyLabel: string;
  /** Google isn't set up here: the button is off. */
  off: boolean;
  run: () => Promise<{ ok: true } | { ok: false; error: string }>;
}

/** Runs the import or the sync now; the page then shows what the run did. */
export function RunButton({ label, busyLabel, off, run }: RunButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const press = () => {
    if (off || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" onClick={press} aria-disabled={off || pending || undefined} className={off ? OFF_BUTTON : SECONDARY_BUTTON}>
        {pending ? busyLabel : label}
      </button>
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
