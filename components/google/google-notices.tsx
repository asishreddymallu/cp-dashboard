import { CheckIcon, CrossIcon, WarnIcon } from "@/components/ui/icons";
import { noticeText, type StepNotice as Notice } from "@/lib/google/notice";
import { STEP_LABELS, type GoogleStep } from "@/lib/google/steps";

/** How a step went at Google, as the callback said: allowed, or what refused it and Google's code. */
export function StepNotice({ notice }: { notice: Notice }) {
  const label = STEP_LABELS[notice.step];
  if (notice.error === null) {
    return (
      <p role="status" className="flex items-start gap-2 text-ok">
        <CheckIcon reveal className="mt-0.75 shrink-0" />
        {label}: allowed.
      </p>
    );
  }
  return (
    <div role="alert" className="flex items-start gap-2 text-bad">
      <CrossIcon className="mt-0.75 shrink-0" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-pretty">
          {label}: {noticeText(notice.error)}
        </p>
        <p className="font-mono text-xs break-words text-text-soft">
          {notice.error}
          {notice.detail ? ` · ${notice.detail}` : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * A step sent to Google that hasn't come back. When IITH blocks an app,
 * Google may stop on its own error page instead of answering Kernel, so
 * that page is the answer.
 */
export function PendingNotice({ step }: { step: GoogleStep }) {
  return (
    <p role="status" className="flex items-start gap-2 text-pretty">
      <WarnIcon className="mt-0.75 shrink-0 text-warn" />
      Waiting for Google&apos;s answer on {STEP_LABELS[step]}. If Google showed an error page instead, such as “Access
      blocked … Error 400: admin_policy_enforced”, that&apos;s the answer: IITH blocks this step. If you came back
      without answering, press its button again.
    </p>
  );
}
