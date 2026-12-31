import type { ReactNode } from "react";
import {
  RATING_LEVELS,
  ROUND_LABELS,
  ROUND_TYPES,
  STATUS_LABELS,
  STATUSES,
  type BrowseView,
} from "@/lib/problems/filters";
import { formatCount } from "@/lib/problems/format";
import type { TagOption } from "@/lib/problems/load";

const CONTROL =
  "h-10 w-full min-w-0 rounded-control border border-border-strong bg-surface px-3 text-text placeholder:text-text-muted";

interface BrowserFiltersProps {
  view: BrowseView;
  /** The tags to offer; null when they couldn't be read: tags already chosen are then carried along unseen. */
  tags: readonly TagOption[] | null;
}

/**
 * The filters, as a plain GET form: submitting it puts every field in the
 * URL, so a view is a bookmark, and nothing needs JavaScript. Fields show
 * what the page is showing now, your level's defaults included.
 */
export function BrowserFilters({ view, tags }: BrowserFiltersProps) {
  const { filters } = view;
  return (
    <form method="get" action="/problems" className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4">
      <input type="hidden" name="sort" value={filters.sort} />
      <div className="flex flex-wrap gap-3">
        <label htmlFor="browse-q" className="sr-only">
          Search by id or name
        </label>
        <input
          id="browse-q"
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder="Search by id or name"
          maxLength={60}
          className={`${CONTROL} flex-[1_1_160px]`}
        />
        <button
          type="submit"
          className="h-10 rounded-button border border-border-strong px-5 font-medium whitespace-nowrap text-text hover:bg-surface-hover motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.97]"
        >
          Apply
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field id="browse-status" label="Status">
          <select id="browse-status" name="status" defaultValue={filters.status ?? ""} className={CONTROL}>
            <option value="">Any</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="browse-round" label="Round">
          <select id="browse-round" name="round" defaultValue={filters.round ?? ""} className={CONTROL}>
            <option value="">Any</option>
            {ROUND_TYPES.map((round) => (
              <option key={round} value={round}>
                {ROUND_LABELS[round]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="browse-min" label="Rating from">
          <RatingSelect id="browse-min" name="min" value={filters.min} />
        </Field>
        <Field id="browse-max" label="Rating to">
          <RatingSelect id="browse-max" name="max" value={filters.max} />
        </Field>
      </div>
      {tags === null ? (
        filters.tags.map((tag) => <input key={tag} type="hidden" name="tag" value={tag} />)
      ) : (
        <TagPicker tags={tags} selected={filters.tags} match={filters.match} />
      )}
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-meta text-text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function RatingSelect({ id, name, value }: { id: string; name: string; value: number | null }) {
  return (
    <select id={id} name={name} defaultValue={value === null ? "" : String(value)} className={CONTROL}>
      <option value="">Any</option>
      {RATING_LEVELS.map((level) => (
        <option key={level} value={level}>
          {level}
        </option>
      ))}
    </select>
  );
}

/** The one long control, 38 tags: closed until you want it (open while tags are chosen), so the form stays short on a phone. */
function TagPicker({ tags, selected, match }: { tags: readonly TagOption[]; selected: readonly string[]; match: string }) {
  const chosen = new Set(selected);
  return (
    <details open={selected.length > 0} className="rounded-control border border-border-subtle">
      <summary className="flex h-10 cursor-pointer list-none items-center gap-2 px-3 [&::-webkit-details-marker]:hidden">
        <span className="font-medium">Tags</span>
        <span className="text-meta text-text-muted">
          {selected.length === 0 ? "any" : `${selected.length} chosen: ${selected.join(", ")}`}
        </span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-border-subtle p-3">
        <Field id="browse-match" label="A problem needs">
          <select id="browse-match" name="match" defaultValue={match} className={`${CONTROL} sm:w-60`}>
            <option value="any">Any of the chosen tags</option>
            <option value="all">All of the chosen tags</option>
          </select>
        </Field>
        <fieldset className="min-w-0">
          <legend className="sr-only">Tags</legend>
          <div className="grid max-h-56 grid-cols-1 gap-x-4 gap-y-0.5 overflow-y-auto sm:grid-cols-3">
            {tags.map(({ tag, problems }) => (
              <label key={tag} className="flex min-h-9 items-center gap-2">
                <input type="checkbox" name="tag" value={tag} defaultChecked={chosen.has(tag)} className="size-4 shrink-0 accent-accent" />
                <span className="min-w-0 break-words">{tag}</span>
                <span className="ml-auto shrink-0 font-mono text-meta text-text-muted">{formatCount(problems)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </details>
  );
}
