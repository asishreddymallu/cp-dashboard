import { VerdictChip } from "@/components/ui/verdict-chip";
import { submissionUrl } from "@/lib/codeforces/problem-id";
import { formatIstDateTime } from "@/lib/date";
import { submissionVerdict } from "@/lib/workspace/format";
import type { WorkspaceSubmission } from "@/lib/workspace/load";

interface SubmissionsListProps {
  problemId: string;
  submissions: readonly WorkspaceSubmission[];
}

/**
 * Your Codeforces submissions to the problem, newest first: the synced ones,
 * and those the verdict watch saved. Each time links to its submission.
 */
export function SubmissionsList({ problemId, submissions }: SubmissionsListProps) {
  if (submissions.length === 0) {
    return (
      <p className="text-text-muted">
        No submissions to this problem yet. Submit from here and the verdict shows below the tests; ones made on
        Codeforces itself arrive with the next sync.
      </p>
    );
  }

  return (
    <ul aria-label="Your submissions" className="flex flex-col">
      {submissions.map((submission) => {
        const { tone, label } = submissionVerdict(submission.verdict, submission.passedTestCount);
        const when = formatIstDateTime(Date.parse(submission.submittedAt));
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
            <a
              href={submissionUrl(problemId, submission.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-meta whitespace-nowrap text-text-muted hover:text-accent sm:ml-auto"
            >
              <time dateTime={submission.submittedAt}>{when}</time>
              <span aria-hidden="true"> ↗</span>
              <span className="sr-only">, submission {submission.id} on Codeforces (opens in a new tab)</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
