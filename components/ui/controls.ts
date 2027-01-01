/** Kernel's form controls and buttons, as the problem browser draws them (docs/DESIGN.md). */

export const CONTROL =
  "h-10 w-full min-w-0 rounded-control border border-border-strong bg-surface px-3 text-text placeholder:text-text-muted";

/** The page's one accent button (Von Restorff: the main action only). */
export const PRIMARY_BUTTON =
  "inline-flex h-10 items-center justify-center rounded-button bg-accent px-5 font-semibold whitespace-nowrap text-accent-ink aria-disabled:cursor-wait aria-disabled:opacity-70";

export const SECONDARY_BUTTON =
  "inline-flex h-10 items-center justify-center rounded-button border border-border-strong px-5 font-medium whitespace-nowrap text-text hover:bg-surface-hover";

/** A row's own action: 36 px tall, as the picks card's Skip. */
export const SMALL_BUTTON =
  "inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3.5 font-medium whitespace-nowrap hover:bg-surface-hover aria-disabled:cursor-wait aria-disabled:text-text-muted";

/** A row's icon-only action, 36 px square (name it with aria-label): a set's Delete. */
export const ICON_BUTTON =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-border-strong hover:bg-surface-hover aria-disabled:cursor-wait aria-disabled:text-text-muted";

/**
 * A button that can't be used here, as opposed to one that's busy (which
 * keeps its look, with a wait cursor): the secondary outline, muted text, no
 * fill and no hover, whatever it would be when on. 40 px, as PRIMARY_BUTTON.
 */
export const OFF_BUTTON =
  "inline-flex h-10 cursor-not-allowed items-center justify-center rounded-button border border-border-strong px-5 font-medium whitespace-nowrap text-text-muted";

/** OFF_BUTTON at SMALL_BUTTON's size: 36 px. */
export const SMALL_OFF_BUTTON =
  "inline-flex h-9 shrink-0 cursor-not-allowed items-center rounded-control border border-border-strong px-3.5 font-medium whitespace-nowrap text-text-muted";

export const FIELD_LABEL = "text-xs font-medium text-text-soft";
