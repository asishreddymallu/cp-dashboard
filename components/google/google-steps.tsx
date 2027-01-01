import { CheckIcon } from "@/components/ui/icons";
import { GOOGLE_STEPS, STEP_ASKS, STEP_LABELS, type GoogleStep } from "@/lib/google/steps";
import { StepButton } from "./step-button";

interface GoogleStepsProps {
  /** What Google has allowed, by step; null before connecting. */
  allowed: Readonly<Record<GoogleStep, boolean>> | null;
  /** Google isn't set up here: every button is off. */
  off: boolean;
  connect: (step: GoogleStep) => Promise<{ error: string }>;
}

/**
 * The Google trial's four steps, each asked of Google on its own, so a step
 * IITH blocks doesn't hide the others. Before connecting, Connect Google is
 * the page's one accent button and the rest wait for it.
 */
export function GoogleSteps({ allowed, off, connect }: GoogleStepsProps) {
  return (
    <ol className="divide-y divide-border-subtle border-t border-border">
      {GOOGLE_STEPS.map((step) => (
        <li key={step} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-4">
          <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
            <h3 className="font-medium">{STEP_LABELS[step]}</h3>
            <p className="text-pretty text-text-muted">{STEP_ASKS[step]}</p>
          </div>
          {allowed?.[step] ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-ok">
              <CheckIcon className="shrink-0" />
              Allowed
            </span>
          ) : (
            <StepButton
              step={step}
              label={step === "connect" ? "Connect Google" : "Allow"}
              primary={step === "connect" && allowed === null}
              off={off}
              waitingFor={allowed === null && step !== "connect" ? "Connect first" : null}
              connect={connect}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
