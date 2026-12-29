"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { CrossIcon } from "@/components/ui/icons";
import { RatingChip } from "@/components/ui/rating-chip";
import type { UpsolveChange } from "@/lib/upsolve/dismiss";
import { UPSOLVE_SHOWN, UPSOLVE_WINDOW_DAYS } from "@/lib/upsolve/queue";

/** Rows settle in 30 ms apart (craft rules), at most this many steps. */
const STAGGER_MS = 30;
const STAGGER_STEPS = 10;
/** A dismissed row fades out this long before it goes: exits run shorter than entrances. */
export const LEAVE_MS = 150;
/** How long Undo stays after a dismissal. */
export const UNDO_MS = 5_000;

/** A queue row as the server words it. */
export interface UpsolveRow {
  problemId: string;
  name: string;
  rating: number | null;
  /** "3 days ago · 2 wrong attempts" */
  detail: string;
}

interface UpsolveQueueProps {
  rows: readonly UpsolveRow[];
  dismiss: (input: { problemId: string }) => Promise<UpsolveChange>;
  restore: (input: { problemId: string }) => Promise<UpsolveChange>;
}

type Notice = { kind: "dismissed"; problemId: string } | { kind: "error"; message: string } | null;

/**
 * Today's upsolve queue (the Today mockup): problems tried and not solved,
 * newest attempt first, each opening the workspace. The first seven show,
 * the rest behind "Show all". Dismiss takes a row off at once and offers
 * Undo for five seconds; a dismissal the server refuses puts the row back.
 */
export function UpsolveQueue({ rows, dismiss, restore }: UpsolveQueueProps) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusRow = useRef<string | null>(null);
  /** Dismissals the server refused before their row finished fading out. */
  const refused = useRef(new Set<string>());

  const visible = rows.filter((row) => !hidden.has(row.problemId));
  const shown = expanded ? visible : visible.slice(0, UPSOLVE_SHOWN);
  const more = visible.length - UPSOLVE_SHOWN;

  // Undo goes after UNDO_MS; Dismiss puts focus on it, so the keyboard isn't left on a row that's gone.
  const dismissed = notice?.kind === "dismissed" ? notice.problemId : null;
  useEffect(() => {
    if (dismissed === null) return;
    undoButton.current?.focus();
    const timer = setTimeout(() => setNotice(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [dismissed]);

  // After Undo, focus returns to the row that came back.
  useEffect(() => {
    const problemId = focusRow.current;
    if (problemId === null || hidden.has(problemId)) return;
    focusRow.current = null;
    list.current?.querySelector<HTMLAnchorElement>(`a[data-problem="${problemId}"]`)?.focus();
  }, [hidden]);

  function hide(problemId: string, on: boolean) {
    setHidden((current) => {
      const next = new Set(current);
      if (on) next.add(problemId);
      else next.delete(problemId);
      return next;
    });
  }

  async function onDismiss(problemId: string) {
    refused.current.delete(problemId);
    setLeaving((current) => new Set(current).add(problemId));
    setTimeout(() => {
      setLeaving((current) => {
        const next = new Set(current);
        next.delete(problemId);
        return next;
      });
      if (refused.current.delete(problemId)) return;
      hide(problemId, true);
      setNotice({ kind: "dismissed", problemId });
    }, LEAVE_MS);
    const result = await dismiss({ problemId }).catch(() => ({ ok: false as const, error: "Couldn't reach the dashboard." }));
    if (!result.ok) {
      refused.current.add(problemId);
      hide(problemId, false);
      setNotice({ kind: "error", message: result.error });
    }
  }

  async function onUndo(problemId: string) {
    focusRow.current = problemId;
    hide(problemId, false);
    setNotice(null);
    const result = await restore({ problemId }).catch(() => ({ ok: false as const, error: "Couldn't reach the dashboard." }));
    if (!result.ok) {
      hide(problemId, true);
      setNotice({ kind: "error", message: result.error });
    }
  }

  return (
    <Card
      title={
        <>
          Upsolve queue <span className="font-mono font-normal text-text-muted">{visible.length}</span>
        </>
      }
      meta="Tried, not solved yet"
    >
      {visible.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">
          Nothing to upsolve. A problem you try and don&apos;t solve waits here for {UPSOLVE_WINDOW_DAYS} days, or
          until you solve it.
        </p>
      ) : (
        <ul ref={list}>
          {shown.map((row, index) => (
            <QueueRow
              key={row.problemId}
              row={row}
              delay={index === 0 ? 0 : Math.min(index, STAGGER_STEPS) * STAGGER_MS}
              leaving={leaving.has(row.problemId)}
              onDismiss={() => void onDismiss(row.problemId)}
            />
          ))}
        </ul>
      )}
      {more > 0 ? (
        <div className="border-t border-border-subtle px-5 py-3">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className="h-9 rounded-control px-2 font-medium text-text-soft hover:bg-surface-hover hover:text-text"
          >
            {expanded ? "Show fewer" : `Show all ${visible.length}`}
          </button>
        </div>
      ) : null}
      <div role="status" className="empty:hidden">
        {notice?.kind === "dismissed" ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border-subtle px-5 py-3 text-meta text-text-muted motion-safe:animate-text-in">
            Dismissed {notice.problemId} until your next wrong attempt.
            <button
              ref={undoButton}
              type="button"
              onClick={() => void onUndo(notice.problemId)}
              className="h-9 rounded-control border border-border-strong px-3 text-sm font-medium text-text hover:bg-surface-hover"
            >
              Undo
            </button>
          </p>
        ) : null}
        {notice?.kind === "error" ? (
          <p className="flex items-start gap-2 border-t border-border-subtle px-5 py-3 text-meta text-bad">
            <CrossIcon className="mt-0.5 shrink-0" />
            {notice.message}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

interface QueueRowProps {
  row: UpsolveRow;
  /** Its entrance waits this long, so the rows settle one after another. */
  delay: number;
  leaving: boolean;
  onDismiss: () => void;
}

/** One problem: id, name and when it was tried, its rating, then Solve and Dismiss. */
function QueueRow({ row, delay, leaving, onDismiss }: QueueRowProps) {
  const motion = leaving
    ? "opacity-0 scale-[0.97] motion-safe:transition-[opacity,scale] motion-safe:duration-150 motion-safe:ease-in"
    : "motion-safe:animate-chip-in";
  return (
    <li
      style={delay === 0 ? undefined : { animationDelay: `${delay}ms` }}
      className={`flex items-center gap-3 border-b border-border-subtle px-5 py-3.5 last:border-b-0 hover:bg-surface-hover sm:gap-3.5 ${motion}`}
    >
      <span className="w-19 shrink-0 font-mono whitespace-nowrap text-text-muted">{row.problemId}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{row.name}</span>
          {row.rating === null ? null : (
            <span className="shrink-0 sm:hidden">
              <RatingChip rating={row.rating} />
            </span>
          )}
        </span>
        <span className="text-meta text-text-muted">{row.detail}</span>
      </div>
      {row.rating === null ? null : (
        <span className="hidden shrink-0 sm:block">
          <RatingChip rating={row.rating} />
        </span>
      )}
      <Link
        href={`/problems/${row.problemId}`}
        data-problem={row.problemId}
        className="inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3.5 font-medium whitespace-nowrap hover:bg-surface-hover"
      >
        Solve<span className="sr-only"> {row.problemId}</span>
      </Link>
      <button
        type="button"
        onClick={onDismiss}
        disabled={leaving}
        aria-label={`Dismiss ${row.problemId} from the upsolve queue`}
        className="grid size-9 shrink-0 place-items-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
      >
        <CrossIcon />
      </button>
    </li>
  );
}
