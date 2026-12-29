import type { Ref } from "react";
import { FADE, GONE, SHOWN } from "@/components/ui/crossfade";
import { SpinnerIcon } from "@/components/ui/icons";
import { VerdictChip } from "@/components/ui/verdict-chip";
import {
  barView,
  watchAnnouncement,
  type SolutionLine,
  type VerdictBarView,
  type WatchState,
} from "@/lib/workspace/verdict-watch";

interface VerdictBarProps {
  /** The problem's watch; null before the first Submit. */
  watch: WatchState | null;
  onCheckAgain: () => void;
  /** Sends an Accepted's code to GitHub again. */
  onRetrySave?: () => void;
  /** Given each new link as it appears: the workspace focuses one when the browser blocked the submit tab. */
  linkRef?: Ref<HTMLAnchorElement>;
}

/**
 * The verdict bar under the tests (docs/design/workspace.mockup.html): from
 * the press of Submit it waits on the accent bar, follows the queue and the
 * tests, then shows the verdict with its time, memory and a link to the
 * submission. On Accepted it says where the code went: GitHub, and off the
 * upsolve queue. Its live region is always there, so the first step is heard.
 */
export function VerdictBar({ watch, onCheckAgain, onRetrySave, linkRef }: VerdictBarProps) {
  return (
    <div className="relative">
      <p role="status" className="sr-only">
        {watch ? watchAnnouncement(watch) : ""}
      </p>
      {watch ? (
        <BarContent
          view={barView(watch)}
          press={watch.pressedAt}
          onCheckAgain={onCheckAgain}
          onRetrySave={onRetrySave}
          linkRef={linkRef}
        />
      ) : null}
    </div>
  );
}

interface BarContentProps {
  view: VerdictBarView;
  /** The press of Submit, so each Submit's link is a new one. */
  press: number;
  onCheckAgain: () => void;
  onRetrySave?: () => void;
  linkRef?: Ref<HTMLAnchorElement>;
}

/** States overlap rather than swap (craft rules): text that changes blurs in, and the accent bar fades. */
function BarContent({ view, press, onCheckAgain, onRetrySave, linkRef }: BarContentProps) {
  const pending = view.tone === "pending";
  return (
    <div className="relative origin-bottom border-t border-border-subtle bg-surface motion-safe:animate-bar-in">
      <div aria-hidden="true" className={`absolute inset-0 bg-accent-bg ${FADE} ${pending ? SHOWN : GONE}`} />
      <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        {/* The spinner and the verdict share one cell: one fades out as the other fades in. */}
        <span className="grid items-center">
          <span
            aria-hidden={!pending || undefined}
            className={`col-start-1 row-start-1 flex items-center gap-2 font-semibold whitespace-nowrap text-accent ${FADE} ${pending ? SHOWN : GONE}`}
          >
            <SpinnerIcon className="size-4.5 shrink-0" />
            <span key={view.progress} className="motion-safe:animate-text-in">
              {view.progress}
            </span>
          </span>
          {view.tone === "pending" ? null : (
            <span className="col-start-1 row-start-1 motion-safe:animate-text-in">
              <VerdictChip verdict={view.tone} label={view.title} celebrate={view.tone === "ok"} />
            </span>
          )}
        </span>
        {view.stats ? (
          <span key={view.stats} className="font-mono text-meta text-text-muted motion-safe:animate-text-in">
            {view.stats}
          </span>
        ) : null}
        {view.detail ? (
          <span key={view.detail} className="text-meta text-text-muted motion-safe:animate-text-in">
            {view.detail}
          </span>
        ) : null}
        {view.link ? (
          <a
            key={`${view.link.href} ${press}`}
            ref={linkRef}
            href={view.link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-meta whitespace-nowrap text-text-muted hover:text-accent motion-safe:animate-text-in"
          >
            {view.link.label} <span aria-hidden="true">↗</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : null}
        <span className="grow" aria-hidden="true" />
        {view.note ? (
          <span key={view.note} className="text-meta text-text-muted motion-safe:animate-text-in">
            {view.note}
          </span>
        ) : null}
        {view.solution ? <SolutionNote line={view.solution} onRetry={onRetrySave} /> : null}
        {view.checkAgain ? (
          <button type="button" onClick={onCheckAgain} className={BUTTON}>
            Check again
          </button>
        ) : null}
      </div>
    </div>
  );
}

const BUTTON =
  "h-9 rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover";

/** Where an Accepted's code goes: the mockup's promise, then the commit, or why not yet, with Retry. */
function SolutionNote({ line, onRetry }: { line: SolutionLine; onRetry?: () => void }) {
  const key = `${line.link?.href ?? ""} ${line.text ?? ""}`;
  return (
    <span key={key} className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-meta text-text-muted motion-safe:animate-text-in">
      {line.link ? (
        <a
          href={line.link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="whitespace-nowrap text-text-muted hover:text-accent"
        >
          {line.link.label} <span aria-hidden="true">↗</span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : null}
      {line.link && line.text ? <span aria-hidden="true">·</span> : null}
      {line.text ? <span>{line.text}</span> : null}
      {line.retry && onRetry ? (
        <button type="button" onClick={onRetry} className={`ml-1.5 ${BUTTON}`}>
          Retry
        </button>
      ) : null}
    </span>
  );
}
