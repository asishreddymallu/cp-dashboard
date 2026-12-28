import { SpinnerIcon } from "@/components/ui/icons";
import { VerdictChip } from "@/components/ui/verdict-chip";
import { barView, watchAnnouncement, type VerdictBarView, type WatchState } from "@/lib/workspace/verdict-watch";

interface VerdictBarProps {
  /** The problem's watch; null before the first Submit. */
  watch: WatchState | null;
  onCheckAgain: () => void;
}

/**
 * The verdict bar under the tests (docs/design/workspace.mockup.html): from
 * the press of Submit it waits on the accent bar, follows the queue and the
 * tests, then shows the verdict with its time, memory and a link to the
 * submission. Its live region is always there, so the first step is heard.
 */
export function VerdictBar({ watch, onCheckAgain }: VerdictBarProps) {
  return (
    <div className="relative">
      <p role="status" className="sr-only">
        {watch ? watchAnnouncement(watch) : ""}
      </p>
      {watch ? <BarContent view={barView(watch)} onCheckAgain={onCheckAgain} /> : null}
    </div>
  );
}

function BarContent({ view, onCheckAgain }: { view: VerdictBarView; onCheckAgain: () => void }) {
  const pending = view.tone === "pending";
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border-subtle px-4 py-3 motion-safe:animate-bar-in ${
        pending ? "bg-accent-bg" : "bg-surface"
      }`}
    >
      {view.tone === "pending" ? (
        <span className="flex items-center gap-2 font-semibold whitespace-nowrap text-accent">
          <SpinnerIcon className="size-4.5 shrink-0" />
          {view.title}
        </span>
      ) : (
        <VerdictChip verdict={view.tone} label={view.title} celebrate={view.tone === "ok"} />
      )}
      {view.stats ? <span className="font-mono text-meta text-text-muted">{view.stats}</span> : null}
      {view.detail ? <span className="text-meta text-text-muted">{view.detail}</span> : null}
      {view.link ? (
        <a
          href={view.link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-meta whitespace-nowrap text-text-muted hover:text-accent"
        >
          {view.link.label} <span aria-hidden="true">↗</span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : null}
      <span className="grow" aria-hidden="true" />
      {view.note ? <span className="text-meta text-text-muted">{view.note}</span> : null}
      {view.checkAgain ? (
        <button
          type="button"
          onClick={onCheckAgain}
          className="h-9 rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover"
        >
          Check again
        </button>
      ) : null}
    </div>
  );
}
