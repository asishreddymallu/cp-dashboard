"use client";

import type { ReactNode } from "react";
import { OPEN_QUICK_ADD } from "@/lib/planner/quick-add-state";

/** Opens quick add, mounted once in the app layout, as q does. */
export function QuickAddButton({ className, children }: { className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-keyshortcuts="q"
      onClick={() => window.dispatchEvent(new Event(OPEN_QUICK_ADD))}
      className={className}
    >
      {children}
    </button>
  );
}
