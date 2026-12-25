import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  /** Muted line above the title, e.g. today's date. */
  meta?: ReactNode;
  /** Right-hand side of the header, e.g. stat tiles. */
  aside?: ReactNode;
}

/** The page title block from the Today mockup. Wraps on narrow screens. */
export function PageHeader({ title, meta, aside }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        {meta ? <p className="text-text-muted">{meta}</p> : null}
        <h1 className="text-3xl font-semibold tracking-[-0.01em]">{title}</h1>
      </div>
      {aside ? <div className="flex flex-wrap gap-3">{aside}</div> : null}
    </header>
  );
}
