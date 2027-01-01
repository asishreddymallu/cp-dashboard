"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { OFF_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/planner/ui";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";

interface TrialActionsProps {
  connected: boolean;
  /** Google isn't set up here (always on previews, which share the production database): neither button runs. */
  off: boolean;
  run: () => Promise<{ ok: true } | { ok: false; error: string }>;
  disconnect: () => Promise<{ ok: true; note: string | null } | { ok: false; error: string }>;
}

const DISCONNECTED = "Disconnected: Kernel's access is revoked at Google, and the connection deleted.";

/**
 * Run trial (the accent button once connected) and Disconnect, which asks
 * once. It stays mounted when the connection goes, so what Disconnect said
 * outlives the page's refresh.
 */
export function TrialActions({ connected, off, run, disconnect }: TrialActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"run" | "disconnect" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  if (!connected && error === null && said === null) return null;

  const runTrial = () => {
    if (off || pending) return;
    setError(null);
    setSaid(null);
    setDoing("run");
    startTransition(async () => {
      const result = await run();
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  };

  const leave = () => {
    if (pending) return;
    setError(null);
    setDoing("disconnect");
    startTransition(async () => {
      const result = await disconnect();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirming(false);
      setSaid(result.note ?? DISCONNECTED);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border px-5 py-4">
      {connected && !confirming ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={runTrial}
            aria-disabled={off || pending || undefined}
            className={off ? OFF_BUTTON : PRIMARY_BUTTON}
          >
            {pending && doing === "run" ? "Running…" : "Run trial"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!off) setConfirming(true);
            }}
            aria-disabled={off || pending || undefined}
            className={off ? OFF_BUTTON : SECONDARY_BUTTON}
          >
            Disconnect
          </button>
        </div>
      ) : null}
      {connected && confirming ? (
        <div className="flex flex-col gap-3">
          <p className="text-pretty">Revoke Kernel&apos;s access at Google, and delete the connection?</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={leave} aria-disabled={pending || undefined} className={`${SECONDARY_BUTTON} text-bad`}>
              {pending && doing === "disconnect" ? "Disconnecting…" : "Disconnect"}
            </button>
            <button type="button" autoFocus onClick={() => setConfirming(false)} className={SECONDARY_BUTTON}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
      {said ? (
        <p role="status" className="flex items-start gap-2 text-pretty">
          <CheckIcon reveal className="mt-0.75 shrink-0 text-ok" />
          {said}
        </p>
      ) : null}
    </div>
  );
}
