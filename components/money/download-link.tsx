import type { ReactNode } from "react";
import { SECONDARY_BUTTON } from "@/components/ui/controls";

/**
 * A download of your money as an Excel file (docs/MONEY.md): a plain link,
 * so the browser saves the .xlsx the route sends. `query` is "month=2027-01",
 * "year=2027" or "all=1".
 */
export function DownloadLink({ query, children }: { query: string; children: ReactNode }) {
  return (
    <a href={`/api/money/export?${query}`} download className={SECONDARY_BUTTON}>
      {children}
    </a>
  );
}
