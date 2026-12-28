import Link from "next/link";
import { CrossIcon } from "@/components/ui/icons";

const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";
const CODE_LINES = ["w-48", "w-64", "w-40", "w-72", "w-56", "w-32"] as const;
const STATEMENT_LINES = ["w-full", "w-11/12", "w-full", "w-3/4", "w-5/6", "w-2/3"] as const;

/** Holds the editor's place, toolbar and all, while its code loads. */
export function EditorSkeleton() {
  return (
    <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-13 shrink-0 items-center gap-3 border-b border-border px-4">
        <span className={`h-7 w-28 ${BAR}`} />
        <span className={`h-3.5 w-32 ${BAR}`} />
      </div>
      <div className="flex flex-1 flex-col gap-3 bg-bg-editor px-4 py-5">
        {CODE_LINES.map((width) => (
          <span key={width} className={`h-3.5 ${width} ${BAR}`} />
        ))}
      </div>
    </div>
  );
}

/** The workspace's frame while the problem loads: top bar, statement and editor, laid out as they will be. */
export function WorkspaceSkeleton() {
  return (
    <div className="flex min-h-svh flex-col lg:h-svh">
      <div
        aria-hidden="true"
        className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border px-4 py-3.5 md:px-6"
      >
        <span className={`size-9 shrink-0 ${BAR}`} />
        <span className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
          <span className={`h-4 w-56 max-w-full ${BAR}`} />
          <span className={`h-3 w-40 max-w-full ${BAR}`} />
        </span>
        <span className={`h-9 w-44 ${BAR}`} />
        <span className={`h-10 w-40 ${BAR}`} />
        <span className={`h-10 w-20 sm:w-40 ${BAR}`} />
      </div>
      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        <div
          aria-hidden="true"
          className="flex flex-col gap-3 border-b border-border px-5 py-6 md:px-7 lg:w-2/5 lg:max-w-150 lg:border-r lg:border-b-0"
        >
          <span className={`mb-1 h-3 w-24 ${BAR}`} />
          {STATEMENT_LINES.map((width, index) => (
            <span key={index} className={`h-3.5 ${width} ${BAR}`} />
          ))}
        </div>
        <div className="flex h-[70svh] min-w-0 flex-col lg:h-auto lg:flex-1">
          <EditorSkeleton />
        </div>
      </div>
      <p role="status" className="sr-only">
        Opening the problem…
      </p>
    </div>
  );
}

interface WorkspaceUnavailableProps {
  problemId: string;
  /** Why the problem couldn't be read, as the loader put it. */
  error: string;
}

/** When the problem's rows can't be read: why, and the way back. */
export function WorkspaceUnavailable({ problemId, error }: WorkspaceUnavailableProps) {
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-5 py-10">
      <h1 className="text-xl font-semibold">Couldn&apos;t open {problemId}</h1>
      <p className="flex items-start gap-2 text-bad">
        <CrossIcon className="mt-0.75 shrink-0" />
        {error}
      </p>
      <p className="text-text-muted">Reload the page to try again.</p>
      <Link
        href="/problems"
        className="inline-flex h-10 w-fit items-center rounded-control border border-border-strong px-4 font-medium hover:bg-surface-hover"
      >
        Back to Problems
      </Link>
    </main>
  );
}
