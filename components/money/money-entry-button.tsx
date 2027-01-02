"use client";

import type { ReactNode } from "react";
import { OPEN_MONEY_ENTRY, type EntryMode } from "@/lib/money/entry";

/** Opens quick entry, mounted once in the app layout, as m does. `mode` picks its tab. */
export function MoneyEntryButton({ className, children, mode }: { className: string; children: ReactNode; mode?: EntryMode }) {
  return (
    <button
      type="button"
      aria-keyshortcuts="m"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_MONEY_ENTRY, { detail: mode }))}
      className={className}
    >
      {children}
    </button>
  );
}
