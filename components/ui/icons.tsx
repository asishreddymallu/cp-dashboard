import { useId } from "react";

interface IconProps {
  className?: string;
}

interface CheckIconProps extends IconProps {
  /**
   * Wipe the check in from the left, as if drawn. The wipe is a sliding mask
   * (transform only) and runs only when the user allows motion.
   */
  reveal?: boolean;
}

/** A check mark. Decorative: the words beside it carry the meaning. */
export function CheckIcon({ className, reveal = false }: CheckIconProps) {
  const maskId = useId();

  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      data-icon="check"
      className={className}
    >
      {reveal ? (
        // User-space units, so the round line caps aren't clipped at the edges.
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="14" height="14">
          <rect width="14" height="14" fill="white" className="motion-safe:animate-check-reveal" />
        </mask>
      ) : null}
      <path
        d="M2.5 7.5l3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        mask={reveal ? `url(#${maskId})` : undefined}
      />
    </svg>
  );
}

/** A warning triangle. Decorative: the words beside it carry the meaning. */
export function WarnIcon({ className }: IconProps) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      data-icon="warn"
      className={className}
    >
      <path
        d="M7 1.75 12.75 12H1.25Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M7 5.25v3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="7" cy="10.1" r="0.8" fill="currentColor" />
    </svg>
  );
}

/** A cross. Decorative: the words beside it carry the meaning. */
export function CrossIcon({ className }: IconProps) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      data-icon="cross"
      className={className}
    >
      <path
        d="M3 3l8 8M11 3l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
