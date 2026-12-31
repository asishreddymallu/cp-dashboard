import {
  ROUND_LABELS,
  STATUS_LABELS,
  type BrowseFilters,
} from "./filters";

/** 11652 as "11,652", built by hand so the server's HTML and the hydrated page agree. */
export function formatCount(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** How many people solved a problem, short: "412", "4.1k", "25k", "766k", "1.2M". */
export function formatSolved(count: number): string {
  if (count < 1_000) return String(count);
  if (count < 10_000) return `${(Math.floor(count / 100) / 10).toFixed(1).replace(/\.0$/, "")}k`;
  if (count < 1_000_000) return `${Math.round(count / 1_000)}k`;
  return `${(Math.floor(count / 100_000) / 10).toFixed(1).replace(/\.0$/, "")}M`;
}

/** The first `max` tags, and how many more there are. */
export function visibleTags(tags: readonly string[], max = 4): { shown: string[]; more: number } {
  return { shown: tags.slice(0, max), more: Math.max(0, tags.length - max) };
}

/** A rating range in words: "rated 1400–1700", "rated 1400 and up", "rated up to 1700", or null for any. */
export function describeRange(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return min === max ? `rated ${min}` : `rated ${min}–${max}`;
  if (min !== null) return `rated ${min} and up`;
  if (max !== null) return `rated up to ${max}`;
  return null;
}

/** What the filters are, short, for the line above the list: "Unsolved · rated 1400–1700"; "No filters" for none. */
export function describeFilters(filters: BrowseFilters): string {
  const parts = [
    filters.status === null ? null : STATUS_LABELS[filters.status],
    describeRange(filters.min, filters.max),
    filters.tags.length === 0 ? null : `${filters.tags.join(filters.match === "all" ? " + " : " or ")}`,
    filters.round === null ? null : ROUND_LABELS[filters.round],
    filters.q === "" ? null : `“${filters.q}”`,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? "No filters" : parts.join(" · ");
}
