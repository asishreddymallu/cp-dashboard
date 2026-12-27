import { useId, type ReactNode } from "react";

interface CardProps {
  /** Heading of the header row. The card is labelled by it. */
  title?: ReactNode;
  /** Short muted note at the right of the header row. Shown only with a title. */
  meta?: ReactNode;
  /** The body. It sets its own padding, since list rows bring theirs. */
  children: ReactNode;
}

/**
 * A bordered section with an optional header row (docs/DESIGN.md "Card"). It
 * clips its content to its corners with overflow: clip rather than hidden,
 * which would make it a scroll container and pin sticky content inside it.
 */
export function Card({ title, meta, children }: CardProps) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      className="overflow-clip rounded-card border border-border"
    >
      {title ? (
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-5 py-4">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {meta ? <span className="text-xs text-text-muted">{meta}</span> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
