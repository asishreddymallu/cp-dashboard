import type { ReactNode } from "react";
import { TOOLTIP_CLASSES } from "./chart-style";

/**
 * A chart tooltip's card, inside a live region that stays even while it's
 * empty, as Recharts' own tooltip does: what the pointer or the arrow keys
 * reach is read out. The card's frame shows only while it has something in it.
 */
export function TooltipCard({ children }: { children?: ReactNode }) {
  return (
    <div role="status" aria-live="assertive" className={children ? TOOLTIP_CLASSES : undefined}>
      {children}
    </div>
  );
}
