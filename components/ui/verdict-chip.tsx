import { CheckIcon, CrossIcon } from "./icons";

export type Verdict = "ok" | "bad";

interface VerdictChipProps {
  verdict: Verdict;
  /** The words that carry the meaning, e.g. "Sample 1 passed" or "Wrong answer". */
  label: string;
  /** Run time in milliseconds, shown muted after the words. */
  timeMs?: number;
  /**
   * Play the success moment: the chip settles in, then the check wipes in.
   * Only for "ok", and only when the user allows motion.
   */
  celebrate?: boolean;
}

const VERDICT_CLASSES: Record<Verdict, string> = {
  ok: "border-ok-border text-ok",
  bad: "border-bad-border text-bad",
};

/** A verdict as icon plus words in its colour, never colour alone. */
export function VerdictChip({ verdict, label, timeMs, celebrate = false }: VerdictChipProps) {
  const celebrating = celebrate && verdict === "ok";
  const className = [
    "inline-flex items-center gap-2 rounded-control border px-3 py-1.5 font-semibold",
    VERDICT_CLASSES[verdict],
    celebrating ? "motion-safe:animate-chip-in" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={className}>
      {verdict === "ok" ? (
        <CheckIcon reveal={celebrating} className="shrink-0" />
      ) : (
        <CrossIcon className="shrink-0" />
      )}
      {label}
      {timeMs === undefined ? null : (
        <>
          {" "}
          <span className="font-mono font-normal text-text-muted">{timeMs} ms</span>
        </>
      )}
    </span>
  );
}
