"use client";

import { useActionState } from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import { SYNC_NOW_IDLE, type SyncNowState } from "@/lib/today/sync-now";

const TONE_CLASSES = {
  ok: "text-ok",
  bad: "text-bad",
  muted: "text-text-muted",
} as const;

interface SyncNowButtonProps {
  /** The Server Action that runs the sync. */
  action: () => Promise<SyncNowState>;
}

/**
 * Runs the sync now. The result appears beside the button: left of it from
 * md up, where the row is right-aligned, and right of it on phones, so the
 * button never moves when a message appears.
 */
export function SyncNowButton({ action }: SyncNowButtonProps) {
  const [state, run, pending] = useActionState(action, SYNC_NOW_IDLE);

  return (
    <form action={run} className="flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-row-reverse">
      <button
        type="submit"
        disabled={pending}
        className="h-10 rounded-control border border-border-strong px-4 font-medium whitespace-nowrap text-text hover:bg-surface-hover disabled:cursor-wait disabled:text-text-muted"
      >
        {pending ? "Syncing…" : "Sync now"}
      </button>
      <p role="status" className="text-meta">
        {pending ? null : <SyncMessage state={state} />}
      </p>
    </form>
  );
}

/** The last result, in its tone's colour; a success gets a check, a failure a cross. */
export function SyncMessage({ state }: { state: SyncNowState }) {
  if (state.tone === "idle") return null;

  return (
    <span
      key={state.at}
      className={`inline-flex items-center gap-1.5 motion-safe:animate-chip-in ${TONE_CLASSES[state.tone]}`}
    >
      {state.tone === "ok" ? <CheckIcon reveal className="shrink-0" /> : null}
      {state.tone === "bad" ? <CrossIcon className="shrink-0" /> : null}
      {state.message}
    </span>
  );
}
