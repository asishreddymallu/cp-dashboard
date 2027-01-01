import type { ReactNode } from "react";
import { CheckIcon, CrossIcon, WarnIcon } from "@/components/ui/icons";
import type { CheckStatus } from "@/lib/google/errors";
import { STEP_LABELS } from "@/lib/google/steps";
import type { CheckResult } from "@/lib/google/trial";

/** Each result in a word beside its icon: the colour is only ever a cue. */
const RESULTS: Readonly<Record<CheckStatus, { word: string; className: string; icon: ReactNode }>> = {
  works: { word: "Works", className: "text-ok", icon: <CheckIcon className="shrink-0" /> },
  blocked: { word: "Blocked", className: "text-bad", icon: <CrossIcon className="shrink-0" /> },
  error: { word: "Error", className: "text-warn", icon: <WarnIcon className="shrink-0" /> },
  not_allowed: { word: "Not allowed", className: "text-text-muted", icon: null },
};

/**
 * The Google trial's last results (Planner part 3, phase 0): each check's
 * result, Kernel's one-line summary, Google's own error exactly, in mono,
 * and what it found.
 */
export function TrialResults({ checks }: { checks: readonly CheckResult[] }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {checks.map(({ check, status, summary, google, details }) => {
        const result = RESULTS[status];
        return (
          <li key={check} className="flex flex-col gap-2 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 className="font-medium">{STEP_LABELS[check]}</h3>
              <span className={`inline-flex items-center gap-1.5 font-medium ${result.className}`}>
                {result.icon}
                {result.word}
              </span>
            </div>
            <p className="text-pretty">{summary}</p>
            {google ? (
              <div className="flex flex-col gap-1 rounded-control border border-border-subtle px-3 py-2 font-mono text-xs break-words">
                <p>{[google.httpStatus === null ? null : `HTTP ${google.httpStatus}`, google.status, google.reason].filter(Boolean).join(" · ")}</p>
                {google.message ? <p className="text-text-soft">{google.message}</p> : null}
              </div>
            ) : null}
            {details.length > 0 ? (
              <ul className="flex flex-col gap-0.5 text-text-muted">
                {details.map((detail, index) => (
                  <li key={index}>{detail}</li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
