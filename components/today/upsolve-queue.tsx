"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { CrossIcon } from "@/components/ui/icons";
import { RatingChip } from "@/components/ui/rating-chip";
import type { UpsolveChange } from "@/lib/upsolve/dismiss";
import { UPSOLVE_SHOWN, UPSOLVE_WINDOW_DAYS } from "@/lib/upsolve/queue";

/** Rows settle in 30 ms apart (craft rules), at most this many steps. */
const STAGGER_MS = 30;
const STAGGER_STEPS = 10;
/** A dismissed row, or a notice, fades out this long: exits run shorter than entrances. */
export const LEAVE_MS = 150;
/** How long Undo stays after a dismissal. */
export const UNDO_MS = 5_000;
const UNREACHABLE: UpsolveChange = { ok: false, error: "Couldn't reach the dashboard." };
/** A notice on its way out: it fades and blurs a little (craft rules). */
const NOTICE_GONE = "opacity-0 blur-[2px] motion-safe:transition-[opacity,filter] motion-safe:duration-150 motion-safe:ease-in";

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

/** The line under the list: Undo after a dismissal (until `until`, epoch ms), or why a change failed. */
type NoticeBody = { kind: "dismissed"; problemId: string; until: number } | { kind: "error"; message: string };
type Notice = (NoticeBody & { id: number }) | null;

/** Where focus goes once the rows have settled: a row's Solve link, or its Dismiss button. */
interface FocusRequest {
  problemId: string;
  target: "solve" | "dismiss";
}

/**
 * The rows to keep hidden when fresh rows arrive from the server: they know
 * every finished dismissal, so only one still under way (`busy`) or open to
 * Undo stays hidden, and a problem the server lists again shows again.
 */
export function stillHidden(
  hidden: ReadonlySet<string>,
  busy: ReadonlySet<string>,
  undoable: string | null,
): ReadonlySet<string> {
  return new Set([...hidden].filter((id) => busy.has(id) || id === undoable));
}

function toggled(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Today's upsolve queue (the Today mockup): problems tried and not solved,
 * newest attempt first, each opening the workspace. The first seven show,
 * the rest behind "Show all". Dismiss takes a row off at once and offers
 * Undo for five seconds; a dismissal the server refuses puts the row back.
 * Rows that come back from the server (a new wrong attempt after a
 * dismissal) show again, since only dismissals still under way stay hidden.
 */
export function UpsolveQueue({ rows, dismiss, restore }: UpsolveQueueProps) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  /** Dismissals and Undos the server hasn't answered yet. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  /** The notice fading out, by id. */
  const [closing, setClosing] = useState<number | null>(null);
  const [seenRows, setSeenRows] = useState(rows);
  const undoButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusRequest = useRef<FocusRequest | null>(null);
  /** The Undo that got focus already: coming back to the page doesn't move focus again. */
  const focusedUndo = useRef<number | null>(null);
  /** Dismissals the server refused before their row finished fading out. */
  const refused = useRef(new Set<string>());
  const noticeIds = useRef(0);

  // Fresh rows from the server (a refresh, or coming back to the page) settle what's hidden.
  if (rows !== seenRows) {
    setSeenRows(rows);
    setHidden(stillHidden(hidden, busy, notice?.kind === "dismissed" ? notice.problemId : null));
  }

  const visible = rows.filter((row) => !hidden.has(row.problemId));
  const shown = expanded ? visible : visible.slice(0, UPSOLVE_SHOWN);
  const more = visible.length - UPSOLVE_SHOWN;

  function showNotice(next: NoticeBody) {
    noticeIds.current += 1;
    setNotice({ ...next, id: noticeIds.current });
  }

  /** Fades the notice out, then removes it, unless another has replaced it since. */
  function closeNotice(id: number) {
    setClosing(id);
    setTimeout(() => {
      setNotice((current) => (current?.id === id ? null : current));
      setClosing((current) => (current === id ? null : current));
    }, LEAVE_MS);
  }

  // Undo goes at its time. Dismiss puts focus on it once, so the keyboard isn't left on a row that's gone.
  const undo = notice?.kind === "dismissed" ? notice : null;
  const undoId = undo?.id ?? null;
  const undoUntil = undo?.until ?? null;
  const closeLater = useEffectEvent((id: number) => closeNotice(id));
  useEffect(() => {
    if (undoId === null || undoUntil === null) return;
    if (focusedUndo.current !== undoId) {
      focusedUndo.current = undoId;
      undoButton.current?.focus();
    }
    const timer = setTimeout(() => closeLater(undoId), Math.max(0, undoUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [undoId, undoUntil]);

  // Focus moves once the row it's for is back on the list.
  useEffect(() => {
    const request = focusRequest.current;
    if (request === null || hidden.has(request.problemId)) return;
    const element = list.current?.querySelector<HTMLElement>(`[data-${request.target}="${request.problemId}"]`);
    if (!element) return;
    focusRequest.current = null;
    element.focus();
  }, [hidden, leaving, notice]);

  async function onDismiss(problemId: string) {
    if (leaving.has(problemId) || busy.has(problemId)) return;
    refused.current.delete(problemId);
    setBusy((current) => toggled(current, problemId, true));
    setLeaving((current) => toggled(current, problemId, true));
    setTimeout(() => {
      setLeaving((current) => toggled(current, problemId, false));
      if (refused.current.delete(problemId)) return;
      setHidden((current) => toggled(current, problemId, true));
      showNotice({ kind: "dismissed", problemId, until: Date.now() + UNDO_MS });
    }, LEAVE_MS);
    const result = await dismiss({ problemId }).catch(() => UNREACHABLE);
    setBusy((current) => toggled(current, problemId, false));
    if (!result.ok) {
      refused.current.add(problemId);
      setHidden((current) => toggled(current, problemId, false));
      focusRequest.current = { problemId, target: "dismiss" };
      showNotice({ kind: "error", message: result.error });
    }
  }

  async function onUndo(problemId: string, noticeId: number) {
    focusRequest.current = { problemId, target: "solve" };
    setBusy((current) => toggled(current, problemId, true));
    setHidden((current) => toggled(current, problemId, false));
    closeNotice(noticeId);
    const result = await restore({ problemId }).catch(() => UNREACHABLE);
    setBusy((current) => toggled(current, problemId, false));
    if (!result.ok) {
      focusRequest.current = null;
      setHidden((current) => toggled(current, problemId, true));
      showNotice({ kind: "error", message: result.error });
    }
  }

  const noticeMotion = notice !== null && closing === notice.id ? NOTICE_GONE : "motion-safe:animate-text-in";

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
          {/* -ml-2 puts the label's text on the card's edge, under the ids (craft rules: shared edges). */}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className="-ml-2 h-9 rounded-control px-2 font-medium text-text-soft hover:bg-surface-hover hover:text-text"
          >
            {expanded ? "Show fewer" : `Show all ${visible.length}`}
          </button>
        </div>
      ) : null}
      {/* Always in the page, even when empty, so a screen reader hears what's put in it. */}
      <div role="status">
        {notice?.kind === "dismissed" ? (
          <p
            key={notice.id}
            className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border-subtle px-5 py-3 text-meta text-text-muted ${noticeMotion}`}
          >
            Dismissed {notice.problemId} until your next wrong attempt.
            <button
              ref={undoButton}
              type="button"
              onClick={() => void onUndo(notice.problemId, notice.id)}
              className="h-9 rounded-control border border-border-strong px-3 text-sm font-medium text-text hover:bg-surface-hover"
            >
              Undo
            </button>
          </p>
        ) : null}
        {notice?.kind === "error" ? (
          <p
            key={notice.id}
            className={`flex items-start gap-2 border-t border-border-subtle px-5 py-3 text-meta text-bad ${noticeMotion}`}
          >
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
      {/* A link styled as a secondary button gives a little when pressed, as buttons do (craft rules). */}
      <Link
        href={`/problems/${row.problemId}`}
        data-solve={row.problemId}
        className="inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3.5 font-medium whitespace-nowrap hover:bg-surface-hover motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.97]"
      >
        Solve<span className="sr-only"> {row.problemId}</span>
      </Link>
      {/* aria-disabled, not disabled, while the row leaves: disabling a focused button drops focus to the page. */}
      <button
        type="button"
        onClick={() => {
          if (!leaving) onDismiss();
        }}
        aria-disabled={leaving || undefined}
        data-dismiss={row.problemId}
        aria-label={`Dismiss ${row.problemId} from the upsolve queue`}
        className="grid size-9 shrink-0 place-items-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
      >
        <CrossIcon />
      </button>
    </li>
  );
}
