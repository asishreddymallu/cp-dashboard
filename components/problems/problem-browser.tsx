import Link from "next/link";
import { LoadError } from "@/components/contests/contest-list";
import { Card } from "@/components/ui/card";
import { ALL_PROBLEMS_HREF, hrefFor, sortLinks, type BrowseView } from "@/lib/problems/filters";
import { describeFilters, describeRange, formatCount } from "@/lib/problems/format";
import type { BrowseLoad, TagOption } from "@/lib/problems/load";
import { BrowserFilters } from "./browser-filters";
import { Pagination } from "./pagination";
import { ProblemRows } from "./problem-rows";

const TEXT_LINK = "-mx-2 inline-flex h-9 items-center rounded-control px-2 font-medium text-text-soft hover:bg-surface-hover hover:text-text";
const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";

interface ProblemBrowserProps {
  view: BrowseView;
  load: BrowseLoad;
  /** Null when the tags couldn't be read. */
  tags: readonly TagOption[] | null;
}

/** All of the problemset, a page at a time: filters, the sort, the list, the pages. */
export function ProblemBrowser({ view, load, tags }: ProblemBrowserProps) {
  const total = load.ok ? load.data.total : null;
  return (
    <Card
      title="All problems"
      meta={total === null ? undefined : `${formatCount(total)} ${total === 1 ? "problem" : "problems"}`}
    >
      <BrowserFilters view={view} tags={tags} />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-border-subtle px-5 py-2">
        <ViewNote view={view} />
        <SortLinks view={view} />
      </div>
      {!load.ok ? (
        <LoadError error={load.error} />
      ) : load.data.rows.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">
          No problems match these filters.{" "}
          <Link href={ALL_PROBLEMS_HREF} className="font-medium text-text underline underline-offset-2">
            Clear filters
          </Link>
        </p>
      ) : (
        <>
          <ProblemRows rows={load.data.rows} />
          <Pagination view={view} page={load.data.page} pages={load.data.pages} />
        </>
      )}
    </Card>
  );
}

/** What's being shown, and the way out of it: Clear filters shows the whole problemset. */
function ViewNote({ view }: { view: BrowseView }) {
  const { filters } = view;
  if (view.mode === "all") {
    return (
      <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-muted">
        Showing the whole problemset.
        <Link href="/problems" className={TEXT_LINK}>
          Back to my level
        </Link>
      </p>
    );
  }
  const range = describeRange(filters.min, filters.max);
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-muted">
      {view.mode === "mine"
        ? `Showing unsolved problems${range === null ? "" : ` near your level (${range})`}.`
        : describeFilters(filters)}
      <Link href={ALL_PROBLEMS_HREF} className={TEXT_LINK}>
        Clear filters
      </Link>
    </p>
  );
}

/** Sort by rating, newest round or most solved: links, so the filters stay. Clicking the one in use turns it around. */
function SortLinks({ view }: { view: BrowseView }) {
  return (
    <nav aria-label="Sort" className="flex items-center gap-1 text-sm">
      <span className="mr-1 text-meta text-text-muted">Sort</span>
      {sortLinks(view.filters.sort).map((link) => (
        <Link
          key={link.label}
          // Explicit, so sorting your level's defaults doesn't lose them.
          href={hrefFor({ filters: { ...view.filters, sort: link.sort, page: 1 }, mode: view.mode === "mine" ? "custom" : view.mode })}
          aria-current={link.active ? "true" : undefined}
          className={`inline-flex h-9 items-center rounded-control px-2.5 hover:bg-surface-hover ${link.active ? "bg-surface-active font-medium text-text" : "text-text-muted hover:text-text"}`}
        >
          {link.label}
          {link.direction ? (
            <>
              <span aria-hidden="true" className="ml-1">
                {link.direction === "ascending" ? "↑" : "↓"}
              </span>
              <span className="sr-only"> ({link.direction})</span>
            </>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

/** Holds the card's place while the problems load (Doherty: never a blank page). */
export function BrowserSkeleton() {
  return (
    <Card title="All problems">
      <div aria-hidden="true" className="flex flex-col">
        {["w-48", "w-64", "w-40", "w-56", "w-44"].map((width) => (
          <div key={width} className="flex items-center gap-3.5 border-b border-border-subtle px-5 py-3.5 last:border-b-0">
            <span className={`h-3.5 w-14 ${BAR}`} />
            <span className="flex flex-1 flex-col gap-2">
              <span className={`h-3.5 ${width} ${BAR}`} />
              <span className={`h-3 w-32 ${BAR}`} />
            </span>
            <span className={`h-6 w-14 ${BAR}`} />
          </div>
        ))}
      </div>
    </Card>
  );
}
