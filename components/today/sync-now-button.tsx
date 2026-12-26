"use client";

import { useActionState, useMemo, type ReactNode } from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import { catchRequestFailure, SYNC_NOW_IDLE, type SyncNowState } from "@/lib/today/sync-now";

const TONE_CLASSES = {
  ok: "text-ok",
  bad: "text-bad",
  muted: "text-text-muted",
} as const;

/**
 * Old and new states overlap instead of swapping (craft rules): what arrives
 * fades in over 180 ms, and what leaves goes in 150 ms with a slight blur.
 * With reduced motion there is no transition, so the swap is instant.
 */
const FADE = "motion-safe:transition-[opacity,filter]";
const SHOWN = "opacity-100 duration-180 ease-out";
const GONE = "opacity-0 blur-[2px] duration-150 ease-in";

interface SyncNowButtonProps {
  /** The Server Action that runs the sync. */
  action: () => Promise<SyncNowState>;
  /** Shown between the button and its result: the "Last synced" line. */
  children?: ReactNode;
}

/** Sync now: runs the sync and shows how it went. */
export function SyncNowButton({ action, children }: SyncNowButtonProps) {
  const send = useMemo(() => catchRequestFailure(action), [action]);
  const [state, run, pending] = useActionState(send, SYNC_NOW_IDLE);

  return (
    <SyncNowForm state={state} pending={pending} run={run}>
      {children}
    </SyncNowForm>
  );
}

interface SyncNowFormProps {
  /** The last result. */
  state: SyncNowState;
  /** True while a sync runs. */
  pending: boolean;
  run: () => void;
  children?: ReactNode;
}

/**
 * The Sync now row for a given state. Below lg it reads left to right with
 * the result last; from lg up it sits right-aligned under the tiles with the
 * result first. Either way the result comes and goes without moving the
 * button or the "Last synced" line.
 */
export function SyncNowForm({ state, pending, run, children }: SyncNowFormProps) {
  return (
    <form action={run} className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:justify-end">
      {children}
      <button
        type="submit"
        // Not `disabled`, which would take keyboard focus away mid-sync: a
        // click while syncing is ignored instead.
        aria-disabled={pending}
        onClick={(event) => {
          if (pending) event.preventDefault();
        }}
        className="grid h-10 place-items-center rounded-control border border-border-strong px-4 font-medium whitespace-nowrap text-text hover:bg-surface-hover aria-disabled:cursor-wait aria-disabled:text-text-muted"
      >
        {/* Both labels share one grid cell, so the button keeps its width. */}
        <span aria-hidden={pending || undefined} className={`col-start-1 row-start-1 ${FADE} ${pending ? GONE : SHOWN}`}>
          Sync now
        </span>
        <span aria-hidden={!pending || undefined} className={`col-start-1 row-start-1 ${FADE} ${pending ? SHOWN : GONE}`}>
          Syncing…
        </span>
      </button>
      <p role="status" className={`text-meta lg:order-first ${FADE} ${pending ? GONE : SHOWN}`}>
        <SyncMessage state={state} />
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
