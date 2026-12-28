import { VerdictChip } from "@/components/ui/verdict-chip";
import { formatIstDateTime } from "@/lib/date";
import { submissionVerdict } from "@/lib/workspace/format";
import type { WorkspaceSubmission } from "@/lib/workspace/load";

/** Your Codeforces submissions to the problem, newest first, as the sync stored them. */
export function SubmissionsList({ submissions }: { submissions: readonly WorkspaceSubmission[] }) {
  if (submissions.length === 0) {
    return (
      <p className="text-text-muted">
        No submissions to this problem yet. After you submit on Codeforces, the next sync brings them here.
      </p>
    );
  }

  return (
    <ul aria-label="Your submissions" className="flex flex-col">
      {submissions.map((submission) => {
        const { tone, label } = submissionVerdict(submission.verdict, submission.passedTestCount);
        return (
          <li
            key={submission.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border-subtle py-2.5 first:pt-0 last:border-b-0 last:pb-0"
          >
            <VerdictChip verdict={tone} label={label} timeMs={submission.timeMs ?? undefined} />
            <span className="text-meta text-text-muted">{submission.language}</span>
            {submission.memoryKb === null ? null : (
              <span className="font-mono text-meta text-text-muted">{submission.memoryKb} KB</span>
            )}
            <time dateTime={submission.submittedAt} className="text-meta text-text-muted sm:ml-auto">
              {formatIstDateTime(Date.parse(submission.submittedAt))}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
