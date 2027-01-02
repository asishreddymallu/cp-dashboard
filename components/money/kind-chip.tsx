import { KIND_NAMES, KINDS, type Kind } from "@/lib/money/model";

/**
 * Need / Want / Father (docs/DESIGN.md "Kind chip"): always the word, with
 * colour as a second cue. Need in `warn` yellow (the old Ledger's Need),
 * Want in `course-violet`, Father neutral.
 */
const CHIP: Readonly<Record<Kind, string>> = {
  need: "border-warn/70 text-warn",
  want: "border-course-violet/70 text-course-violet",
  father: "border-border-strong text-text-soft",
};

export function KindChip({ kind }: { kind: Kind }) {
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-chip border px-2 text-xs font-semibold ${CHIP[kind]}`}>{KIND_NAMES[kind]}</span>;
}

/** The pressed look of each kind's toggle, matching its chip. */
const PRESSED: Readonly<Record<Kind, string>> = {
  need: "aria-pressed:border-warn aria-pressed:text-warn",
  want: "aria-pressed:border-course-violet aria-pressed:text-course-violet",
  father: "aria-pressed:border-text-soft aria-pressed:text-text",
};

interface KindSwitchProps {
  value: Kind | null;
  onChange: (kind: Kind) => void;
  /** "Kind for all" or "Kind for canteen": what the group is, for screen readers. */
  label: string;
  /** 36 px toggles, or 28 px in a preview row. */
  size?: "normal" | "small";
  id?: string;
}

/** Need / Want / Father as three toggles; with focus in the group, N, W or F picks one. */
export function KindSwitch({ value, onChange, label, size = "normal", id }: KindSwitchProps) {
  const height = size === "small" ? "h-7 px-2 text-xs" : "h-9 px-3";
  return (
    <div
      id={id}
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        const picked = KINDS.find((kind) => KIND_NAMES[kind][0]?.toLowerCase() === event.key.toLowerCase());
        if (!picked || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        onChange(picked);
        event.currentTarget.querySelector<HTMLButtonElement>(`[data-kind="${picked}"]`)?.focus();
      }}
      className="flex gap-1"
    >
      {KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          data-kind={kind}
          aria-pressed={value === kind}
          aria-keyshortcuts={KIND_NAMES[kind][0]}
          onClick={() => onChange(kind)}
          className={`${height} rounded-control border border-border-strong font-medium text-text-muted hover:bg-surface-hover aria-pressed:bg-surface-active ${PRESSED[kind]}`}
        >
          {KIND_NAMES[kind]}
        </button>
      ))}
    </div>
  );
}
