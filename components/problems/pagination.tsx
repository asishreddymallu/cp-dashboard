import Link from "next/link";
import { hrefFor, type BrowseView } from "@/lib/problems/filters";

const BUTTON =
  "inline-flex h-9 items-center rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.97]";
const OFF = "inline-flex h-9 items-center rounded-control border border-border-subtle px-3 text-sm whitespace-nowrap text-text-muted";

/** Previous and Next, and where you are: every page is an address of its own, so it can be bookmarked. */
export function Pagination({ view, page, pages }: { view: BrowseView; page: number; pages: number }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-border-subtle px-5 py-3">
      {page > 1 ? (
        <Link href={hrefFor(view, page - 1)} rel="prev" className={BUTTON}>
          Previous
        </Link>
      ) : (
        <span aria-disabled="true" className={OFF}>
          Previous
        </span>
      )}
      <span className="text-meta text-text-muted">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link href={hrefFor(view, page + 1)} rel="next" className={BUTTON}>
          Next
        </Link>
      ) : (
        <span aria-disabled="true" className={OFF}>
          Next
        </span>
      )}
    </nav>
  );
}
