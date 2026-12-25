import type { ReactNode } from "react";

interface StatTileProps {
  label: string;
  /** The figure. Pass an element to colour it, e.g. a rating in its rank colour. */
  value: ReactNode;
}

/** A labelled figure for a page header: muted label over a mono value. */
export function StatTile({ label, value }: StatTileProps) {
  return (
    <dl className="flex min-w-28 flex-col gap-0.5 rounded-button border border-border px-4 py-2.5">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="font-mono text-xl font-semibold">{value}</dd>
    </dl>
  );
}
